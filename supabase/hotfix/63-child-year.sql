-- =============================================================================
-- 63-child-year.sql
--
-- لا يُشغَّل قبل المراجعة. يُشغَّل بعد 62، على matin-test أولاً، ثم على الإنتاج بموافقة في المرحلة 8.
--
-- دليل بلاغ "خطر على طفل" الذي أُغلق بـ"مخالفة صحيحة" يبقى سنة من تاريخ البلاغ، ولو لم يُحذف الحساب.
-- بلاغات المحادثات يحسبها الخادم. هذا الملف لبلاغات المجموعات، لأن مدتها مكتوبة في دالة:
--   group_purge_reports    الدالة نفسها من 47. تتغير فيها مدة الرسالة المُبلَّغ عنها في هذا النوع وحده.
--                          الرسائل المنسوخة حولها، وكل بلاغ آخر، والبلاغ نفسه، وسجل فلتر الكلمات: كما كانت
--
-- لا يحذف صفاً عند تشغيله، ولا يغيّر دالة أخرى، ويتأكد من ذلك. يمكن تشغيله مرتين بلا ضرر. التراجع: 63-rollback.sql
-- =============================================================================

BEGIN;
SET LOCAL lock_timeout = '3s';

DO $do$
BEGIN
  IF to_regclass('public.chat_child_evidence') IS NULL THEN
    RAISE EXCEPTION 'شغّل 62 أولاً: لم يتغير شيء';
  END IF;
  -- أول تشغيل: الدالة هي دالة 47 نفسها، فلا يضيع تعديل لا نعرفه
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc p WHERE p.oid = to_regprocedure('public.group_purge_reports()')
       AND (p.prosrc LIKE '%child_danger%' OR md5(regexp_replace(p.prosrc, '\s', '', 'g')) = '74f4b337d8556e2a9088e6268c69138f')
  ) THEN
    RAISE EXCEPTION 'دالة حذف بلاغات المجموعات ليست كما تركها 47: لم يتغير شيء';
  END IF;
  PERFORM set_config('matin.before_63', (
    SELECT coalesce(md5(string_agg(pg_get_functiondef(p.oid), '|' ORDER BY p.oid::regprocedure::text)), 'none') FROM pg_proc p
     WHERE p.pronamespace = 'public'::regnamespace AND p.prokind IN ('f', 'p') AND p.proname <> 'group_purge_reports'), true);
END
$do$;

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
   where r.id = e.report_id
     and case when e.is_reported and r.reason = 'child_danger' and r.status = 'reviewed'
           then r.created_at < now() - interval '1 year'
           else r.reviewed_at < now() - interval '6 months' end;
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

REVOKE ALL ON FUNCTION public.group_purge_reports() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.group_purge_reports() TO service_role;

DO $do$
BEGIN
  IF current_setting('matin.before_63') IS DISTINCT FROM (
    SELECT coalesce(md5(string_agg(pg_get_functiondef(p.oid), '|' ORDER BY p.oid::regprocedure::text)), 'none') FROM pg_proc p
     WHERE p.pronamespace = 'public'::regnamespace AND p.prokind IN ('f', 'p') AND p.proname <> 'group_purge_reports') THEN
    RAISE EXCEPTION 'تغيّرت دالة أخرى: لم يتغير شيء';
  END IF;
END
$do$;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- التحقق (قراءة فقط): صف واحد، والمتوقع:
-- child_year = true، functions = 1، unsafe_functions = 0، browser_can_run = false، server_can_run = true
WITH f AS (
  SELECT p.oid, p.prosecdef, p.proconfig, p.prosrc FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'group_purge_reports'
)
SELECT
  (SELECT bool_and(prosrc LIKE '%child_danger%' AND prosrc LIKE '%1 year%') FROM f) AS child_year,
  (SELECT count(*) FROM f) AS functions,
  (SELECT count(*) FROM f WHERE prosecdef OR NOT coalesce('search_path=public, pg_temp' = ANY (proconfig), false)) AS unsafe_functions,
  (SELECT bool_or(has_function_privilege(r, f.oid, 'EXECUTE')) FROM f, unnest(ARRAY['anon', 'authenticated']) r) AS browser_can_run,
  (SELECT bool_and(has_function_privilege('service_role', oid, 'EXECUTE')) FROM f) AS server_can_run;
