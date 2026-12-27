-- =============================================================================
-- 55-rollback.sql
--
-- يتراجع عن 55-chat-age.sql: يحذف جدول تأكيد العمر ودالتيه.
--
-- انتبه: تضيع كل التأكيدات، ويضيع أيضاً سحب التأكيد من الحسابات التي تبيّن أنها أصغر من 13. وما دام الكود الجديد منشوراً
-- يعود الشات مفتوحاً للجميع بلا سؤال. إن أردت إيقاف الشات فأخفه بمفتاحه في الصف 12 بدل هذا الملف.
-- احفظ قائمة المسحوبين قبل التراجع: SELECT player_id, withdrawn_at FROM public.chat_age_confirmations WHERE withdrawn_at IS NOT NULL;
--
-- لا يلمس الرسائل ولا الصور ولا أي جدول آخر. يُشغَّل بعد إعادة الكود السابق. يمكن تشغيله مرتين بلا ضرر.
-- =============================================================================

BEGIN;
SET LOCAL lock_timeout = '3s';

DROP FUNCTION IF EXISTS public.chat_age_withdraw(integer, integer, boolean);
DROP FUNCTION IF EXISTS public.chat_age_confirm(integer);
DROP TABLE IF EXISTS public.chat_age_confirmations;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- التحقق (قراءة فقط): المتوقع 0 و 0
SELECT
  (SELECT count(*) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relname = 'chat_age_confirmations') AS left_tables,
  (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('chat_age_confirm', 'chat_age_withdraw')) AS left_functions;
