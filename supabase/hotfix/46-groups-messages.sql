-- =============================================================================
-- 46-groups-messages.sql
--
-- لا يُشغَّل قبل المراجعة. يُشغَّل بعد 43 و 44 (و 45)، على matin-test أولاً، ثم على الإنتاج بموافقة.
-- الرقم 45 أخذه 45-groups-add-anyone.sql، فهذا هو ملف "45-groups-messages" في التصميم.
--
-- ميزات الرسائل في المجموعات (المرحلة 4 من docs/groups-design.md). جدولان:
--   group_reactions         تفاعل واحد لكل لاعب على كل رسالة، رقم من 1 إلى 6 كما في الشات الخاص
--   group_hidden_messages   "حذف لي": رسالة أخفاها لاعب من عنده فقط
-- الرد والتثبيت والحذف للجميع ونسخة الدليل أعمدتها وجدولها (group_deleted_texts) موجودة من 43.
-- الآية وإعادة التوجيه داخل النص المشفّر: لا شيء لهما هنا.
--
-- الدوال:
--   group_page            الرسائل كما يراها هذا اللاعب: بلا ما أخفاه ولا من حظرهم، ومعها التفاعلات والرسالة المردود عليها
--   group_send_reply      رسالة هي رد: تحفظها group_send من 43 بكل فحوصها (الكتم، من يكتب، البطيء، الإيقاف، المعدل)
--   group_react           تفاعل أو سحبه. مسموح للمكتوم، وممنوع في مجموعة أوقفتها الإدارة
--   group_hide_message    حذف من عندي
--   group_delete_message  حذف للجميع: رسالتي خلال ساعة. القائد أي رسالة، والمشرف رسائل الأعضاء، في أي وقت.
--                         نسخة الدليل المشفّرة تُحفظ أولاً في الخطوة نفسها، وتُمحى بعد 72 ساعة (المهمة اليومية)
--   group_pin_message     تثبيت للجميع وإلغاؤه: القائد والمشرفون، وثلاث رسائل على الأكثر
-- جزء داخلي: group_sees
--
-- كل فعل يقفل صف المجموعة ويقرأ الدور بعد القفل، فلا يتجاوز طلبان معاً حد التثبيت، ولا يبقى تفاعل على رسالة محذوفة.
-- الحدود من api/_lib/groupLimits.ts في p_limits. لا يغيّر أي دالة من الشات أو الدعم أو 43 أو 44 أو 45، ويتأكد من ذلك.
--
-- للخادم فقط (service_role): RLS بلا سياسات، ولا صلاحيات لـ anon أو authenticated، ولا إضافة إلى Realtime.
-- كل الدوال SECURITY INVOKER و search_path ثابت. يمكن تشغيله مرتين بلا ضرر. التراجع: 46-rollback.sql
-- =============================================================================

BEGIN;
SET LOCAL lock_timeout = '3s';

DO $do$
BEGIN
  IF to_regclass('public.group_messages') IS NULL OR to_regclass('public.group_deleted_texts') IS NULL
     OR to_regprocedure('public.group_send(bigint, integer, uuid, text, jsonb)') IS NULL
     OR to_regprocedure('public.group_limit(jsonb, text)') IS NULL THEN
    RAISE EXCEPTION 'شغّل 43 أولاً: لم يتغير شيء';
  END IF;
  IF to_regprocedure('public.group_change_check(bigint, integer, text)') IS NULL THEN
    RAISE EXCEPTION 'شغّل 44 أولاً: لم يتغير شيء';
  END IF;
  IF (to_regclass('public.group_reactions') IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM information_schema.columns
                       WHERE table_schema = 'public' AND table_name = 'group_reactions' AND column_name = 'reaction'))
     OR (to_regclass('public.group_hidden_messages') IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM information_schema.columns
                       WHERE table_schema = 'public' AND table_name = 'group_hidden_messages' AND column_name = 'seq')) THEN
    RAISE EXCEPTION 'يوجد جدول group_reactions أو group_hidden_messages لشيء آخر: لم يتغير شيء';
  END IF;
  PERFORM set_config('matin.before_46', (
    SELECT coalesce(md5(string_agg(pg_get_functiondef(p.oid), '|' ORDER BY p.oid::regprocedure::text)), 'none') FROM pg_proc p
     WHERE p.pronamespace = 'public'::regnamespace
       AND (p.proname LIKE 'chat\_%' OR p.proname LIKE 'support\_%' OR p.proname LIKE 'group\_%')
       AND p.proname <> ALL (ARRAY['group_sees', 'group_page', 'group_send_reply', 'group_react',
    'group_hide_message', 'group_delete_message', 'group_pin_message'])), true);
