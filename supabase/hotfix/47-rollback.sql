-- =============================================================================
-- 47-rollback.sql
--
-- يتراجع عن 47-groups-safety.sql: يحذف نهائياً كل بلاغات المجموعات وأدلتها وردودها، وتنبيهات الكلمات فيها، والدوال الـ4.
-- لا يُشغَّل قبل مراجعة البلاغات المفتوحة. تبقى المجموعات ورسائلها، والموقوفة تبقى موقوفة ولا مسار بعده لرفع الإيقاف:
-- ارفعه من لوحة الأدمن أولاً. لا يلمس دوال 43 إلى 46 ولا الشات ولا الدعم ولا player_reports. يُشغَّل قبل أي تراجع عن 43.
-- =============================================================================

BEGIN;
SET LOCAL lock_timeout = '3s';

DROP FUNCTION IF EXISTS public.group_report(integer, bigint, text, bigint, integer, text, text, jsonb);
DROP FUNCTION IF EXISTS public.group_admin_suspend(bigint, integer, boolean);
DROP FUNCTION IF EXISTS public.group_admin_delete(bigint);
DROP FUNCTION IF EXISTS public.group_purge_reports();
DROP TABLE IF EXISTS public.group_report_messages, public.group_reports, public.group_word_warnings;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- التحقق (قراءة فقط): المتوقع 0 و 40
SELECT
  (SELECT count(*) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relname IN ('group_reports', 'group_report_messages', 'group_word_warnings')) AS left_tables,
  (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'group\_%') AS functions_before;
