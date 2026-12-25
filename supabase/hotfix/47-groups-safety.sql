-- =============================================================================
-- 47-groups-safety.sql
--
-- لا يُشغَّل قبل المراجعة. يُشغَّل بعد 43 و 44 و 45 و 46، على matin-test أولاً، ثم على الإنتاج بموافقة.
--
-- الأمان والإدارة في المجموعات (المرحلة 5 من docs/groups-design.md). ثلاثة جداول:
--   group_reports           بلاغ عن رسالة أو عضو أو المجموعة نفسها، ومعه اسم المجموعة ووصفها وشكلها وقت البلاغ، ورد الإدارة
--   group_report_messages   الدليل: الرسالة المبلَّغ عنها وحتى 3 قبلها و3 بعدها، بنصها المشفّر كما حُفظ
--   group_word_warnings     تنبيهات فلتر الكلمات: من، وفي أي مجموعة، ومتى، وأي نوع. بلا نص
--
-- الدوال:
--   group_report            يحفظ البلاغ والدليل معاً. لمن هو عضو، أو خرج أو حُذفت المجموعة منذ أقل من 72 ساعة، وعن رسائل كان يراها.
--                           بلاغ واحد لكل رسالة. وعن العضو أو المجموعة: لا ثانٍ ما دام الأول مفتوحاً، ولا خلال 24 ساعة
--   group_admin_suspend     إيقاف مجموعة مبلَّغ عنها، ورفع الإيقاف
--   group_admin_delete      حذف مجموعة مبلَّغ عنها. تختفي فوراً وتُمحى بعد 72 ساعة كأي مجموعة محذوفة
--   group_purge_reports     المهمة اليومية: الدليل بعد 6 أشهر من إغلاق البلاغ، والبلاغ نفسه بعد سنة من إغلاقه، والتنبيهات بعد 6 أشهر
--
-- لا أحد من اللاعبين يعرف من أبلغ: لا يُكتب البلاغ في group_events ولا في رسائل النظام، ولا يعود رقم المُبلِغ في أي مسار للاعبين.
-- من هو المشرف وما صلاحيته يفحصه الخادم قبل الاستدعاء (adminPermissions.ts). دوال الإدارة ترفض مجموعة لم يُبلَّغ عنها.
--
-- group_id في البلاغ بلا ربط عن قصد: يبقى البلاغ بعد محو المجموعة، والرقم لازم لفك نص الدليل.
-- حذف حساب: يبقى البلاغ بلا رقم صاحبه (مُبلِغاً كان أو مُبلَّغاً عنه)، وتُحذف رسائله من كل دليل، وتنبيهاته.
--
-- لا يغيّر player_reports ولا أي جدول أو دالة سابقة، ويتأكد من ذلك.
-- للخادم فقط (service_role): RLS بلا سياسات، ولا صلاحيات لـ anon أو authenticated، ولا إضافة إلى Realtime.
-- كل الدوال SECURITY INVOKER و search_path ثابت. يمكن تشغيله مرتين بلا ضرر. التراجع: 47-rollback.sql
-- =============================================================================

BEGIN;
SET LOCAL lock_timeout = '3s';