END
$do$;

-- 1) الجدولان -------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.group_reactions (
  group_id   bigint      NOT NULL,
  seq        bigint      NOT NULL,
  player_id  integer     NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
  reaction   smallint    NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT group_reactions_pkey PRIMARY KEY (group_id, seq, player_id),
  CONSTRAINT group_reactions_message_fkey FOREIGN KEY (group_id, seq)
    REFERENCES public.group_messages (group_id, seq) ON DELETE CASCADE,
  CONSTRAINT group_reactions_reaction_check CHECK (reaction BETWEEN 1 AND 6)
);
CREATE INDEX IF NOT EXISTS idx_group_reactions_player ON public.group_reactions (player_id);

CREATE TABLE IF NOT EXISTS public.group_hidden_messages (
  group_id   bigint      NOT NULL,
  seq        bigint      NOT NULL,
  player_id  integer     NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT group_hidden_messages_pkey PRIMARY KEY (group_id, seq, player_id),
  CONSTRAINT group_hidden_messages_message_fkey FOREIGN KEY (group_id, seq)
    REFERENCES public.group_messages (group_id, seq) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_group_hidden_messages_player ON public.group_hidden_messages (player_id, group_id);

-- للمثبّتة، ولما حُذف حديثاً
CREATE INDEX IF NOT EXISTS idx_group_messages_pinned  ON public.group_messages (group_id) WHERE pinned_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_group_messages_deleted ON public.group_messages (group_id, deleted_at) WHERE deleted_at IS NOT NULL;

ALTER TABLE public.group_reactions       ENABLE ROW LEVEL SECURITY;  -- بلا سياسات عن قصد
ALTER TABLE public.group_hidden_messages ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.group_reactions, public.group_hidden_messages FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.group_reactions, public.group_hidden_messages TO service_role;

-- 2) القراءة --------------------------------------------------------------------

-- هل يرى هذا اللاعب هذه الرسالة: عضو الآن، والرسالة بعد انضمامه، وخلال 60 يوماً، ولم يخفها، وليست من لاعب حظره.
-- من حظر عضواً وهو مشرف يرى رسالته، وإلا لا يستطيع الإشراف عليها. رسائل النظام: لا
CREATE OR REPLACE FUNCTION public.group_sees(p_group bigint, p_player integer, p_seq bigint)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SECURITY INVOKER
 SET search_path = public, pg_temp
AS $function$
select exists (
  select 1 from public.group_members me
    join public.group_messages m on m.group_id = me.group_id and m.seq = p_seq
   where me.group_id = p_group and me.player_id = p_player and me.status = 'active'
     and m.seq > greatest(me.from_seq, me.cleared_seq) and m.kind <> 'system' and m.created_at >= now() - interval '60 days'
     and not exists (select 1 from public.group_hidden_messages h where h.group_id = p_group and h.seq = p_seq and h.player_id = p_player)
     and (me.role <> 'member'
          or not exists (select 1 from public.player_blocks b where b.blocker_id = p_player and b.blocked_id = m.sender_id)));
$function$;

