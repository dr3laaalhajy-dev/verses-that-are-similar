-- =============================================================================
-- 42-support-chat.sql
--
-- لا يُشغَّل قبل المراجعة. يُشغَّل بعد 11 (ربط المشرف باللاعب)، على matin-test أولاً، ثم على الإنتاج بموافقة.
--
-- محادثة الدعم بين اللاعب والإدارة. جداول جديدة فارغة، ودوال جديدة، وصف واحد جديد (13) في system_settings.
-- لا يغيّر جدولاً موجوداً ولا دالة ولا بيانات، ولا علاقة له بجداول محادثات الأصدقاء (34 إلى 41).
--   support_tickets     الطلب والمحادثة: صاحبها، ومشرفها الآن، وحالتها (waiting ثم active ثم closed)
--   support_messages    الرسائل. الرسالة رقم 1 هي نص المشكلة. كل النصوص مشفّرة من الخادم
--   support_ratings     أرقام التقييم فقط (حُلّت / النجوم)، بلا اسم اللاعب ولا رقمه. الملاحظة في الطلب نفسه
--   support_admins      اسم العرض الذي يراه اللاعب لكل مشرف
--   support_blocks      اللاعبون الذين منعهم المؤسس من خدمة الدعم
--
--   support_open     طلب جديد: واحد مفتوح لكل لاعب، و5 دقائق بعد إغلاق السابق
--   support_accept   القبول: تحديث واحد مشروط بأن الطلب ما زال ينتظر، يقفل صفّه. الثاني يجده مقبولاً
--   support_send     رسالة من اللاعب أو من مشرف المحادثة. اللاعب: 10 في الدقيقة و100 في الساعة
--   support_switch   "طلب مشرف آخر": بعد 5 دقائق من القبول بلا رسالة من المشرف، بساعة القاعدة نفسها
--   support_requeue  يعيد للقائمة ما قُبل قبل 15 دقيقة بلا رسالة، وما فقد مشرفه الصلاحية
--   support_stats    أرقام كل مشرف للمؤسس
--
-- رسالة الترحيب التلقائية (automatic) لا تُحسب رسالة من المشرف.
-- حذف حساب اللاعب يحذف طلباته ورسائله وملاحظاته، وتبقى أرقام التقييم بلا صاحب. حذف المشرف لا يحذف المحادثة.
-- المفتاح يبدأ مخفياً، وهو مستقل عن مفتاح محادثات الأصدقاء (12). للتغيير لاحقاً، سطر واحد:
--   إظهار: UPDATE public.system_settings SET version_control = '{"supportVisible":true}'::jsonb,  updated_at = now() WHERE id = 13;
--   إخفاء: UPDATE public.system_settings SET version_control = '{"supportVisible":false}'::jsonb, updated_at = now() WHERE id = 13;
--
-- للخادم فقط (service_role): RLS بلا سياسات، ولا صلاحيات لـ anon أو authenticated، ولا إضافة إلى Realtime.
-- كل الدوال SECURITY INVOKER و search_path ثابت. يمكن تشغيله مرتين بلا ضرر. التراجع: 42-rollback.sql
-- =============================================================================

BEGIN;
SET LOCAL lock_timeout = '3s';

DO $do$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.system_settings
    WHERE id = 13 AND (version_control IS NULL OR NOT (version_control ? 'supportVisible'))
  ) THEN
    RAISE EXCEPTION 'الصف 13 في system_settings مستعمل لشيء آخر: لم يتغير شيء';
  END IF;
END
$do$;