DO $do$
BEGIN
  IF to_regclass('public.groups') IS NULL OR to_regclass('public.group_deleted_texts') IS NULL
     OR to_regprocedure('public.group_close(bigint, integer)') IS NULL OR to_regprocedure('public.group_limit(jsonb, text)') IS NULL THEN
    RAISE EXCEPTION 'شغّل 43 أولاً: لم يتغير شيء';
  END IF;
  IF to_regprocedure('public.group_change_check(bigint, integer, text)') IS NULL THEN
    RAISE EXCEPTION 'شغّل 44 أولاً: لم يتغير شيء';
  END IF;
  IF to_regprocedure('public.group_delete_message(bigint, integer, bigint)') IS NULL THEN
    RAISE EXCEPTION 'شغّل 46 أولاً: لم يتغير شيء';
  END IF;
  IF EXISTS (
    SELECT 1 FROM (VALUES ('group_reports', 'group_name'), ('group_report_messages', 'is_reported'), ('group_word_warnings', 'sender_id')) t(tab, col)
     WHERE to_regclass('public.' || t.tab) IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM information_schema.columns c
                        WHERE c.table_schema = 'public' AND c.table_name = t.tab AND c.column_name = t.col)
  ) THEN
    RAISE EXCEPTION 'يوجد جدول group_reports أو group_report_messages أو group_word_warnings لشيء آخر: لم يتغير شيء';
  END IF;
  PERFORM set_config('matin.before_47', (
    SELECT coalesce(md5(string_agg(pg_get_functiondef(p.oid), '|' ORDER BY p.oid::regprocedure::text)), 'none') FROM pg_proc p
     WHERE p.pronamespace = 'public'::regnamespace
       AND (p.proname LIKE 'chat\_%' OR p.proname LIKE 'support\_%' OR p.proname LIKE 'group\_%')
       AND p.proname <> ALL (ARRAY['group_report', 'group_admin_suspend', 'group_admin_delete', 'group_purge_reports'])), true);
END
$do$;

-- 1) الجداول --------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.group_reports (
  id                uuid        NOT NULL DEFAULT gen_random_uuid(),
  report_number     bigint      GENERATED ALWAYS AS IDENTITY,
  kind              text        NOT NULL,
  group_id          bigint      NOT NULL,                       -- بلا ربط: يبقى البلاغ بعد محو المجموعة
  seq               bigint,                                     -- لبلاغ الرسالة
  reporter_id       integer     REFERENCES public.players(id) ON DELETE SET NULL,
  reported_id       integer     REFERENCES public.players(id) ON DELETE SET NULL,   -- صاحب الرسالة أو العضو
  leader_id         integer     REFERENCES public.players(id) ON DELETE SET NULL,   -- قائد المجموعة وقت البلاغ
  group_name        text        NOT NULL,
  group_description text        NOT NULL DEFAULT '',
  group_icon        smallint    NOT NULL,
  group_color       smallint    NOT NULL,
  reason            text        NOT NULL,
  note              text,
  status            text        NOT NULL DEFAULT 'new',
  created_at        timestamptz NOT NULL DEFAULT now(),
  reviewed_at       timestamptz,
  reviewed_by       integer     REFERENCES public.admins(id) ON DELETE SET NULL,
  admin_reply       text,
  reply_template    text,
  replied_at        timestamptz,
  replied_by        integer     REFERENCES public.admins(id) ON DELETE SET NULL,
  reply_seen_at     timestamptz,
  CONSTRAINT group_reports_pkey PRIMARY KEY (id),
  CONSTRAINT group_reports_kind_check CHECK (kind IN ('message', 'member', 'group') AND (kind = 'message') = (seq IS NOT NULL)),
  CONSTRAINT group_reports_reason_check CHECK (reason IN ('offensive_name', 'offensive_behavior', 'cheating', 'other')),
  CONSTRAINT group_reports_note_check CHECK (note IS NULL OR char_length(note) BETWEEN 1 AND 200),
  CONSTRAINT group_reports_status_check CHECK (status IN ('new', 'reviewed', 'dismissed') AND (status = 'new') = (reviewed_at IS NULL)),
  CONSTRAINT group_reports_reply_check CHECK (admin_reply IS NULL OR char_length(admin_reply) <= 500),
  CONSTRAINT group_reports_template_check CHECK (reply_template IS NULL OR reply_template IN ('reviewed', 'no_action'))
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_group_reports_message ON public.group_reports (reporter_id, group_id, seq) WHERE kind = 'message' AND reporter_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_group_reports_reporter ON public.group_reports (reporter_id, created_at) WHERE reporter_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_group_reports_group    ON public.group_reports (group_id, created_at);
CREATE INDEX IF NOT EXISTS idx_group_reports_status   ON public.group_reports (status, created_at);
-- لحذف الحساب
CREATE INDEX IF NOT EXISTS idx_group_reports_reported ON public.group_reports (reported_id) WHERE reported_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_group_reports_leader   ON public.group_reports (leader_id) WHERE leader_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.group_report_messages (
  report_id   uuid        NOT NULL REFERENCES public.group_reports(id) ON DELETE CASCADE,
  seq         bigint      NOT NULL,
  sender_id   integer     NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
  body        text        NOT NULL,
  sent_at     timestamptz NOT NULL,
  is_reported boolean     NOT NULL DEFAULT false,
  was_deleted boolean     NOT NULL DEFAULT false,               -- حُذفت للجميع قبل البلاغ، ونصها من نسخة الدليل
  CONSTRAINT group_report_messages_pkey PRIMARY KEY (report_id, seq),
  CONSTRAINT group_report_messages_body_sealed CHECK (
    char_length(body) <= 5500 AND body ~ '^v[0-9]{1,3}:[A-Za-z0-9_-]{16}:[A-Za-z0-9_-]{22}:[A-Za-z0-9_-]+$')
);
CREATE INDEX IF NOT EXISTS idx_group_report_messages_sender ON public.group_report_messages (sender_id);

CREATE TABLE IF NOT EXISTS public.group_word_warnings (
  id         bigint      GENERATED ALWAYS AS IDENTITY,
  sender_id  integer     NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
  group_id   bigint      REFERENCES public.groups(id) ON DELETE SET NULL,
  kind       text        NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT group_word_warnings_pkey PRIMARY KEY (id),
  CONSTRAINT group_word_warnings_kind_check CHECK (kind ~ '^[a-z_]{1,30}$')
);
CREATE INDEX IF NOT EXISTS idx_group_word_warnings_sender  ON public.group_word_warnings (sender_id);
CREATE INDEX IF NOT EXISTS idx_group_word_warnings_group   ON public.group_word_warnings (group_id) WHERE group_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_group_word_warnings_created ON public.group_word_warnings (created_at);

ALTER TABLE public.group_reports         ENABLE ROW LEVEL SECURITY;  -- بلا سياسات عن قصد
ALTER TABLE public.group_report_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.group_word_warnings   ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.group_reports, public.group_report_messages, public.group_word_warnings FROM PUBLIC, anon, authenticated;
REVOKE ALL ON SEQUENCE public.group_reports_report_number_seq, public.group_word_warnings_id_seq FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.group_reports, public.group_report_messages, public.group_word_warnings TO service_role;

-- 2) البلاغ ----------------------------------------------------------------------

