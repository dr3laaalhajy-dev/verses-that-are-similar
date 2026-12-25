-- =============================================================================
-- 49-groups-polls-cards.sql
--
-- لا يُشغَّل قبل المراجعة. يُشغَّل بعد 43 و 44 و 45 و 46 و 47، على matin-test أولاً، ثم على الإنتاج بموافقة.
-- لا يحتاج 50، ويعمل قبله أو بعده.
--
-- (أ) الاستطلاعات في المجموعات. جدولان:
--   group_polls         استطلاع واحد لكل رسالة من نوع poll: عدد خياراته، واحد أو متعدد، وموعده، وإغلاقه
--   group_poll_votes    اختيارات اللاعبين. رقم اللاعب يمنع تكرار الصوت، ولا تعيده أي دالة. بلا وقت للصوت عن قصد
-- السؤال والخيارات في نص الرسالة المشفّر نفسه (group_messages.body): الرد والتثبيت والبلاغ والحذف كما هي، بلا نسخة ثانية.
-- طول السؤال (200) والخيار (80) يفحصه الخادم قبل التشفير، فالقاعدة لا ترى النص.
--
--   group_poll_create       القائد والمشرفون. تحفظ الرسالة بـ group_send من 43 بكل فحوصها (الكتم، الإيقاف، المعدل، التكرار)
--   group_vote              كل عضو، والمكتوم أيضاً، وليس في مجموعة موقوفة. تستبدل اختياره السابق، والقائمة الفارغة تسحبه
--   group_poll_close        منشئه أو القائد أو مشرف، ولا يُفتح ثانية
--   group_poll_results      الأعداد، واختيار من يسأل وحده. لا أسماء لأحد، حتى القائد
-- الحذف بـ group_delete_message من 46 كأي رسالة: يتوقف التصويت فوراً، وتمحو المهمة اليومية أصواته.
--
-- (ب) بطاقة التحدي، في المجموعة والشات الخاص. جدولان:
--   room_cards          البطاقة: الغرفة، والمضيف، والمستلم أو المجموعة، والانتهاء. بلا رمز الغرفة ولا كلمة مرورها
--   room_card_invites   سجل الدعوة: لاعب ضغط البطاقة وسُمح له. يُكتب لحظة الضغط
--
--   room_card_create        المضيف الحالي لغرفة تنتظر، إلى صديق أو إلى مجموعة هو فيها. 3 بطاقات كل 10 دقائق.
--                           تعيد رقم البطاقة، ثم يرسله الخادم داخل نص رسالة عادية مشفّرة
--   room_card_check         هل تعمل البطاقة لهذا اللاعب الآن. قراءة فقط: لعرض البطاقة، وللدالة التالية
--   room_card_press         تعيد الفحص تحت القفل، وتكتب سجل الدعوة، وتعيد رقم الغرفة. الدخول نفسه يبقى على join في الخادم
--
-- (ج) group_purge_polls_cards: المهمة اليومية. استطلاعات الرسائل المحذوفة وأصواتها، والبطاقات بعد يوم من انتهائها.
--
-- جدول rooms يُقرأ فقط: لا يتغير فيه عمود ولا صف ولا صلاحية، ولا ربط (foreign key) به، لأن الربط يضيف إليه مشغّلات.
-- الحدّان من api/_lib/groupLimits.ts في p_limits، ويضيفهما كود الخطوة التالية: openPolls = 5 و cardsPer10Minutes = 3.
-- ترتيب الأقفال كما في 43: اللاعب، ثم صف المجموعة.
-- حذف حساب: تُحذف أصواته وبطاقاته وسجل دعواته، واستطلاعاته مع رسائله. ومن غادر المجموعة يبقى صوته في العدد.
--
-- لا يغيّر أي جدول أو دالة سابقة، ويتأكد من ذلك.
-- للخادم فقط (service_role): RLS بلا سياسات، ولا صلاحيات لـ anon أو authenticated، ولا إضافة إلى Realtime.
-- كل الدوال SECURITY INVOKER و search_path ثابت. يمكن تشغيله مرتين بلا ضرر. التراجع: 49-rollback.sql
-- =============================================================================

