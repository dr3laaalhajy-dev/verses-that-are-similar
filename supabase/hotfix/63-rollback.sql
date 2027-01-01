-- =============================================================================
-- 63-rollback.sql
--
-- يتراجع عن 63-child-year.sql: يعيد group_purge_reports كما هي في 47 حرفياً.
--
-- انتبه: بعده يُحذف في التنظيف اليومي كل دليل "خطر على طفل" في المجموعات مرّ على مراجعته أكثر من 6 أشهر.
-- لا يحذف شيئاً عند تشغيله. يُشغَّل قبل 62-rollback.sql. يمكن تشغيله مرتين بلا ضرر.
-- =============================================================================

BEGIN;
SET LOCAL lock_timeout = '3s';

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

REVOKE ALL ON FUNCTION public.group_purge_reports() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.group_purge_reports() TO service_role;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- التحقق (قراءة فقط): المتوقع false
SELECT p.prosrc LIKE '%child_danger%' AS child_year FROM pg_proc p WHERE p.oid = 'public.group_purge_reports()'::regprocedure;