-- p_seq لبلاغ الرسالة، و p_target لبلاغ العضو. النص يُنسخ من الجدول هنا: لا يُقرأ شيء عن الرسالة من الجهاز
CREATE OR REPLACE FUNCTION public.group_report(
  p_reporter integer, p_group bigint, p_kind text, p_seq bigint, p_target integer, p_reason text, p_note text, p_limits jsonb
)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY INVOKER
 SET search_path = public, pg_temp
AS $function$
declare
  g          public.groups;
  me         public.group_members;
  m          public.group_messages;
  v_now      timestamptz;
  v_until    bigint;
  v_body     text;
  v_reported integer;
  v_id       uuid;
begin
  if p_reporter is null or p_group is null or p_kind is null or p_reason is null or p_kind not in ('message', 'member', 'group')
     or (p_kind = 'message') <> (p_seq is not null) or (p_kind = 'member') <> (p_target is not null) then
    return jsonb_build_object('status', 'invalid');
  end if;
  -- بلاغات اللاعب نفسه واحداً بعد الآخر: طلبان معاً لا يتجاوزان الحد ولا يكرران
  perform pg_advisory_xact_lock(43, p_reporter);
  -- مشترك: لا تُحذف الرسالة ولا المجموعة بين القراءة والنسخ
  select * into g from public.groups x where x.id = p_group for share;
  v_now := clock_timestamp();
  if g.id is null or g.deleted_at <= v_now - interval '72 hours' then return jsonb_build_object('status', 'not_found'); end if;
  select * into me from public.group_members x where x.group_id = p_group and x.player_id = p_reporter;
  if not found or (me.status <> 'active' and me.ended_at <= v_now - interval '72 hours') then
    return jsonb_build_object('status', 'not_found');
  end if;
  v_until := coalesce(me.until_seq, g.last_seq);

  if p_kind = 'message' then
    select * into m from public.group_messages x
     where x.group_id = p_group and x.seq = p_seq and x.seq > me.from_seq and x.seq <= v_until
       and x.kind <> 'system' and x.created_at >= v_now - interval '60 days';
    if not found then return jsonb_build_object('status', 'no_message'); end if;
    if m.sender_id = p_reporter then return jsonb_build_object('status', 'self'); end if;
    v_reported := m.sender_id;
    v_body := m.body;
    if m.deleted_at is not null then
      select d.body into v_body from public.group_deleted_texts d
       where d.group_id = p_group and d.seq = p_seq and d.deleted_at > v_now - interval '72 hours';
    end if;
  elsif p_kind = 'member' then
    if p_target = p_reporter then return jsonb_build_object('status', 'self'); end if;
    -- كانا فيها في وقت واحد
    if not exists (
      select 1 from public.group_members t
       where t.group_id = p_group and t.player_id = p_target
         and (t.ended_at is null or t.ended_at >= me.joined_at) and (me.ended_at is null or t.joined_at <= me.ended_at)
    ) then return jsonb_build_object('status', 'no_member'); end if;
    v_reported := p_target;
  end if;

  if exists (
    select 1 from public.group_reports r
     where r.reporter_id = p_reporter and r.group_id = p_group and r.kind = p_kind
       and ((p_kind = 'message' and r.seq = p_seq)
         or (p_kind <> 'message' and r.reported_id is not distinct from v_reported and (r.status = 'new' or r.created_at > v_now - interval '24 hours')))
  ) then return jsonb_build_object('status', 'repeated'); end if;
  if p_kind = 'message' and v_body is null then return jsonb_build_object('status', 'evidence_gone'); end if;
  if (select count(*) from public.group_reports r where r.reporter_id = p_reporter and r.created_at > v_now - interval '24 hours')
     >= public.group_limit(p_limits, 'reportsPerDay') then
    return jsonb_build_object('status', 'rate_limited');
  end if;

  insert into public.group_reports (kind, group_id, seq, reporter_id, reported_id, leader_id, group_name, group_description, group_icon, group_color, reason, note, created_at)
  values (p_kind, p_group, p_seq, p_reporter, v_reported,
          (select x.player_id from public.group_members x where x.group_id = p_group and x.role = 'leader'),
          g.name, g.description, g.icon, g.color, p_reason, p_note, v_now)
  returning id into v_id;
  if p_kind = 'message' then
    insert into public.group_report_messages (report_id, seq, sender_id, body, sent_at, is_reported, was_deleted)
    values (v_id, p_seq, m.sender_id, v_body, m.created_at, true, m.deleted_at is not null);
    -- ما حولها: مما كان يراه المُبلِغ وهو عضو فقط، وبلا المحذوف
    insert into public.group_report_messages (report_id, seq, sender_id, body, sent_at)
    select v_id, near.seq, near.sender_id, near.body, near.created_at from (
      (select x.* from public.group_messages x
        where x.group_id = p_group and x.seq < p_seq and x.seq > me.from_seq and x.kind <> 'system' and x.body is not null and x.created_at >= v_now - interval '60 days'
        order by x.seq desc limit 3)
      union all
      (select x.* from public.group_messages x
        where x.group_id = p_group and x.seq > p_seq and x.seq <= v_until and x.kind <> 'system' and x.body is not null
        order by x.seq limit 3)
    ) near;
  end if;
  return jsonb_build_object('status', 'ok');
