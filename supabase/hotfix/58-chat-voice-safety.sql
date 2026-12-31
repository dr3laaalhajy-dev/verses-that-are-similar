-- =============================================================================
-- 58-chat-voice-safety.sql
--
-- لا يُشغَّل قبل المراجعة. يُشغَّل بعد 57، على matin-test أولاً، ثم على الإنتاج بموافقة في المرحلة 8.
--
-- البلاغ عن الرسائل الصوتية والإيقاف التلقائي (المرحلة 6 في docs/voice-messages-design.md):
--   سبب جديد في player_reports و group_reports: ‏indecent_voice "صوت غير لائق". الأسباب الستة السابقة تبقى، ولا يتغير أي بلاغ محفوظ.
--   chat_auto_stops        جدول جديد: لكل لاعب توقفت صوره وصوته تلقائياً، متى أُبلغ المشرفون، ومتى رفعه مشرف ومن هو
--   chat_auto_stop         تُسأل بعد كل بلاغ "خطر على طفل": هل بدأ إيقاف جديد؟ تجيب بنعم مرة واحدة، ولو وصل بلاغان في اللحظة نفسها
--   chat_auto_stop_lift    يرفع مشرف الإيقاف دون إغلاق البلاغات. البلاغات السابقة لا توقفه من جديد، والجديدة توقفه
--
-- الإيقاف يُحسب من البلاغات نفسها:
--   أُغلقت على أنها غير صحيحة ولم يبق بلاغان مفتوحان من لاعبين مختلفين: يُرفع وحده
--   أُغلق بلاغ منها على أنه مخالفة صحيحة: يبقى حتى يرفعه مشرف أو يوقف اللاعب إيقافاً دائماً. العمود reports يحفظ بلاغات الإيقاف لهذا
-- إيقاف الإدارة في chat_image_stops لا يتغير. ونسخ الدليل لا تحتاج شيئاً هنا: 57 تنسخ النوع.
-- قبل هذا الملف: يعمل الإرسال والبلاغ بالأسباب السابقة والإيقاف التلقائي كما كان، ويُرفض السبب الجديد والرفع بضغطة، ولا يصل إشعار.
--
-- لا يغيّر أي دالة سابقة في public، ويتأكد من ذلك. ولا يحذف صفاً ولا يعدّله.
-- الجدول والدالتان للخادم فقط (service_role): RLS بلا سياسات، ولا إضافة إلى Realtime.
-- يمكن تشغيله مرتين بلا ضرر. التراجع: 58-rollback.sql
-- =============================================================================

BEGIN;
SET LOCAL lock_timeout = '3s';

DO $do$
BEGIN
  IF to_regclass('public.chat_image_stops') IS NULL THEN
    RAISE EXCEPTION 'شغّل 53 أولاً: لم يتغير شيء';
  END IF;
  IF to_regprocedure('public.chat_voice_begin(integer, integer, bigint, uuid, jsonb)') IS NULL THEN
    RAISE EXCEPTION 'شغّل 57 أولاً: لم يتغير شيء';
  END IF;
  IF (SELECT count(*) FROM pg_constraint c
       WHERE (c.conrelid = to_regclass('public.player_reports') AND c.conname = 'player_reports_reason_check')
          OR (c.conrelid = to_regclass('public.group_reports') AND c.conname = 'group_reports_reason_check')) <> 2 THEN
    RAISE EXCEPTION 'قيد أسباب البلاغ ليس كما في 53: لم يتغير شيء';
  END IF;
  IF to_regclass('public.chat_auto_stops') IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM information_schema.columns
                      WHERE table_schema = 'public' AND table_name = 'chat_auto_stops' AND column_name = 'lifted_at') THEN
    RAISE EXCEPTION 'يوجد جدول باسم chat_auto_stops لشيء آخر: لم يتغير شيء';
  END IF;
  PERFORM set_config('matin.before_58', (
    SELECT coalesce(md5(string_agg(pg_get_functiondef(p.oid), '|' ORDER BY p.oid::regprocedure::text)), 'none') FROM pg_proc p
     WHERE p.pronamespace = 'public'::regnamespace AND p.prokind IN ('f', 'p') AND p.proname <> ALL (ARRAY['chat_auto_stop', 'chat_auto_stop_lift'])), true);
END
$do$;

-- 1) السبب ------------------------------------------------------------------------

ALTER TABLE public.player_reports DROP CONSTRAINT player_reports_reason_check;
ALTER TABLE public.player_reports ADD CONSTRAINT player_reports_reason_check
  CHECK (reason IN ('offensive_name', 'offensive_behavior', 'cheating', 'other', 'indecent_image', 'child_danger', 'indecent_voice'));