BEGIN;
SET LOCAL lock_timeout = '3s';

DO $do$
BEGIN
  IF to_regclass('public.groups') IS NULL OR to_regclass('public.group_messages') IS NULL
     OR to_regprocedure('public.group_send(bigint, integer, uuid, text, jsonb)') IS NULL
     OR to_regprocedure('public.group_limit(jsonb, text)') IS NULL OR to_regprocedure('public.group_blocked(integer, integer)') IS NULL THEN
    RAISE EXCEPTION 'شغّل 43 أولاً: لم يتغير شيء';
  END IF;
  IF to_regprocedure('public.group_change_check(bigint, integer, text)') IS NULL THEN
    RAISE EXCEPTION 'شغّل 44 أولاً: لم يتغير شيء';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint c
                  WHERE c.conrelid = to_regclass('public.group_player_settings') AND c.conname = 'group_player_settings_add_check'
                    AND pg_get_constraintdef(c.oid) LIKE '%anyone%') THEN
    RAISE EXCEPTION 'شغّل 45 أولاً: لم يتغير شيء';
  END IF;
  IF to_regprocedure('public.group_sees(bigint, integer, bigint)') IS NULL
     OR to_regprocedure('public.group_delete_message(bigint, integer, bigint)') IS NULL THEN
    RAISE EXCEPTION 'شغّل 46 أولاً: لم يتغير شيء';
  END IF;
  IF to_regclass('public.group_reports') IS NULL OR to_regprocedure('public.group_purge_reports()') IS NULL THEN
    RAISE EXCEPTION 'شغّل 47 أولاً: لم يتغير شيء';
  END IF;
  -- ما تقرؤه البطاقة من الغرفة، بأنواعه
  IF (SELECT count(*) FROM information_schema.columns c
       WHERE c.table_schema = 'public' AND c.table_name = 'rooms'
         AND (c.column_name, c.data_type) IN (('id', 'uuid'), ('player1Id', 'integer'), ('status', 'text'),
                                              ('playersProgress', 'jsonb'), ('createdAt', 'timestamp with time zone'))) <> 5 THEN
    RAISE EXCEPTION 'جدول rooms ليس بالشكل المتوقع: لم يتغير شيء';
  END IF;
  IF EXISTS (
    SELECT 1 FROM (VALUES ('group_polls', 'closes_at'), ('group_poll_votes', 'choice'), ('room_cards', 'recipient_id'), ('room_card_invites', 'card_id')) t(tab, col)
     WHERE to_regclass('public.' || t.tab) IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM information_schema.columns c
                        WHERE c.table_schema = 'public' AND c.table_name = t.tab AND c.column_name = t.col)
  ) THEN
    RAISE EXCEPTION 'يوجد جدول بأحد الأسماء الأربعة لشيء آخر: لم يتغير شيء';
  END IF;
  PERFORM set_config('matin.before_49', (
    SELECT coalesce(md5(string_agg(pg_get_functiondef(p.oid), '|' ORDER BY p.oid::regprocedure::text)), 'none') FROM pg_proc p
     WHERE p.pronamespace = 'public'::regnamespace AND p.prokind IN ('f', 'p')
       AND p.proname <> ALL (ARRAY['group_poll_create', 'group_vote', 'group_poll_close', 'group_poll_results',
    'room_card_create', 'room_card_check', 'room_card_press', 'group_purge_polls_cards'])), true);
END
$do$;