end
$function$;

-- 3) الإدارة ---------------------------------------------------------------------

-- changed: تغيّر شيء، فيُسجَّل ويُخبَر الأعضاء
CREATE OR REPLACE FUNCTION public.group_admin_suspend(p_group bigint, p_admin integer, p_suspended boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY INVOKER
 SET search_path = public, pg_temp
AS $function$
declare
  g public.groups;
begin
  if p_group is null or p_admin is null or p_suspended is null then return jsonb_build_object('status', 'invalid'); end if;
  select * into g from public.groups x where x.id = p_group and x.deleted_at is null for update;
  if not found or not exists (select 1 from public.group_reports r where r.group_id = p_group) then
    return jsonb_build_object('status', 'not_found');
  end if;
  if (g.suspended_at is not null) = p_suspended then return jsonb_build_object('status', 'ok', 'changed', false); end if;
  update public.groups x
     set suspended_at = case when p_suspended then clock_timestamp() end, suspended_by = case when p_suspended then p_admin end
   where x.id = p_group;
  -- actor_id فارغ: الفاعل من الإدارة لا لاعب. اسمه في سجل نشاط المشرفين
  insert into public.group_events (group_id, kind) values (p_group, case when p_suspended then 'suspend' else 'resume' end);
  return jsonb_build_object('status', 'ok', 'changed', true);
end
$function$;

CREATE OR REPLACE FUNCTION public.group_admin_delete(p_group bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY INVOKER
 SET search_path = public, pg_temp
AS $function$
begin
  if p_group is null then return jsonb_build_object('status', 'invalid'); end if;
  perform 1 from public.groups x where x.id = p_group and x.deleted_at is null for update;
  if not found or not exists (select 1 from public.group_reports r where r.group_id = p_group) then
    return jsonb_build_object('status', 'not_found');
  end if;
  perform public.group_close(p_group, null);
  return jsonb_build_object('status', 'ok');
end
$function$;

-- 4) التنظيف ---------------------------------------------------------------------

-- البلاغ المفتوح لا يُحذف مهما طال. تعيد عدد الصفوف المحذوفة
CREATE OR REPLACE FUNCTION public.group_purge_reports()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY INVOKER
 SET search_path = public, pg_temp
AS $function$
declare
  v_total integer := 0;
  v_count integer;
begin
  delete from public.group_report_messages e using public.group_reports r
   where r.id = e.report_id and r.reviewed_at < now() - interval '6 months';
  get diagnostics v_count = row_count;
  v_total := v_total + v_count;
  delete from public.group_reports r where r.reviewed_at < now() - interval '12 months';
  get diagnostics v_count = row_count;
  v_total := v_total + v_count;
  delete from public.group_word_warnings w where w.created_at < now() - interval '6 months';
  get diagnostics v_count = row_count;
  return v_total + v_count;
end
$function$;

-- 5) الصلاحيات، ثم التأكد أن دوال الشات والدعم و 43 و 44 و 45 و 46 لم تتغير --------------------