ALTER TABLE public.group_reports DROP CONSTRAINT group_reports_reason_check;
ALTER TABLE public.group_reports ADD CONSTRAINT group_reports_reason_check
  CHECK (reason IN ('offensive_name', 'offensive_behavior', 'cheating', 'other', 'indecent_image', 'child_danger', 'indecent_voice'));

-- 2) الإيقاف التلقائي ----------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.chat_auto_stops (
  player_id  integer     NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
  stopped_at timestamptz,
  -- بلاغات الإيقاف الذي أُخبر به المشرفون ولم يُرفع: ما دامت كافية وحدها، أو تأكد واحد منها، فهو الإيقاف نفسه ولا إشعار ثانياً
  reports    uuid[]      NOT NULL DEFAULT '{}',
  lifted_at  timestamptz,
  lifted_by  integer     REFERENCES public.admins(id) ON DELETE SET NULL,
  CONSTRAINT chat_auto_stops_pkey PRIMARY KEY (player_id)
);
ALTER TABLE public.chat_auto_stops ENABLE ROW LEVEL SECURITY;  -- بلا سياسات عن قصد
REVOKE ALL ON public.chat_auto_stops FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.chat_auto_stops TO service_role;

-- تكتب بلاغات الإيقاف القائم، وتنساها إن انتهى. true: بدأ الآن إيقاف لم يُخبَر به أحد. p_needed: كم لاعباً مختلفاً يلزم، والعدد نفسه في الكود (CHILD_REPORTS_TO_STOP)
CREATE OR REPLACE FUNCTION public.chat_auto_stop(p_player integer, p_needed integer)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY INVOKER
 SET search_path = public, pg_temp
AS $function$
declare
  s       public.chat_auto_stops;
  v_ids   uuid[];
  v_count integer;
  v_told  integer;
  v_kept  boolean;
begin
  if p_player is null or p_needed is null or p_needed < 1 or not exists (select 1 from public.players p where p.id = p_player) then return false; end if;
  -- بلاغان في اللحظة نفسها: واحد بعد الآخر
  perform pg_advisory_xact_lock(58, p_player);
  select * into s from public.chat_auto_stops x where x.player_id = p_player;
  select coalesce(array_agg(r.id), '{}'), count(distinct r.reporter_id), count(distinct r.reporter_id) filter (where r.id = any (s.reports))
    into v_ids, v_count, v_told
    from (
      select a.id, a.reporter_id, a.created_at from public.player_reports a where a.reported_id = p_player and a.reason = 'child_danger' and a.status = 'new'
      union all
      select b.id, b.reporter_id, b.created_at from public.group_reports b where b.reported_id = p_player and b.reason = 'child_danger' and b.status = 'new'
    ) r
   where r.reporter_id is not null and (s.lifted_at is null or r.created_at > s.lifted_at);
  v_kept := exists (select 1 from public.player_reports a where a.id = any (s.reports) and a.status = 'reviewed')
         or exists (select 1 from public.group_reports  b where b.id = any (s.reports) and b.status = 'reviewed');
  if v_kept or (v_count >= p_needed and v_told >= p_needed) then
    -- الإيقاف نفسه: بلاغ جديد ينضم إليه، فإن تأكد وحده بقي الإيقاف
    update public.chat_auto_stops x set reports = array(select distinct u.id from unnest(x.reports || v_ids) as u(id))
     where x.player_id = p_player and not x.reports @> v_ids;
    return false;
  end if;
  if v_count < p_needed then
    -- انتهى: تأكيد بلاغ منه بعد ذلك لا يعيده
    update public.chat_auto_stops x set reports = '{}' where x.player_id = p_player and x.reports <> '{}';
    return false;
  end if;
  insert into public.chat_auto_stops as t (player_id, stopped_at, reports) values (p_player, clock_timestamp(), v_ids)
  on conflict (player_id) do update set stopped_at = excluded.stopped_at, reports = excluded.reports;
  return true;
end
$function$;

-- true: كان موقوفاً تلقائياً ورُفع. false: لا إيقاف تلقائي الآن. البلاغات تبقى كما هي
CREATE OR REPLACE FUNCTION public.chat_auto_stop_lift(p_player integer, p_admin integer, p_needed integer)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY INVOKER
 SET search_path = public, pg_temp
AS $function$
declare
  v_since timestamptz;
  v_ids   uuid[];
  v_count integer;