-- 1) الجداول --------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.group_polls (
  group_id   bigint      NOT NULL,
  seq        bigint      NOT NULL,
  options    smallint    NOT NULL,                              -- عدد الخيارات. نصها في الرسالة المشفّرة
  multiple   boolean     NOT NULL DEFAULT false,
  closes_at  timestamptz,                                       -- فارغ: بلا موعد
  closed_at  timestamptz,                                       -- أُغلق قبل موعده
  closed_by  integer     REFERENCES public.players(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT group_polls_pkey PRIMARY KEY (group_id, seq),
  CONSTRAINT group_polls_message_fkey FOREIGN KEY (group_id, seq)
    REFERENCES public.group_messages (group_id, seq) ON DELETE CASCADE,
  CONSTRAINT group_polls_options_check CHECK (options BETWEEN 2 AND 6),
  CONSTRAINT group_polls_closes_check CHECK (closes_at IS NULL OR closes_at > created_at)
);
-- لحذف الحساب
CREATE INDEX IF NOT EXISTS idx_group_polls_closed_by ON public.group_polls (closed_by) WHERE closed_by IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.group_poll_votes (
  group_id   bigint      NOT NULL,
  seq        bigint      NOT NULL,
  player_id  integer     NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
  choice     smallint    NOT NULL,                              -- رقم الخيار، من 1
  CONSTRAINT group_poll_votes_pkey PRIMARY KEY (group_id, seq, player_id, choice),
  CONSTRAINT group_poll_votes_poll_fkey FOREIGN KEY (group_id, seq)
    REFERENCES public.group_polls (group_id, seq) ON DELETE CASCADE,
  CONSTRAINT group_poll_votes_choice_check CHECK (choice BETWEEN 1 AND 6)
);
CREATE INDEX IF NOT EXISTS idx_group_poll_votes_player ON public.group_poll_votes (player_id);

CREATE TABLE IF NOT EXISTS public.room_cards (
  id           uuid        NOT NULL DEFAULT gen_random_uuid(),
  room_id      uuid        NOT NULL,                            -- بلا ربط: لا نلمس rooms
  host_id      integer     NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
  recipient_id integer     REFERENCES public.players(id) ON DELETE CASCADE,
  group_id     bigint      REFERENCES public.groups(id) ON DELETE CASCADE,
  client_id    uuid        NOT NULL,                            -- إعادة الطلب نفسه لا تنشئ بطاقة ثانية
  created_at   timestamptz NOT NULL DEFAULT now(),
  expires_at   timestamptz NOT NULL,
  CONSTRAINT room_cards_pkey PRIMARY KEY (id),
  CONSTRAINT room_cards_client_key UNIQUE (host_id, client_id),
  CONSTRAINT room_cards_target_check CHECK ((recipient_id IS NULL) <> (group_id IS NULL)),
  CONSTRAINT room_cards_not_self CHECK (recipient_id IS NULL OR recipient_id <> host_id),
  CONSTRAINT room_cards_expiry_check CHECK (expires_at > created_at AND expires_at <= created_at + interval '10 minutes')
);
CREATE INDEX IF NOT EXISTS idx_room_cards_host      ON public.room_cards (host_id, created_at);
CREATE INDEX IF NOT EXISTS idx_room_cards_recipient ON public.room_cards (recipient_id) WHERE recipient_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_room_cards_group     ON public.room_cards (group_id) WHERE group_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_room_cards_room      ON public.room_cards (room_id);
CREATE INDEX IF NOT EXISTS idx_room_cards_expires   ON public.room_cards (expires_at);

CREATE TABLE IF NOT EXISTS public.room_card_invites (
  card_id    uuid        NOT NULL REFERENCES public.room_cards(id) ON DELETE CASCADE,
  player_id  integer     NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
  pressed_at timestamptz NOT NULL DEFAULT now(),                -- آخر ضغطة سُمح بها
  CONSTRAINT room_card_invites_pkey PRIMARY KEY (card_id, player_id)
);
CREATE INDEX IF NOT EXISTS idx_room_card_invites_player ON public.room_card_invites (player_id);

ALTER TABLE public.group_polls       ENABLE ROW LEVEL SECURITY;  -- كلها بلا سياسات عن قصد
ALTER TABLE public.group_poll_votes  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.room_cards        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.room_card_invites ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.group_polls, public.group_poll_votes, public.room_cards, public.room_card_invites FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.group_polls, public.group_poll_votes, public.room_cards, public.room_card_invites TO service_role;

-- 2) الاستطلاعات ------------------------------------------------------------------

