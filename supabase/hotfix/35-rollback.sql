-- =============================================================================
-- 35-rollback.sql
--
-- يتراجع عن 35-chat-functions.sql: يحذف الدالتين فقط. الرسائل المحفوظة تبقى،
-- ويرد الخادم على القائمة والإرسال بـ "تعذر تنفيذ الطلب" حتى تعود الدالتان.
-- =============================================================================

BEGIN;
SET LOCAL lock_timeout = '3s';
DROP FUNCTION IF EXISTS public.chat_send(integer, integer, uuid, text);
DROP FUNCTION IF EXISTS public.chat_list(integer, timestamptz, integer);
COMMIT;

NOTIFY pgrst, 'reload schema';

-- التحقق (قراءة فقط): المتوقع 0
SELECT count(*) AS functions_left
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public' AND p.proname IN ('chat_send', 'chat_list');