DO $do$
DECLARE
  f regprocedure;
BEGIN
  FOR f IN SELECT p.oid::regprocedure FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = ANY (ARRAY['group_report', 'group_admin_suspend', 'group_admin_delete', 'group_purge_reports'])
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f);
  END LOOP;
  IF current_setting('matin.before_47') IS DISTINCT FROM (
    SELECT coalesce(md5(string_agg(pg_get_functiondef(p.oid), '|' ORDER BY p.oid::regprocedure::text)), 'none') FROM pg_proc p
     WHERE p.pronamespace = 'public'::regnamespace
       AND (p.proname LIKE 'chat\_%' OR p.proname LIKE 'support\_%' OR p.proname LIKE 'group\_%')
       AND p.proname <> ALL (ARRAY['group_report', 'group_admin_suspend', 'group_admin_delete', 'group_purge_reports'])) THEN
    RAISE EXCEPTION 'تغيّرت دالة من دوال الشات أو الدعم أو المجموعات السابقة: لم يتغير شيء';
  END IF;
END
$do$;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- التحقق (قراءة فقط): صف واحد، والمتوقع:
-- new_tables = 3، all_rls = true، policies = 0، in_realtime = 0، functions = 4، unsafe_functions = 0، functions_before = 40،
-- browser_can_use = false، browser_can_run = false، server_can_use = true
WITH t AS (
  SELECT c.oid, c.relname, c.relrowsecurity FROM pg_class c
   WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relname IN ('group_reports', 'group_report_messages', 'group_word_warnings')
), f AS (
  SELECT p.oid, p.prosecdef, p.proconfig FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace AND p.proname = ANY (ARRAY['group_report', 'group_admin_suspend', 'group_admin_delete', 'group_purge_reports'])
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
