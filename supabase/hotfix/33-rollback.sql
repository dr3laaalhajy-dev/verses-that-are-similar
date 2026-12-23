-- =============================================================================
-- 33-rollback.sql
--
-- يتراجع عن 33-token-warnings.sql: يحذف جدول العدّاد وما فيه (أرقام مراقبة فقط، لا بيانات لاعبين).
-- لا يتعطل الخادم بعده: وضع warn يستمر بلا تسجيل، والبطاقة تعرض "غير متاح".
-- =============================================================================

BEGIN;
SET LOCAL lock_timeout = '3s';
DROP TABLE IF EXISTS public.player_token_warnings;
COMMIT;

NOTIFY pgrst, 'reload schema';

-- التحقق (قراءة فقط): المتوقع true
SELECT to_regclass('public.player_token_warnings') IS NULL AS removed;
