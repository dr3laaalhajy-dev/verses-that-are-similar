-- =============================================================================
-- 62-rollback.sql
--
-- يتراجع عن 62-child-evidence.sql: يحذف المشغّلات الثلاثة والدوال والجدول. يعود الدليل فيُحذف مع الحساب.
--
-- يرفض العمل إن كان فيه دليل محفوظ لحساب حُذف: بلا الجدول لا يستطيع أحد فتحه. لإيقاف الميزة وقتها تكفي إعادة الكود السابق.
-- لا يلمس البلاغات ولا الصور ولا الصوت. يضيع فقط اسم المستخدم وقت البلاغ للحسابات الموجودة.
-- يُشغَّل بعد إعادة الكود السابق، وقبل 58-rollback.sql. يمكن تشغيله مرتين بلا ضرر.
-- =============================================================================

BEGIN;
SET LOCAL lock_timeout = '3s';

DO $do$
DECLARE
  v_kept integer := 0;
BEGIN
  IF to_regclass('public.chat_child_evidence') IS NOT NULL THEN
    LOCK TABLE public.chat_child_evidence IN ACCESS EXCLUSIVE MODE;
    EXECUTE 'SELECT count(*) FROM public.chat_child_evidence WHERE account_deleted AND reported_at > now() - interval ''1 year''' INTO v_kept;
  END IF;
  IF v_kept > 0 THEN
    RAISE EXCEPTION 'يوجد % دليل محفوظ لحسابات حُذفت: لم يتغير شيء', v_kept;
  END IF;
END
$do$;

DROP TRIGGER IF EXISTS chat_child_keep ON public.players;
DROP TRIGGER IF EXISTS chat_child_note ON public.player_reports;
DROP TRIGGER IF EXISTS chat_child_note ON public.group_reports;
DROP FUNCTION IF EXISTS public.chat_child_keep();
DROP FUNCTION IF EXISTS public.chat_child_note();
DROP FUNCTION IF EXISTS public.chat_child_decide(uuid, text, integer);
DROP TABLE IF EXISTS public.chat_child_evidence;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- التحقق (قراءة فقط): المتوقع 0 و 0 و 0
SELECT
  (SELECT count(*) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relname = 'chat_child_evidence') AS left_tables,
  (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('chat_child_note', 'chat_child_keep', 'chat_child_decide')) AS left_functions,
  (SELECT count(*) FROM pg_trigger t WHERE t.tgname IN ('chat_child_note', 'chat_child_keep')) AS left_triggers;
