-- =============================================================================
-- 44-rollback.sql
--
-- يتراجع عن 44-groups-roles.sql: يطفئ مفتاح الرابط (الصف 15)، ويحذف نهائياً كل روابط الدعوة وطلبات الانضمام، والدوال الـ11.
-- تبقى المجموعات وأعضاؤها ورسائلها، ومعها ما ضُبط قبل التراجع: المشرفون، وإعدادات كل مجموعة، وكتم الأعضاء، والأسماء الجديدة.
-- لا يلمس دوال 43 ولا الشات ولا الدعم. ولإيقاف الرابط فقط، يكفي المفتاح في الصف 15 بلا أي تراجع.
-- =============================================================================

BEGIN;
SET LOCAL lock_timeout = '3s';

UPDATE public.system_settings SET version_control = '{"groupInviteLinks":false}'::jsonb, updated_at = now()
 WHERE id = 15 AND version_control ? 'groupInviteLinks';

DROP FUNCTION IF EXISTS public.group_request_answer(bigint, integer, boolean, jsonb);
DROP FUNCTION IF EXISTS public.group_link_use(integer, text, boolean, jsonb);
DROP FUNCTION IF EXISTS public.group_link_stop(bigint, integer);
DROP FUNCTION IF EXISTS public.group_link_set(bigint, integer, text, text, integer, jsonb);
DROP FUNCTION IF EXISTS public.group_unban(bigint, integer, integer);
DROP FUNCTION IF EXISTS public.group_member_mute(bigint, integer, integer, integer, jsonb);
DROP FUNCTION IF EXISTS public.group_set_role(bigint, integer, integer, text, jsonb);
DROP FUNCTION IF EXISTS public.group_settings_set(bigint, integer, jsonb, jsonb);
DROP FUNCTION IF EXISTS public.group_update(bigint, integer, text, text, integer, integer, jsonb);
DROP FUNCTION IF EXISTS public.group_link_refuses(bigint, integer);
DROP FUNCTION IF EXISTS public.group_change_check(bigint, integer, text);
DROP TABLE IF EXISTS public.group_join_requests, public.group_links;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- التحقق (قراءة فقط): المتوقع 0 و 22 و false
SELECT
  (SELECT count(*) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relname IN ('group_links', 'group_join_requests')) AS left_tables,
  (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'group\_%') AS functions_43,
  (SELECT version_control ->> 'groupInviteLinks' FROM public.system_settings WHERE id = 15) AS invite_links;
