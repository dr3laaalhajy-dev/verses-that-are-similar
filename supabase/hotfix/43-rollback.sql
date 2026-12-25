-- =============================================================================
-- 43-rollback.sql
--
-- يتراجع عن 43-groups-core.sql: يحذف نهائياً كل المجموعات وأعضائها ورسائلها ودعواتها وسجلها وإعداد "من يستطيع إضافتي"،
-- ودوالها الـ22، والصفين 14 و 15. لا يلمس محادثات الأصدقاء ولا الدعم ولا أي جدول آخر. بعده يعمل باقي التطبيق كما كان.
-- إن شُغّل 44 أو ما بعده فتراجع عنه أولاً. ولإخفاء المجموعات فقط، يكفي المفتاح في الصف 14 بلا أي تراجع.
-- =============================================================================

BEGIN;
SET LOCAL lock_timeout = '3s';

DROP FUNCTION IF EXISTS public.group_remove_player(integer);
DROP FUNCTION IF EXISTS public.group_repair_leaders(bigint);
DROP FUNCTION IF EXISTS public.group_purge_deleted(integer);
DROP FUNCTION IF EXISTS public.group_purge_old(integer);
DROP FUNCTION IF EXISTS public.group_claim_notifications(bigint, integer, integer);
DROP FUNCTION IF EXISTS public.group_list(integer, timestamptz);
DROP FUNCTION IF EXISTS public.group_send(bigint, integer, uuid, text, jsonb);
DROP FUNCTION IF EXISTS public.group_delete(bigint, integer);
DROP FUNCTION IF EXISTS public.group_transfer(bigint, integer, integer, jsonb);
DROP FUNCTION IF EXISTS public.group_end_membership(bigint, integer, integer, text);
DROP FUNCTION IF EXISTS public.group_invite_answer(bigint, integer, boolean, jsonb);
DROP FUNCTION IF EXISTS public.group_invite(bigint, integer, integer, jsonb);
DROP FUNCTION IF EXISTS public.group_create(integer, uuid, text, text, integer, integer, jsonb);
DROP FUNCTION IF EXISTS public.group_add_member(bigint, integer, integer, text, jsonb);
DROP FUNCTION IF EXISTS public.group_check_add(bigint, integer, integer);
DROP FUNCTION IF EXISTS public.group_promote_next(bigint, integer);
DROP FUNCTION IF EXISTS public.group_close(bigint, integer);
DROP FUNCTION IF EXISTS public.group_note(bigint, text, integer, integer);
DROP FUNCTION IF EXISTS public.group_count(integer, boolean);
DROP FUNCTION IF EXISTS public.group_account_ok(integer);
DROP FUNCTION IF EXISTS public.group_blocked(integer, integer);
DROP FUNCTION IF EXISTS public.group_limit(jsonb, text);
DROP TABLE IF EXISTS public.group_deleted_texts, public.group_messages, public.group_invites, public.group_members,
  public.group_player_settings, public.group_events, public.groups;
DELETE FROM public.system_settings
 WHERE (id = 14 AND version_control ? 'groupsVisible') OR (id = 15 AND version_control ? 'groupInviteLinks');

COMMIT;

NOTIFY pgrst, 'reload schema';

-- التحقق (قراءة فقط): المتوقع 0 و 0 و 0
SELECT
  (SELECT count(*) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r'
      AND c.relname IN ('groups', 'group_members', 'group_messages', 'group_deleted_texts', 'group_invites', 'group_player_settings', 'group_events')) AS left_tables,
  (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'group\_%') AS left_functions,
  (SELECT count(*) FROM public.system_settings WHERE id IN (14, 15)) AS left_settings;