-- الأحدث أولاً. p_before و p_until: أرقام رسائل، والفارغ يعني بلا حد. p_pinned: المثبّتة وحدها.
-- reactions: [{n, count, mine}] بلا تفاعلات من حظرهم. quote_body فارغ مع وجود reply_seq: "الرسالة غير متاحة"
CREATE OR REPLACE FUNCTION public.group_page(p_group bigint, p_player integer, p_since timestamptz, p_before bigint, p_until bigint, p_limit integer, p_pinned boolean)
 RETURNS TABLE (
   group_id bigint, seq bigint, kind text, sender_id integer, body text, event text, actor_id integer, target_id integer,
   reply_seq bigint, deleted_at timestamptz, deleted_by_admin boolean, pinned_at timestamptz, created_at timestamptz,
   from_blocked boolean, reactions jsonb, quote_sender integer, quote_body text
 )
 LANGUAGE sql
 STABLE
 SECURITY INVOKER
 SET search_path = public, pg_temp
AS $function$
  select m.group_id, m.seq, m.kind, m.sender_id, m.body, m.event, m.actor_id, m.target_id,
         m.reply_seq, m.deleted_at, m.deleted_by_admin, m.pinned_at, m.created_at,
         theirs.blocked,
         (select jsonb_agg(jsonb_build_object('n', x.reaction, 'count', x.total, 'mine', x.mine) order by x.total desc, x.reaction)
            from (select r.reaction, count(*) as total, bool_or(r.player_id = p_player) as mine
                    from public.group_reactions r
                   where r.group_id = m.group_id and r.seq = m.seq
                     and not exists (select 1 from public.player_blocks b where b.blocker_id = p_player and b.blocked_id = r.player_id)
                   group by r.reaction) x),
         q.sender_id, q.body
    from public.group_members me
    join public.group_messages m on m.group_id = me.group_id and m.seq > greatest(me.from_seq, me.cleared_seq)
   cross join lateral (
      select exists (select 1 from public.player_blocks b where b.blocker_id = p_player and b.blocked_id = m.sender_id) as blocked
    ) theirs
    left join public.group_messages q
      on q.group_id = m.group_id and q.seq = m.reply_seq and q.seq > greatest(me.from_seq, me.cleared_seq)
     and q.deleted_at is null and q.created_at >= p_since
     and not exists (select 1 from public.group_hidden_messages h where h.group_id = q.group_id and h.seq = q.seq and h.player_id = p_player)
     and not exists (select 1 from public.player_blocks b where b.blocker_id = p_player and b.blocked_id = q.sender_id)
   where me.group_id = p_group and me.player_id = p_player and me.status = 'active'
     and m.created_at >= p_since
     and (p_before is null or m.seq < p_before) and (p_until is null or m.seq >= p_until)
     and (p_pinned is not true or (m.pinned_at is not null and m.deleted_at is null))
     and (me.role <> 'member' or not theirs.blocked)
     and not exists (select 1 from public.group_hidden_messages h where h.group_id = m.group_id and h.seq = m.seq and h.player_id = p_player)
   order by m.seq desc
   limit least(greatest(coalesce(p_limit, 1), 1), 1001);
$function$;

-- 3) الأفعال --------------------------------------------------------------------

