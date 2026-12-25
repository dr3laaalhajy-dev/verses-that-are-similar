-- =============================================================================
-- 49-rollback.sql
--
-- يتراجع عن 49-groups-polls-cards.sql: يحذف نهائياً الاستطلاعات وكل أصواتها، وبطاقات التحدي وسجل دعواتها، والدوال الـ8.
-- تبقى المجموعات ورسائلها، ومنها رسالة كل استطلاع بنصها المشفّر، بلا تصويت ولا نتائج. لو شُغّل 49 ثانية لا تعود أصواتها.
-- لا يلمس rooms ولا أي غرفة قائمة، ولا دوال 43 إلى 47 ولا الشات ولا الدعم ولا 50.
-- يُشغَّل قبل أي تراجع عن 43 أو 44 أو 46، لأن دوال 49 تستدعي دوالها. يمكن تشغيله مرتين بلا ضرر.
-- =============================================================================

BEGIN;
SET LOCAL lock_timeout = '3s';

DROP FUNCTION IF EXISTS public.group_purge_polls_cards();
DROP FUNCTION IF EXISTS public.room_card_press(uuid, integer);
DROP FUNCTION IF EXISTS public.room_card_check(uuid, integer);
DROP FUNCTION IF EXISTS public.room_card_create(integer, uuid, integer, bigint, uuid, jsonb);
DROP FUNCTION IF EXISTS public.group_poll_results(bigint, integer, bigint[]);
DROP FUNCTION IF EXISTS public.group_poll_close(bigint, integer, bigint);
DROP FUNCTION IF EXISTS public.group_vote(bigint, integer, bigint, integer[]);
DROP FUNCTION IF EXISTS public.group_poll_create(bigint, integer, uuid, text, integer, boolean, text, jsonb);
DROP TABLE IF EXISTS public.group_poll_votes, public.group_polls, public.room_card_invites, public.room_cards;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- التحقق (قراءة فقط): المتوقع 0 و 0 و 44
SELECT
  (SELECT count(*) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relname IN ('group_polls', 'group_poll_votes', 'room_cards', 'room_card_invites')) AS left_tables,
  (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = ANY (ARRAY['group_poll_create', 'group_vote', 'group_poll_close', 'group_poll_results',
    'room_card_create', 'room_card_check', 'room_card_press', 'group_purge_polls_cards'])) AS left_functions,
  (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'group\_%') AS functions_before;