begin
  if p_player is null or p_admin is null or p_needed is null or p_needed < 1 then return false; end if;
  perform pg_advisory_xact_lock(58, p_player);
  select x.lifted_at, x.reports into v_since, v_ids from public.chat_auto_stops x where x.player_id = p_player;
  select count(distinct r.reporter_id) into v_count
    from (
      select a.reporter_id, a.created_at from public.player_reports a where a.reported_id = p_player and a.reason = 'child_danger' and a.status = 'new'
      union all
      select b.reporter_id, b.created_at from public.group_reports b where b.reported_id = p_player and b.reason = 'child_danger' and b.status = 'new'
    ) r
   where r.reporter_id is not null and (v_since is null or r.created_at > v_since);
  if v_count < p_needed
     and not exists (select 1 from public.player_reports a where a.id = any (v_ids) and a.status = 'reviewed')
     and not exists (select 1 from public.group_reports  b where b.id = any (v_ids) and b.status = 'reviewed') then return false; end if;
  insert into public.chat_auto_stops as t (player_id, lifted_at, lifted_by) values (p_player, clock_timestamp(), p_admin)
  on conflict (player_id) do update set lifted_at = excluded.lifted_at, lifted_by = excluded.lifted_by, reports = '{}';
  return true;
end
$function$;

REVOKE ALL ON FUNCTION public.chat_auto_stop(integer, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.chat_auto_stop_lift(integer, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.chat_auto_stop(integer, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.chat_auto_stop_lift(integer, integer, integer) TO service_role;

DO $do$
BEGIN
  IF current_setting('matin.before_58') IS DISTINCT FROM (
    SELECT coalesce(md5(string_agg(pg_get_functiondef(p.oid), '|' ORDER BY p.oid::regprocedure::text)), 'none') FROM pg_proc p
     WHERE p.pronamespace = 'public'::regnamespace AND p.prokind IN ('f', 'p') AND p.proname <> ALL (ARRAY['chat_auto_stop', 'chat_auto_stop_lift'])) THEN
    RAISE EXCEPTION 'تغيّرت دالة سابقة: لم يتغير شيء';
  END IF;
END
$do$;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- التحقق (قراءة فقط): صف واحد، والمتوقع في أول تشغيل:
-- new_reasons = 2، stops_table = 1، rls = true، policies = 0، in_realtime = 0، auto_stops = 0، functions = 2، unsafe_functions = 0،
-- browser_can_use = false، browser_can_run = false، server_can_use = true، server_can_run = true، voice_visible = كما كان قبل التشغيل
WITH f AS (
  SELECT p.oid, p.prosecdef, p.proconfig FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('chat_auto_stop', 'chat_auto_stop_lift')
)
SELECT
  (SELECT count(*) FROM pg_constraint c WHERE c.conname IN ('player_reports_reason_check', 'group_reports_reason_check') AND c.convalidated
      AND c.connamespace = 'public'::regnamespace AND pg_get_constraintdef(c.oid) LIKE '%indecent_image%child_danger%indecent_voice%') AS new_reasons,
  (SELECT count(*) FROM pg_class c WHERE c.oid = 'public.chat_auto_stops'::regclass AND c.relkind = 'r') AS stops_table,
  (SELECT c.relrowsecurity FROM pg_class c WHERE c.oid = 'public.chat_auto_stops'::regclass) AS rls,
  (SELECT count(*) FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = 'chat_auto_stops') AS policies,
  (SELECT count(*) FROM pg_publication_tables p WHERE p.pubname = 'supabase_realtime' AND p.schemaname = 'public' AND p.tablename = 'chat_auto_stops') AS in_realtime,
  (SELECT count(*) FROM public.chat_auto_stops) AS auto_stops,
  (SELECT count(*) FROM f) AS functions,
  (SELECT count(*) FROM f WHERE prosecdef OR NOT coalesce('search_path=public, pg_temp' = ANY (proconfig), false)) AS unsafe_functions,
  (SELECT bool_or(has_table_privilege(r, 'public.chat_auto_stops', 'SELECT, INSERT, UPDATE, DELETE')) FROM unnest(ARRAY['anon', 'authenticated']) r) AS browser_can_use,
  (SELECT bool_or(has_function_privilege(r, f.oid, 'EXECUTE')) FROM f, unnest(ARRAY['anon', 'authenticated']) r) AS browser_can_run,
  has_table_privilege('service_role', 'public.chat_auto_stops', 'INSERT') AND has_table_privilege('service_role', 'public.chat_auto_stops', 'UPDATE') AS server_can_use,
  (SELECT bool_and(has_function_privilege('service_role', oid, 'EXECUTE')) FROM f) AS server_can_run,
  (SELECT version_control ->> 'chatVoiceVisible' FROM public.system_settings WHERE id = 17) AS voice_visible;