-- p_body: السؤال والخيارات، مشفّرة كأي رسالة. p_duration: hour أو day أو week أو none، والموعد بساعة القاعدة
CREATE OR REPLACE FUNCTION public.group_poll_create(
  p_group bigint, p_player integer, p_client_id uuid, p_body text, p_options integer, p_multiple boolean, p_duration text, p_limits jsonb
)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY INVOKER
 SET search_path = public, pg_temp
AS $function$
declare
  v_kind   text;
  v_check  text;
  v_result jsonb;
  v_at     timestamptz;
  v_closes timestamptz;
begin
  if p_group is null or p_player is null or p_client_id is null or p_options is null or p_options not between 2 and 6
     or p_multiple is null or p_duration is null or p_duration not in ('hour', 'day', 'week', 'none') then
    return jsonb_build_object('status', 'invalid');
  end if;
  perform pg_advisory_xact_lock(43, p_player);
  perform 1 from public.groups x where x.id = p_group and x.deleted_at is null for update;

  -- الطلب نفسه مرة ثانية: تعيده group_send كما حُفظ، ولو امتلأ الحد أو تغيّر الدور بعده
  select m.kind into v_kind from public.group_messages m where m.sender_id = p_player and m.client_id = p_client_id;
  if found then
    if v_kind <> 'poll' then return jsonb_build_object('status', 'invalid'); end if;
    return public.group_send(p_group, p_player, p_client_id, p_body, p_limits);
  end if;

  v_check := public.group_change_check(p_group, p_player, 'staff');
  if v_check <> 'ok' then return jsonb_build_object('status', v_check); end if;
  if (select count(*) from public.group_polls p
        join public.group_messages m on m.group_id = p.group_id and m.seq = p.seq and m.deleted_at is null
       where p.group_id = p_group and p.closed_at is null and (p.closes_at is null or p.closes_at > clock_timestamp())
         and m.created_at >= now() - interval '60 days') >= public.group_limit(p_limits, 'openPolls') then
    return jsonb_build_object('status', 'polls_full');
  end if;

  v_result := public.group_send(p_group, p_player, p_client_id, p_body, p_limits);
  if v_result ->> 'status' <> 'sent' then return v_result; end if;
  v_at := (v_result ->> 'created_at')::timestamptz;
  v_closes := v_at + case p_duration when 'hour' then interval '1 hour' when 'day' then interval '1 day' when 'week' then interval '7 days' end;
  update public.group_messages m set kind = 'poll' where m.group_id = p_group and m.seq = (v_result ->> 'seq')::bigint;
  insert into public.group_polls (group_id, seq, options, multiple, closes_at, created_at)
  values (p_group, (v_result ->> 'seq')::bigint, p_options, p_multiple, v_closes, v_at);
  insert into public.group_events (group_id, kind, actor_id) values (p_group, 'poll', p_player);
  return v_result || jsonb_build_object('closes_at', v_closes);
end
$function$;

-- p_choices: كل اختياراته الآن، لا ما أضافه. الفارغة تسحب صوته. changed: يستحق إشارة إلى الباقين
CREATE OR REPLACE FUNCTION public.group_vote(p_group bigint, p_player integer, p_seq bigint, p_choices integer[])
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY INVOKER
 SET search_path = public, pg_temp
AS $function$
declare
  g        public.groups;
  p        public.group_polls;
  v_gone   integer;
  v_added  integer;
