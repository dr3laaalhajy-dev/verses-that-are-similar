-- =============================================================================
-- 42-rollback.sql
--
-- يتراجع عن 42-support-chat.sql: يحذف نهائياً كل محادثات الدعم ورسائلها وتقييماتها وأسماء العرض وقائمة المنع،
-- ودواله الست، والصف 13. لا يلمس محادثات الأصدقاء ولا أي جدول آخر. بعده تختفي خدمة الدعم ويعمل باقي التطبيق.
-- =============================================================================

BEGIN;
SET LOCAL lock_timeout = '3s';

DROP FUNCTION IF EXISTS public.support_open(integer, uuid, text);
DROP FUNCTION IF EXISTS public.support_accept(bigint, integer, text, uuid, text);
DROP FUNCTION IF EXISTS public.support_send(bigint, text, integer, uuid, text);
DROP FUNCTION IF EXISTS public.support_switch(bigint, integer);
DROP FUNCTION IF EXISTS public.support_requeue(integer[]);
DROP FUNCTION IF EXISTS public.support_stats();
DROP TABLE IF EXISTS public.support_messages, public.support_ratings, public.support_tickets, public.support_admins, public.support_blocks;
DELETE FROM public.system_settings WHERE id = 13 AND version_control ? 'supportVisible';

COMMIT;

NOTIFY pgrst, 'reload schema';

-- التحقق (قراءة فقط): المتوقع 0 و 0 و 0
SELECT
  (SELECT count(*) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relname LIKE 'support\_%') AS left_tables,
  (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'support\_%') AS left_functions,
  (SELECT count(*) FROM public.system_settings WHERE id = 13) AS left_settings;
