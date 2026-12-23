-- =============================================================================
-- 34-rollback.sql
--
-- يتراجع عن 34-chat-tables.sql. تحذير: يحذف كل المحادثات والرسائل نهائياً ولا يمكن استرجاعها.
-- لإيقاف الميزة فقط، مع بقاء الرسائل، يكفي إخفاؤها (السطر في الملف 36).
-- يُشغَّل بعد 36-rollback.sql ثم 35-rollback.sql.
-- =============================================================================

BEGIN;
SET LOCAL lock_timeout = '3s';
DROP TABLE IF EXISTS public.chat_messages;
DROP TABLE IF EXISTS public.chat_members;
DROP TABLE IF EXISTS public.chat_conversations;
DROP TABLE IF EXISTS public.chat_settings;
COMMIT;

NOTIFY pgrst, 'reload schema';

-- التحقق (قراءة فقط): المتوقع 0
SELECT count(*) AS tables_left FROM pg_tables
WHERE schemaname = 'public'
  AND tablename IN ('chat_conversations', 'chat_members', 'chat_messages', 'chat_settings');