begin
  if p_group is null or p_player is null or p_seq is null or p_choices is null or cardinality(p_choices) > 6
     or exists (select 1 from unnest(p_choices) c where c is null or c not between 1 and 6)
     or (select count(distinct c) from unnest(p_choices) c) <> cardinality(p_choices) then
    return jsonb_build_object('status', 'invalid');
  end if;
  perform pg_advisory_xact_lock(43, p_player);
  -- مشترك: صوتان من لاعبين لا ينتظر أحدهما الآخر، والإغلاق والحذف والإيقاف ينتظران
  select * into g from public.groups x where x.id = p_group and x.deleted_at is null for share;
  if not found or not exists (
    select 1 from public.group_members m where m.group_id = p_group and m.player_id = p_player and m.status = 'active'
  ) then return jsonb_build_object('status', 'not_found'); end if;
  if g.suspended_at is not null then return jsonb_build_object('status', 'suspended'); end if;
  select x.* into p from public.group_polls x
    join public.group_messages m on m.group_id = x.group_id and m.seq = x.seq and m.deleted_at is null
   where x.group_id = p_group and x.seq = p_seq;
  if not found or not public.group_sees(p_group, p_player, p_seq) then return jsonb_build_object('status', 'no_message'); end if;
  if p.closed_at is not null or p.closes_at <= clock_timestamp() then return jsonb_build_object('status', 'closed'); end if;
  if (not p.multiple and cardinality(p_choices) > 1) or p.options < any (p_choices) then
    return jsonb_build_object('status', 'invalid');
  end if;

  delete from public.group_poll_votes v
   where v.group_id = p_group and v.seq = p_seq and v.player_id = p_player and v.choice <> all (p_choices);
  get diagnostics v_gone = row_count;
  insert into public.group_poll_votes (group_id, seq, player_id, choice)
  select p_group, p_seq, p_player, c from unnest(p_choices) c on conflict do nothing;
  get diagnostics v_added = row_count;
  return jsonb_build_object('status', 'ok', 'changed', v_gone + v_added > 0);
end
$function$;

CREATE OR REPLACE FUNCTION public.group_poll_close(p_group bigint, p_actor integer, p_seq bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY INVOKER
 SET search_path = public, pg_temp
AS $function$
declare
  g        public.groups;
  p        public.group_polls;
  v_role   text;
  v_author integer;
begin
  if p_group is null or p_actor is null or p_seq is null then return jsonb_build_object('status', 'invalid'); end if;
  select * into g from public.groups x where x.id = p_group and x.deleted_at is null for update;
  if not found then return jsonb_build_object('status', 'not_found'); end if;
  select m.role into v_role from public.group_members m where m.group_id = p_group and m.player_id = p_actor and m.status = 'active';
  if not found then return jsonb_build_object('status', 'not_found'); end if;
  if g.suspended_at is not null then return jsonb_build_object('status', 'suspended'); end if;
  select m.sender_id into v_author from public.group_messages m
   where m.group_id = p_group and m.seq = p_seq and m.kind = 'poll' and m.deleted_at is null;
  if not found or not public.group_sees(p_group, p_actor, p_seq) then return jsonb_build_object('status', 'no_message'); end if;
  if v_role = 'member' and v_author <> p_actor then return jsonb_build_object('status', 'forbidden'); end if;
  select * into p from public.group_polls x where x.group_id = p_group and x.seq = p_seq;
  if not found then return jsonb_build_object('status', 'no_message'); end if;
  if p.closed_at is not null or p.closes_at <= clock_timestamp() then return jsonb_build_object('status', 'ok', 'changed', false); end if;
  update public.group_polls x set closed_at = clock_timestamp(), closed_by = p_actor where x.group_id = p_group and x.seq = p_seq;
  insert into public.group_events (group_id, kind, actor_id, target_id) values (p_group, 'poll_close', p_actor, v_author);
  return jsonb_build_object('status', 'ok', 'changed', true);
end
$function$;

-- ما يراه هذا اللاعب فقط: لا صف لما أخفاه، ولا لما سبق انضمامه، ولا لاستطلاع من حظره (إلا المشرف، كما في رسائل 46).
-- counts: عدد كل خيار بالترتيب. voters: كم لاعباً صوّت. mine: اختيارات من يسأل. ولا رقم لاعب آخر أبداً
CREATE OR REPLACE FUNCTION public.group_poll_results(p_group bigint, p_player integer, p_seqs bigint[])
 RETURNS TABLE (seq bigint, options smallint, multiple boolean, closes_at timestamptz, closed boolean, voters integer, counts integer[], mine integer[])
 LANGUAGE sql
 STABLE
 SECURITY INVOKER
 SET search_path = public, pg_temp
AS $function$
  select p.seq, p.options, p.multiple, p.closes_at,
         p.closed_at is not null or coalesce(p.closes_at <= now(), false),
         (select count(distinct v.player_id)::integer from public.group_poll_votes v where v.group_id = p.group_id and v.seq = p.seq),
         (select array_agg((select count(*)::integer from public.group_poll_votes v
                             where v.group_id = p.group_id and v.seq = p.seq and v.choice = o.n) order by o.n)
            from generate_series(1, p.options::integer) o(n)),
         coalesce((select array_agg(v.choice::integer order by v.choice) from public.group_poll_votes v
                    where v.group_id = p.group_id and v.seq = p.seq and v.player_id = p_player), '{}'::integer[])
    from public.group_polls p
    join public.groups g on g.id = p.group_id and g.deleted_at is null
    join public.group_messages m on m.group_id = p.group_id and m.seq = p.seq and m.deleted_at is null
   where p.group_id = p_group and p.seq = any (p_seqs) and public.group_sees(p_group, p_player, p.seq)
   order by p.seq desc
   limit 1001;
$function$;

-- 3) بطاقة التحدي -----------------------------------------------------------------