CREATE TABLE IF NOT EXISTS public.support_tickets (
  id                bigint      GENERATED ALWAYS AS IDENTITY,
  player_id         integer     NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
  status            text        NOT NULL DEFAULT 'waiting',
  admin_id          integer     REFERENCES public.admins(id) ON DELETE SET NULL,
  admin_name        text,                            -- كما ظهر للاعب: "المشرف فلان"
  accepted_at       timestamptz,
  admin_first_at    timestamptz,                     -- أول رسالة كتبها المشرف بعد القبول
  requeued_at       timestamptz,                     -- آخر مرة عاد فيها إلى القائمة
  barred_admin_id   integer     REFERENCES public.admins(id) ON DELETE SET NULL,
  barred_until      timestamptz,                     -- طلب اللاعب غيره: لا يقبله قبل هذا الوقت
  last_seq          bigint      NOT NULL DEFAULT 0,
  last_message_at   timestamptz NOT NULL DEFAULT now(),
  player_read_seq   bigint      NOT NULL DEFAULT 0,
  admin_read_seq    bigint      NOT NULL DEFAULT 0,
  player_open_until timestamptz,                     -- المحادثة أمامه الآن: لا إشعار
  admin_open_until  timestamptz,
  created_at        timestamptz NOT NULL DEFAULT now(),
  closed_at         timestamptz,
  closed_by         text,
  rating_note       text,                            -- مشفّرة، وتُحذف مع الطلب
  CONSTRAINT support_tickets_pkey PRIMARY KEY (id),
  CONSTRAINT support_tickets_state_check CHECK (
    (status = 'waiting' AND admin_id IS NULL AND accepted_at IS NULL AND closed_at IS NULL)
    OR (status = 'active' AND accepted_at IS NOT NULL AND closed_at IS NULL)
    OR (status = 'closed' AND closed_at IS NOT NULL AND closed_by IS NOT NULL AND closed_by IN ('player', 'admin'))
  ),
  CONSTRAINT support_tickets_note_length CHECK (rating_note IS NULL OR char_length(rating_note) BETWEEN 1 AND 3000),
  -- المشفّر فقط، بصيغة chat_send في 39
  CONSTRAINT support_tickets_note_sealed CHECK (rating_note IS NULL OR rating_note ~ '^v[0-9]{1,3}:[A-Za-z0-9_-]{16}:[A-Za-z0-9_-]{22}:[A-Za-z0-9_-]+$')
);
-- طلب مفتوح واحد لكل لاعب
CREATE UNIQUE INDEX IF NOT EXISTS uq_support_tickets_one_open ON public.support_tickets (player_id) WHERE status <> 'closed';
CREATE INDEX IF NOT EXISTS idx_support_tickets_player ON public.support_tickets (player_id, id DESC);
CREATE INDEX IF NOT EXISTS idx_support_tickets_status ON public.support_tickets (status, id DESC);
CREATE INDEX IF NOT EXISTS idx_support_tickets_admin  ON public.support_tickets (admin_id, status, id DESC);

CREATE TABLE IF NOT EXISTS public.support_messages (
  ticket_id  bigint      NOT NULL REFERENCES public.support_tickets(id) ON DELETE CASCADE,
  seq        bigint      NOT NULL,
  sender     text        NOT NULL,
  admin_name text,                                   -- لرسائل المشرف فقط
  automatic  boolean     NOT NULL DEFAULT false,     -- الترحيب
  client_id  uuid        NOT NULL,                   -- إعادة الإرسال لا تكرّر الرسالة
  body       text        NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT support_messages_pkey PRIMARY KEY (ticket_id, seq),
  CONSTRAINT support_messages_client_key UNIQUE (ticket_id, client_id),
  CONSTRAINT support_messages_sender_check CHECK (sender IN ('player', 'admin')),
  CONSTRAINT support_messages_body_length CHECK (char_length(body) BETWEEN 1 AND 5500),
  -- المشفّر فقط، بصيغة chat_send في 39: لا يُحفظ نص مكشوف حتى لو أخطأ الخادم
  CONSTRAINT support_messages_body_sealed CHECK (body ~ '^v[0-9]{1,3}:[A-Za-z0-9_-]{16}:[A-Za-z0-9_-]{22}:[A-Za-z0-9_-]+$')
);

CREATE TABLE IF NOT EXISTS public.support_ratings (
  id         bigint      GENERATED ALWAYS AS IDENTITY,
  ticket_id  bigint      REFERENCES public.support_tickets(id) ON DELETE SET NULL,
  admin_id   integer     REFERENCES public.admins(id) ON DELETE CASCADE,
  solved     boolean,
  stars      smallint,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT support_ratings_pkey PRIMARY KEY (id),
  CONSTRAINT support_ratings_ticket_key UNIQUE (ticket_id),
  CONSTRAINT support_ratings_stars_check CHECK (stars BETWEEN 1 AND 5)
);
CREATE INDEX IF NOT EXISTS idx_support_ratings_admin ON public.support_ratings (admin_id);

CREATE TABLE IF NOT EXISTS public.support_admins (
  admin_id     integer     NOT NULL REFERENCES public.admins(id) ON DELETE CASCADE,
  display_name text        NOT NULL,
  updated_at   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT support_admins_pkey PRIMARY KEY (admin_id),
  CONSTRAINT support_admins_name_length CHECK (char_length(display_name) BETWEEN 2 AND 30)
);