-- p_reply_to لا يراها المرسل، أو حُذفت: تُحفظ الرسالة بلا اقتباس، كما في الشات الخاص
CREATE OR REPLACE FUNCTION public.group_send_reply(p_group bigint, p_sender integer, p_client_id uuid, p_body text, p_reply_to bigint, p_limits jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY INVOKER
 SET search_path = public, pg_temp
AS $function$
declare
  v_result jsonb;
begin
  -- تقفل اللاعب ثم المجموعة، ويبقى القفل حتى نهاية هذه الدالة
  v_result := public.group_send(p_group, p_sender, p_client_id, p_body, p_limits);
  if v_result ->> 'status' = 'sent' and p_reply_to > 0 and p_reply_to < (v_result ->> 'seq')::bigint
     and public.group_sees(p_group, p_sender, p_reply_to)
     and exists (select 1 from public.group_messages q where q.group_id = p_group and q.seq = p_reply_to and q.deleted_at is null) then
    update public.group_messages m set reply_seq = p_reply_to where m.group_id = p_group and m.seq = (v_result ->> 'seq')::bigint;
  end if;
  return v_result;
end
$function$;

-- p_reaction: من 1 إلى 6، أو 0 لسحبه. changed: يستحق إشارة إلى الباقين
CREATE OR REPLACE FUNCTION public.group_react(p_group bigint, p_player integer, p_seq bigint, p_reaction integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY INVOKER
 SET search_path = public, pg_temp
AS $function$
declare
  g     public.groups;
  v_old smallint;
begin
  if p_group is null or p_player is null or p_seq is null or p_reaction is null or p_reaction not between 0 and 6 then
    return jsonb_build_object('status', 'invalid');
  end if;
  perform pg_advisory_xact_lock(43, p_player);
  -- مشترك: تفاعلان من لاعبين لا ينتظر أحدهما الآخر، والحذف والإيقاف ينتظران
  select * into g from public.groups x where x.id = p_group and x.deleted_at is null for share;
  if not found or not exists (
    select 1 from public.group_members m where m.group_id = p_group and m.player_id = p_player and m.status = 'active'
  ) then return jsonb_build_object('status', 'not_found'); end if;
  if g.suspended_at is not null then return jsonb_build_object('status', 'suspended'); end if;
  if not public.group_sees(p_group, p_player, p_seq)
     or not exists (select 1 from public.group_messages m where m.group_id = p_group and m.seq = p_seq and m.deleted_at is null) then
    return jsonb_build_object('status', 'no_message');
  end if;
  select r.reaction into v_old from public.group_reactions r where r.group_id = p_group and r.seq = p_seq and r.player_id = p_player;
  if coalesce(v_old, 0) = p_reaction then return jsonb_build_object('status', 'ok', 'changed', false); end if;
  if p_reaction = 0 then
    delete from public.group_reactions r where r.group_id = p_group and r.seq = p_seq and r.player_id = p_player;
  else
    insert into public.group_reactions (group_id, seq, player_id, reaction) values (p_group, p_seq, p_player, p_reaction)
    on conflict (group_id, seq, player_id) do update set reaction = excluded.reaction, created_at = now();
  end if;
  return jsonb_build_object('status', 'ok', 'changed', true);
end
$function$;

-- من عنده فقط، ولا يعرف به أحد. مسموح أيضاً في مجموعة أوقفتها الإدارة
CREATE OR REPLACE FUNCTION public.group_hide_message(p_group bigint, p_player integer, p_seq bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY INVOKER
 SET search_path = public, pg_temp
AS $function$
begin
  if p_group is null or p_player is null or p_seq is null then return jsonb_build_object('status', 'invalid'); end if;
  if not exists (
    select 1 from public.group_members m join public.groups g on g.id = m.group_id and g.deleted_at is null
     where m.group_id = p_group and m.player_id = p_player and m.status = 'active'
  ) then return jsonb_build_object('status', 'not_found'); end if;
  if not public.group_sees(p_group, p_player, p_seq) then return jsonb_build_object('status', 'no_message'); end if;
  insert into public.group_hidden_messages (group_id, seq, player_id) values (p_group, p_seq, p_player) on conflict do nothing;
  return jsonb_build_object('status', 'ok');
end
$function$;

CREATE OR REPLACE FUNCTION public.group_delete_message(p_group bigint, p_actor integer, p_seq bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY INVOKER
 SET search_path = public, pg_temp
AS $function$
declare
  g        public.groups;
  m        public.group_messages;
  v_mine   text;
  v_theirs text;
begin
  if p_group is null or p_actor is null or p_seq is null then return jsonb_build_object('status', 'invalid'); end if;
  select * into g from public.groups x where x.id = p_group and x.deleted_at is null for update;
  if not found then return jsonb_build_object('status', 'not_found'); end if;
  select x.role into v_mine from public.group_members x where x.group_id = p_group and x.player_id = p_actor and x.status = 'active';
  if not found then return jsonb_build_object('status', 'not_found'); end if;
  if g.suspended_at is not null then return jsonb_build_object('status', 'suspended'); end if;
  if not public.group_sees(p_group, p_actor, p_seq) then return jsonb_build_object('status', 'no_message'); end if;
  select * into m from public.group_messages x where x.group_id = p_group and x.seq = p_seq;

  if m.sender_id <> p_actor then
    -- من خرج من المجموعة يُعامل كعضو
    select x.role into v_theirs from public.group_members x where x.group_id = p_group and x.player_id = m.sender_id and x.status = 'active';
    if v_mine = 'member' or (v_mine = 'admin' and coalesce(v_theirs, 'member') <> 'member') then
      return jsonb_build_object('status', 'forbidden');
    end if;
  elsif m.deleted_at is null and v_mine <> 'leader' and m.created_at < clock_timestamp() - interval '1 hour' then
    return jsonb_build_object('status', 'too_late');
  end if;
  if m.deleted_at is not null then return jsonb_build_object('status', 'ok', 'changed', false); end if;

  -- النسخة أولاً. إن فشلت لا يُمحى النص، فالخطوتان معاملة واحدة
  insert into public.group_deleted_texts (group_id, seq, body) values (p_group, p_seq, m.body);
  update public.group_messages x
     set body = null, deleted_at = clock_timestamp(), deleted_by_admin = (m.sender_id <> p_actor), reply_seq = null, pinned_at = null
   where x.group_id = p_group and x.seq = p_seq;
  delete from public.group_reactions r where r.group_id = p_group and r.seq = p_seq;
  if m.sender_id <> p_actor then
    insert into public.group_events (group_id, kind, actor_id, target_id) values (p_group, 'message_delete', p_actor, m.sender_id);
  end if;
  return jsonb_build_object('status', 'ok', 'changed', true, 'by_admin', m.sender_id <> p_actor);
end
$function$;

CREATE OR REPLACE FUNCTION public.group_pin_message(p_group bigint, p_actor integer, p_seq bigint, p_pinned boolean, p_limits jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY INVOKER
 SET search_path = public, pg_temp
AS $function$
declare
  v_check text;
  m       public.group_messages;
begin
  if p_group is null or p_actor is null or p_seq is null or p_pinned is null then return jsonb_build_object('status', 'invalid'); end if;
  perform pg_advisory_xact_lock(43, p_actor);
  perform 1 from public.groups x where x.id = p_group and x.deleted_at is null for update;
  v_check := public.group_change_check(p_group, p_actor, 'staff');
  if v_check <> 'ok' then return jsonb_build_object('status', v_check); end if;
  if not public.group_sees(p_group, p_actor, p_seq) then return jsonb_build_object('status', 'no_message'); end if;
  select * into m from public.group_messages x where x.group_id = p_group and x.seq = p_seq;
  if m.deleted_at is not null then return jsonb_build_object('status', 'no_message'); end if;
  if (m.pinned_at is not null) = p_pinned then return jsonb_build_object('status', 'ok', 'changed', false); end if;
  if p_pinned then
    if (select count(*) from public.group_messages x
         where x.group_id = p_group and x.pinned_at is not null and x.deleted_at is null and x.created_at >= now() - interval '60 days')
       >= public.group_limit(p_limits, 'maxPinned') then
      return jsonb_build_object('status', 'pins_full');
    end if;
    if (select count(*) from public.group_events e
         where e.actor_id = p_actor and e.kind = 'pin' and e.created_at > clock_timestamp() - interval '1 hour')
       >= public.group_limit(p_limits, 'changesPerHour') then
      return jsonb_build_object('status', 'rate_limited');
    end if;
  end if;
  update public.group_messages x set pinned_at = case when p_pinned then clock_timestamp() end where x.group_id = p_group and x.seq = p_seq;
  insert into public.group_events (group_id, kind, actor_id, target_id) values (p_group, case when p_pinned then 'pin' else 'unpin' end, p_actor, m.sender_id);
  return jsonb_build_object('status', 'ok', 'changed', true);
end
$function$;

-- 4) الصلاحيات، ثم التأكد أن دوال الشات والدعم و 43 و 44 و 45 لم تتغير ------------------------

DO $do$
DECLARE
  f regprocedure;
BEGIN
  FOR f IN SELECT p.oid::regprocedure FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = ANY (ARRAY['group_sees', 'group_page', 'group_send_reply', 'group_react',
    'group_hide_message', 'group_delete_message', 'group_pin_message'])
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f);
  END LOOP;
  IF current_setting('matin.before_46') IS DISTINCT FROM (
    SELECT coalesce(md5(string_agg(pg_get_functiondef(p.oid), '|' ORDER BY p.oid::regprocedure::text)), 'none') FROM pg_proc p
     WHERE p.pronamespace = 'public'::regnamespace
       AND (p.proname LIKE 'chat\_%' OR p.proname LIKE 'support\_%' OR p.proname LIKE 'group\_%')
       AND p.proname <> ALL (ARRAY['group_sees', 'group_page', 'group_send_reply', 'group_react',
    'group_hide_message', 'group_delete_message', 'group_pin_message'])) THEN
    RAISE EXCEPTION 'تغيّرت دالة من دوال الشات أو الدعم أو المجموعات السابقة: لم يتغير شيء';
  END IF;
END
$do$;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- التحقق (قراءة فقط): صف واحد، والمتوقع:
-- new_tables = 2، all_rls = true، policies = 0، in_realtime = 0، functions = 7، unsafe_functions = 0، functions_before = 33،
-- browser_can_use = false، browser_can_run = false، server_can_use = true
WITH t AS (
  SELECT c.oid, c.relname, c.relrowsecurity FROM pg_class c
   WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relname IN ('group_reactions', 'group_hidden_messages')
), f AS (
  SELECT p.oid, p.prosecdef, p.proconfig FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace AND p.proname = ANY (ARRAY['group_sees', 'group_page', 'group_send_reply', 'group_react',
    'group_hide_message', 'group_delete_message', 'group_pin_message'])
)
SELECT
  (SELECT count(*) FROM t) AS new_tables,
  (SELECT bool_and(relrowsecurity) FROM t) AS all_rls,
  (SELECT count(*) FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename IN (SELECT relname FROM t)) AS policies,
  (SELECT count(*) FROM pg_publication_tables p WHERE p.pubname = 'supabase_realtime' AND p.schemaname = 'public' AND p.tablename IN (SELECT relname FROM t)) AS in_realtime,
  (SELECT count(*) FROM f) AS functions,
  (SELECT count(*) FROM f WHERE prosecdef OR NOT coalesce('search_path=public, pg_temp' = ANY (proconfig), false)) AS unsafe_functions,
  (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'group\_%' AND p.oid NOT IN (SELECT oid FROM f)) AS functions_before,
  (SELECT bool_or(has_table_privilege(r, t.oid, 'SELECT, INSERT, UPDATE, DELETE')) FROM t, unnest(ARRAY['anon', 'authenticated']) r) AS browser_can_use,
  (SELECT bool_or(has_function_privilege(r, f.oid, 'EXECUTE')) FROM f, unnest(ARRAY['anon', 'authenticated']) r) AS browser_can_run,
  (SELECT bool_and(has_table_privilege('service_role', oid, 'INSERT')) FROM t) AND (SELECT bool_and(has_function_privilege('service_role', oid, 'EXECUTE')) FROM f) AS server_can_use;