-- p_recipient أو p_group، واحد منهما فقط. الكتم و"من يكتب" والوضع البطيء تفحصها group_send أو chat_send حين يرسل الخادم الرسالة
CREATE OR REPLACE FUNCTION public.room_card_create(
  p_host integer, p_room uuid, p_recipient integer, p_group bigint, p_client_id uuid, p_limits jsonb
)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY INVOKER
 SET search_path = public, pg_temp
AS $function$
declare
  c         public.room_cards;
  g         public.groups;
  v_host    integer;
  v_status  text;
  v_opened  timestamptz;
  v_now     timestamptz;
begin
  if p_host is null or p_room is null or p_client_id is null or (p_recipient is null) = (p_group is null) or p_recipient = p_host then
    return jsonb_build_object('status', 'invalid');
  end if;
  -- بطاقات المضيف نفسه واحدة بعد الأخرى: طلبان معاً لا يتجاوزان الحد ولا يكرران
  perform pg_advisory_xact_lock(43, p_host);
  if p_group is not null then
    select * into g from public.groups x where x.id = p_group and x.deleted_at is null for share;
    if not found or not exists (
      select 1 from public.group_members m where m.group_id = p_group and m.player_id = p_host and m.status = 'active'
    ) then return jsonb_build_object('status', 'not_found'); end if;
  end if;

  select * into c from public.room_cards x where x.host_id = p_host and x.client_id = p_client_id;
  if found then
    if c.room_id <> p_room or c.recipient_id is distinct from p_recipient or c.group_id is distinct from p_group then
      return jsonb_build_object('status', 'invalid');
    end if;
    return jsonb_build_object('status', 'duplicate', 'card_id', c.id, 'expires_at', c.expires_at);
  end if;

  if g.suspended_at is not null then return jsonb_build_object('status', 'suspended'); end if;
  -- ليسا صديقين، أو بينهما حظر: الجواب نفسه
  if p_recipient is not null and (public.group_blocked(p_host, p_recipient) or not exists (
    select 1 from public.friendships f
     where f.status = 'ACCEPTED'
       and ((f.user_id::text = p_host::text and f.friend_id::text = p_recipient::text)
         or (f.user_id::text = p_recipient::text and f.friend_id::text = p_host::text))
  )) then return jsonb_build_object('status', 'not_friends'); end if;

  v_now := clock_timestamp();
  select r."player1Id", r.status, r."createdAt" into v_host, v_status, v_opened from public.rooms r where r.id = p_room;
  if not found or v_status <> 'WAITING' or v_opened + interval '10 minutes' <= v_now then return jsonb_build_object('status', 'room_ended'); end if;
  if v_host <> p_host then return jsonb_build_object('status', 'not_host'); end if;
  if (select count(*) from public.room_cards x where x.host_id = p_host and x.created_at > v_now - interval '10 minutes')
     >= public.group_limit(p_limits, 'cardsPer10Minutes') then
    return jsonb_build_object('status', 'rate_limited');
  end if;

  -- مع الغرفة، أي 10 دقائق من إنشائها. ولا تتجاوز 10 دقائق من الآن مهما كُتب في صف الغرفة
  insert into public.room_cards (room_id, host_id, recipient_id, group_id, client_id, created_at, expires_at)
  values (p_room, p_host, p_recipient, p_group, p_client_id, v_now, least(v_opened, v_now) + interval '10 minutes')
  returning * into c;
  return jsonb_build_object('status', 'ok', 'card_id', c.id, 'expires_at', c.expires_at);