CREATE TABLE IF NOT EXISTS public.support_blocks (
  player_id  integer     NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT support_blocks_pkey PRIMARY KEY (player_id)
);

ALTER TABLE public.support_tickets  ENABLE ROW LEVEL SECURITY;  -- كلها بلا سياسات عن قصد
ALTER TABLE public.support_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.support_ratings  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.support_admins   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.support_blocks   ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.support_tickets, public.support_messages, public.support_ratings, public.support_admins, public.support_blocks
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON SEQUENCE public.support_tickets_id_seq, public.support_ratings_id_seq FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE
  ON public.support_tickets, public.support_messages, public.support_ratings, public.support_admins, public.support_blocks
  TO service_role;

CREATE OR REPLACE FUNCTION public.support_open(p_player integer, p_client_id uuid, p_body text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY INVOKER
 SET search_path = public, pg_temp
AS $function$
declare
  v_ticket bigint;
  v_closed timestamptz;
  v_now    timestamptz;
begin
  if p_player is null or p_client_id is null or p_body is null or p_body = '' then
    return jsonb_build_object('status', 'invalid');
  end if;
  -- طلبات اللاعب نفسه واحداً بعد الآخر
  perform pg_advisory_xact_lock(42, p_player);
  if exists (select 1 from public.support_blocks b where b.player_id = p_player) then
    return jsonb_build_object('status', 'blocked');
  end if;
  select t.id into v_ticket from public.support_tickets t where t.player_id = p_player and t.status <> 'closed';
  if found then
    return jsonb_build_object('status', 'exists', 'ticket_id', v_ticket);
  end if;
  v_now := clock_timestamp();
  select max(t.closed_at) into v_closed from public.support_tickets t where t.player_id = p_player;
  if v_closed > v_now - interval '5 minutes' then
    return jsonb_build_object('status', 'cooldown', 'retry_at', v_closed + interval '5 minutes');
  end if;
  insert into public.support_tickets (player_id, last_seq, player_read_seq, last_message_at, created_at)
  values (p_player, 1, 1, v_now, v_now)
  returning id into v_ticket;
  insert into public.support_messages (ticket_id, seq, sender, client_id, body, created_at)
  values (v_ticket, 1, 'player', p_client_id, p_body, v_now);
  return jsonb_build_object('status', 'opened', 'ticket_id', v_ticket);
end $function$;

CREATE OR REPLACE FUNCTION public.support_accept(
  p_ticket bigint, p_admin integer, p_admin_name text, p_client_id uuid, p_body text
)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY INVOKER
 SET search_path = public, pg_temp
AS $function$
declare
  t     public.support_tickets;
  v_now timestamptz := clock_timestamp();
begin
  if p_ticket is null or p_admin is null or p_admin_name is null or p_client_id is null or p_body is null then
    return jsonb_build_object('status', 'invalid');
  end if;
  -- الشرط والتغيير في أمر واحد يقفل الصف: مشرفان في اللحظة نفسها، ينتظر الثاني الأول ثم لا يجد طلباً ينتظر
  update public.support_tickets s
     set status = 'active', admin_id = p_admin, admin_name = p_admin_name, accepted_at = v_now, admin_first_at = null,
         admin_read_seq = 0, admin_open_until = null, last_seq = s.last_seq + 1, last_message_at = v_now
   where s.id = p_ticket and s.status = 'waiting'
     and not coalesce(s.barred_admin_id = p_admin and s.barred_until > v_now, false)
  returning s.* into t;
  if not found then
    select * into t from public.support_tickets s where s.id = p_ticket;
    if not found then return jsonb_build_object('status', 'not_found'); end if;
    return jsonb_build_object('status', case
      when t.status = 'waiting' then 'barred'
      when t.status = 'closed' then 'closed'
      when t.admin_id = p_admin then 'mine'
      else 'taken' end);
  end if;
  insert into public.support_messages (ticket_id, seq, sender, admin_name, automatic, client_id, body, created_at)
  values (t.id, t.last_seq, 'admin', p_admin_name, true, p_client_id, p_body, v_now);
  return jsonb_build_object('status', 'accepted', 'player_id', t.player_id);
end $function$;

-- p_side: 'player' أو 'admin'. و p_actor رقم اللاعب أو رقم المشرف
CREATE OR REPLACE FUNCTION public.support_send(
  p_ticket bigint, p_side text, p_actor integer, p_client_id uuid, p_body text
)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY INVOKER
 SET search_path = public, pg_temp
AS $function$
declare
  t     public.support_tickets;
  m     public.support_messages;
  v_now timestamptz;
begin
  if p_ticket is null or p_actor is null or p_client_id is null or p_body is null or p_body = ''
     or p_side is null or p_side not in ('player', 'admin') then
    return jsonb_build_object('status', 'invalid');
  end if;
  select * into t from public.support_tickets s where s.id = p_ticket for update;
  if not found or (p_side = 'player' and t.player_id <> p_actor) then
    return jsonb_build_object('status', 'not_found');
  end if;
  if p_side = 'admin' and t.admin_id is distinct from p_actor then
    return jsonb_build_object('status', 'not_yours');
  end if;
  select * into m from public.support_messages x where x.ticket_id = p_ticket and x.client_id = p_client_id and x.sender = p_side;
  if found then
    return jsonb_build_object('status', 'duplicate', 'seq', m.seq, 'created_at', m.created_at);
  end if;
  if t.status <> 'active' then
    return jsonb_build_object('status', 'not_active');
  end if;
  v_now := clock_timestamp();
  if p_side = 'admin' and t.admin_first_at is null and t.accepted_at <= v_now - interval '15 minutes' then
    return jsonb_build_object('status', 'expired');
  end if;
  if p_side = 'player' and (
       (select count(*) from public.support_messages x
         where x.ticket_id = p_ticket and x.sender = 'player' and x.created_at > v_now - interval '1 minute') >= 10
    or (select count(*) from public.support_messages x
         where x.ticket_id = p_ticket and x.sender = 'player' and x.created_at > v_now - interval '1 hour') >= 100
  ) then
    return jsonb_build_object('status', 'rate_limited');
  end if;

  update public.support_tickets s
     set last_seq = s.last_seq + 1, last_message_at = v_now,
         admin_first_at  = case when p_side = 'admin' then coalesce(s.admin_first_at, v_now) else s.admin_first_at end,
         player_read_seq = case when p_side = 'player' then s.last_seq + 1 else s.player_read_seq end,
         admin_read_seq  = case when p_side = 'admin' then s.last_seq + 1 else s.admin_read_seq end
   where s.id = p_ticket
  returning s.* into t;
  insert into public.support_messages (ticket_id, seq, sender, admin_name, client_id, body, created_at)
  values (p_ticket, t.last_seq, p_side, case when p_side = 'admin' then t.admin_name end, p_client_id, p_body, v_now);
  return jsonb_build_object('status', 'sent', 'seq', t.last_seq, 'created_at', v_now);
end $function$;

CREATE OR REPLACE FUNCTION public.support_switch(p_ticket bigint, p_player integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY INVOKER
 SET search_path = public, pg_temp
AS $function$
declare
  t     public.support_tickets;
  v_now timestamptz;
begin
  select * into t from public.support_tickets s where s.id = p_ticket and s.player_id = p_player for update;
  if not found then return jsonb_build_object('status', 'not_found'); end if;
  if t.status <> 'active' then return jsonb_build_object('status', 'not_active'); end if;
  v_now := clock_timestamp();
  -- مضت 5 دقائق بلا رسالة منه. من تأخر أكثر منها ثم ردّ يبقى الزر متاحاً عنده
  if coalesce(t.admin_first_at, v_now) < t.accepted_at + interval '5 minutes' then
    return jsonb_build_object('status', 'too_early');
  end if;
  update public.support_tickets s
     set status = 'waiting', admin_id = null, admin_name = null, accepted_at = null, admin_first_at = null,
         admin_open_until = null, requeued_at = v_now,
         barred_admin_id = t.admin_id, barred_until = v_now + interval '30 minutes'
   where s.id = t.id;
  return jsonb_build_object('status', 'released', 'admin_id', t.admin_id);
end $function$;

-- p_allowed: المشرفون الذين لهم صلاحية الرد الآن. كل طلب يعود يظهر في نتيجة طلب واحد فقط، فلا يتكرر الإشعار.
CREATE OR REPLACE FUNCTION public.support_requeue(p_allowed integer[])
 RETURNS TABLE (ticket_id bigint, player_id integer, admin_id integer, reason text)
 LANGUAGE sql
 SECURITY INVOKER
 SET search_path = public, pg_temp
AS $function$
  with stale as (
    select t.id, t.admin_id,
           case when t.admin_id is null or not (t.admin_id = any (p_allowed)) then 'left' else 'silent' end as reason
      from public.support_tickets t
     where t.status = 'active'
       and (t.admin_id is null
            or not (t.admin_id = any (p_allowed))
            or (t.admin_first_at is null and t.accepted_at <= clock_timestamp() - interval '15 minutes'))
       for update skip locked
  )
  update public.support_tickets s
     set status = 'waiting', admin_id = null, admin_name = null, accepted_at = null, admin_first_at = null,
         admin_open_until = null, requeued_at = clock_timestamp()
    from stale
   where s.id = stale.id
  returning s.id, s.player_id, stale.admin_id, stale.reason;
$function$;

CREATE OR REPLACE FUNCTION public.support_stats()
 RETURNS TABLE (admin_id integer, conversations bigint, ratings bigint, stars_avg numeric, solved_yes bigint, solved_answers bigint)
 LANGUAGE sql
 STABLE
 SECURITY INVOKER
 SET search_path = public, pg_temp
AS $function$
  select coalesce(c.admin_id, r.admin_id), coalesce(c.n, 0), coalesce(r.n, 0), r.stars_avg, coalesce(r.yes, 0), coalesce(r.answers, 0)
    from (select t.admin_id, count(*) as n from public.support_tickets t where t.admin_id is not null group by t.admin_id) c
    full join (
      select x.admin_id, count(*) as n, round(avg(x.stars), 2) as stars_avg,
             count(*) filter (where x.solved) as yes, count(x.solved) as answers
        from public.support_ratings x where x.admin_id is not null group by x.admin_id
    ) r on r.admin_id = c.admin_id;
$function$;

REVOKE ALL ON FUNCTION
  public.support_open(integer, uuid, text), public.support_accept(bigint, integer, text, uuid, text),
  public.support_send(bigint, text, integer, uuid, text), public.support_switch(bigint, integer),
  public.support_requeue(integer[]), public.support_stats()
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION
  public.support_open(integer, uuid, text), public.support_accept(bigint, integer, text, uuid, text),
  public.support_send(bigint, text, integer, uuid, text), public.support_switch(bigint, integer),
  public.support_requeue(integer[]), public.support_stats()
  TO service_role;

INSERT INTO public.system_settings (id, version_control)
VALUES (13, '{"supportVisible":false}'::jsonb)
ON CONFLICT (id) DO NOTHING;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- التحقق (قراءة فقط): صف واحد، والمتوقع:
-- new_tables = 5، all_rls = true، policies = 0، in_realtime = 0، one_open_only = true، functions = 6، unsafe_functions = 0،
-- browser_can_use = false، browser_can_run = false، server_can_use = true، support_visible = false
SELECT
  (SELECT count(*) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relname LIKE 'support\_%') AS new_tables,
  (SELECT bool_and(c.relrowsecurity) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relname LIKE 'support\_%') AS all_rls,
  (SELECT count(*) FROM pg_policies WHERE schemaname = 'public' AND tablename LIKE 'support\_%') AS policies,
  (SELECT count(*) FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename LIKE 'support\_%') AS in_realtime,
  (SELECT i.indisunique AND i.indisvalid FROM pg_index i WHERE i.indexrelid = 'public.uq_support_tickets_one_open'::regclass) AS one_open_only,
  (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'support\_%') AS functions,
  (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'support\_%'
      AND (p.prosecdef OR NOT coalesce('search_path=public, pg_temp' = ANY (p.proconfig), false))) AS unsafe_functions,
  (SELECT bool_or(has_table_privilege(r, c.oid, 'SELECT, INSERT, UPDATE, DELETE'))
     FROM pg_class c, unnest(ARRAY['anon', 'authenticated']) r
    WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relname LIKE 'support\_%') AS browser_can_use,
  (SELECT bool_or(has_function_privilege(r, p.oid, 'EXECUTE'))
     FROM pg_proc p, unnest(ARRAY['anon', 'authenticated']) r
    WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'support\_%') AS browser_can_run,
  (SELECT bool_and(has_table_privilege('service_role', c.oid, 'INSERT')) FROM pg_class c
    WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relname LIKE 'support\_%')
  AND (SELECT bool_and(has_function_privilege('service_role', p.oid, 'EXECUTE')) FROM pg_proc p
    WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'support\_%') AS server_can_use,
  (SELECT version_control ->> 'supportVisible' FROM public.system_settings WHERE id = 13) AS support_visible;
