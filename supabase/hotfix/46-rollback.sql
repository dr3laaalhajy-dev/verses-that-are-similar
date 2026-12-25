-- =============================================================================
-- 46-rollback.sql
--
-- يتراجع عن 46-groups-messages.sql: يحذف نهائياً كل التفاعلات وسجل "حذف لي" (فتعود الرسائل المخفية إلى من أخفاها)، والدوال الـ7.
-- تبقى المجموعات ورسائلها. ما حُذف للجميع يبقى محذوفاً، ونسخة الدليل تُمحى في وقتها، وعلامات الرد والتثبيت تبقى محفوظة بلا عرض.
-- لا يلمس دوال 43 و 44 و 45 ولا الشات ولا الدعم. يُشغَّل قبل أي تراجع عن 44 أو 43.
-- =============================================================================

BEGIN;
SET LOCAL lock_timeout = '3s';

DROP FUNCTION IF EXISTS public.group_pin_message(bigint, integer, bigint, boolean, jsonb);
DROP FUNCTION IF EXISTS public.group_delete_message(bigint, integer, bigint);
DROP FUNCTION IF EXISTS public.group_hide_message(bigint, integer, bigint);
DROP FUNCTION IF EXISTS public.group_react(bigint, integer, bigint, integer);
DROP FUNCTION IF EXISTS public.group_send_reply(bigint, integer, uuid, text, bigint, jsonb);
DROP FUNCTION IF EXISTS public.group_page(bigint, integer, timestamptz, bigint, bigint, integer, boolean);
DROP FUNCTION IF EXISTS public.group_sees(bigint, integer, bigint);
DROP INDEX IF EXISTS public.idx_group_messages_pinned, public.idx_group_messages_deleted;
DROP TABLE IF EXISTS public.group_reactions, public.group_hidden_messages;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- التحقق (قراءة فقط): المتوقع 0 و 33
SELECT
  (SELECT count(*) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relname IN ('group_reactions', 'group_hidden_messages')) AS left_tables,
  (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'group\_%') AS functions_before;