end
$function$;

-- ok، أو no_card (ليست له، أو بينه وبين المضيف حظر، أو لا توجد: الجواب نفسه)، أو suspended، أو ended، أو kicked (أخرجه المضيف).
-- المضيف نفسه: ok ما دامت سارية. الشرط على العضوية الآن، لا وقت إرسال البطاقة
CREATE OR REPLACE FUNCTION public.room_card_check(p_card uuid, p_player integer)
 RETURNS text
 LANGUAGE plpgsql
 STABLE
 SECURITY INVOKER
 SET search_path = public, pg_temp
AS $function$
declare
  c          public.room_cards;
  v_host     integer;
  v_status   text;
  v_progress jsonb;
  v_stopped  timestamptz;
begin
  select * into c from public.room_cards x where x.id = p_card;
  if not found or p_player is null then return 'no_card'; end if;
  if c.group_id is not null then
    select g.suspended_at into v_stopped from public.groups g
      join public.group_members m on m.group_id = g.id and m.player_id = p_player and m.status = 'active'
     where g.id = c.group_id and g.deleted_at is null;
    if not found then return 'no_card'; end if;
  elsif p_player <> c.host_id and p_player <> c.recipient_id then
    return 'no_card';
  end if;
  if p_player <> c.host_id and (public.group_blocked(p_player, c.host_id) or (c.recipient_id is not null and exists (
    -- حظر من الشات، من أي منهما
    select 1 from public.chat_members a join public.chat_members b on b.conversation_id = a.conversation_id and b.player_id = c.recipient_id
     where a.player_id = c.host_id and (a.chat_blocked or b.chat_blocked)
  ))) then return 'no_card'; end if;
  if v_stopped is not null then return 'suspended'; end if;
  if c.expires_at <= clock_timestamp() then return 'ended'; end if;
  -- مضيف خرج من المجموعة لا يجمع أعضاءها ببطاقته
  if c.group_id is not null and not exists (
    select 1 from public.group_members m where m.group_id = c.group_id and m.player_id = c.host_id and m.status = 'active'
  ) then return 'ended'; end if;
  select r."player1Id", r.status, r."playersProgress" into v_host, v_status, v_progress from public.rooms r where r.id = c.room_id;
  if not found or v_status <> 'WAITING' or v_host <> c.host_id then return 'ended'; end if;
  if p_player <> c.host_id and coalesce((v_progress -> '__kicked') ? p_player::text, false) then return 'kicked'; end if;
  return 'ok';
end
$function$;

