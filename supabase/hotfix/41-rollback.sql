-- =============================================================================
-- 41-rollback.sql
--
-- يتراجع عن 41-chat-deleted-evidence.sql: يحذف الجدول وما فيه من نصوص مخفية نهائياً.
-- الرسائل المحذوفة عند الطرفين تبقى محذوفة، والنسخ التي في البلاغات تبقى.
-- بعده يُرفض "حذف عند الطرفين" برسالة "حاول مرة أخرى"، ويعمل باقي الشات.
-- =============================================================================

BEGIN;
SET LOCAL lock_timeout = '3s';

DROP TABLE IF EXISTS public.chat_deleted_texts;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- التحقق (قراءة فقط): المتوقع true
SELECT to_regclass('public.chat_deleted_texts') IS NULL AS removed;