-- لحظة الضغط: الفحص تحت القفل، ثم سجل الدعوة. لا تعيد رمز الغرفة ولا كلمة مرورها
CREATE OR REPLACE FUNCTION public.room_card_press(p_card uuid, p_player integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY INVOKER
 SET search_path = public, pg_temp
AS $function$
declare
  c       public.room_cards;
  v_check text;
begin
  if p_card is null or p_player is null then return jsonb_build_object('status', 'invalid'); end if;
  perform pg_advisory_xact_lock(43, p_player);
  select * into c from public.room_cards x where x.id = p_card;
  if not found then return jsonb_build_object('status', 'no_card'); end if;
  -- مشترك: الطرد من المجموعة والإيقاف ينتظران، ولا ينتظر ضاغط آخر
  if c.group_id is not null then perform 1 from public.groups x where x.id = c.group_id for share; end if;
  v_check := public.room_card_check(p_card, p_player);
  if v_check <> 'ok' then return jsonb_build_object('status', v_check); end if;
  if p_player <> c.host_id then
    insert into public.room_card_invites (card_id, player_id, pressed_at) values (p_card, p_player, clock_timestamp())
    on conflict (card_id, player_id) do update set pressed_at = excluded.pressed_at;
  end if;
  return jsonb_build_object('status', 'ok', 'room_id', c.room_id, 'host_id', c.host_id, 'group_id', c.group_id, 'expires_at', c.expires_at);
end
$function$;

-- 4) التنظيف ---------------------------------------------------------------------

-- ما بلغ 60 يوماً يُحذف مع رسالته في group_purge_old. تعيد عدد الصفوف المحذوفة (الاستطلاعات والبطاقات)
CREATE OR REPLACE FUNCTION public.group_purge_polls_cards()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY INVOKER
 SET search_path = public, pg_temp
AS $function$
declare
  v_polls integer;
  v_cards integer;
begin
  delete from public.group_polls p using public.group_messages m
   where m.group_id = p.group_id and m.seq = p.seq and m.deleted_at is not null;
  get diagnostics v_polls = row_count;
  delete from public.room_cards c where c.expires_at < now() - interval '1 day';
  get diagnostics v_cards = row_count;
  return v_polls + v_cards;
end
$function$;

-- 5) الصلاحيات، ثم التأكد أن كل دالة سابقة في public لم تتغير، لا دوال المجموعات والشات وحدها --------

DO $do$
DECLARE
  f regprocedure;
BEGIN
  FOR f IN SELECT p.oid::regprocedure FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = ANY (ARRAY['group_poll_create', 'group_vote', 'group_poll_close', 'group_poll_results',
    'room_card_create', 'room_card_check', 'room_card_press', 'group_purge_polls_cards'])
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f);
  END LOOP;
  IF current_setting('matin.before_49') IS DISTINCT FROM (
    SELECT coalesce(md5(string_agg(pg_get_functiondef(p.oid), '|' ORDER BY p.oid::regprocedure::text)), 'none') FROM pg_proc p
     WHERE p.pronamespace = 'public'::regnamespace AND p.prokind IN ('f', 'p')
       AND p.proname <> ALL (ARRAY['group_poll_create', 'group_vote', 'group_poll_close', 'group_poll_results',
    'room_card_create', 'room_card_check', 'room_card_press', 'group_purge_polls_cards'])) THEN
    RAISE EXCEPTION 'تغيّرت دالة سابقة: لم يتغير شيء';
  END IF;
END
$do$;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- التحقق (قراءة فقط): صف واحد، والمتوقع:
-- new_tables = 4، all_rls = true، policies = 0، in_realtime = 0، functions = 8، unsafe_functions = 0، functions_before = 44،
-- browser_can_use = false، browser_can_run = false، server_can_use = true، linked_to_rooms = 0
WITH t AS (
  SELECT c.oid, c.relname, c.relrowsecurity FROM pg_class c
   WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relname IN ('group_polls', 'group_poll_votes', 'room_cards', 'room_card_invites')
), f AS (
  SELECT p.oid, p.prosecdef, p.proconfig FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace AND p.proname = ANY (ARRAY['group_poll_create', 'group_vote', 'group_poll_close', 'group_poll_results',
    'room_card_create', 'room_card_check', 'room_card_press', 'group_purge_polls_cards'])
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
  (SELECT bool_and(has_table_privilege('service_role', oid, 'INSERT')) FROM t) AND (SELECT bool_and(has_function_privilege('service_role', oid, 'EXECUTE')) FROM f) AS server_can_use,
  (SELECT count(*) FROM pg_constraint k WHERE k.conrelid IN (SELECT oid FROM t) AND k.confrelid = 'public.rooms'::regclass) AS linked_to_rooms;
