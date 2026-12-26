-- =============================================================================
-- 51-rollback.sql
--
-- يتراجع عن 51-groups-poll-quiz.sql: يحذف الدوال الثلاث والعمودين. تبقى الاستطلاعات وأصواتها ومواعيدها، ودوال 49 كما هي.
-- يُحذف نهائياً رقم الجواب الصحيح لكل سؤال، فيصير السؤال استطلاعاً بخيار واحد، وأقصى عدد في كل استطلاع متعدد، فيصير بلا حد.
-- لو شُغّل 51 ثانية لا يعود المحذوف. يُشغَّل بعد إعادة الكود السابق، وقبل أي تراجع عن 49. يمكن تشغيله مرتين بلا ضرر.
-- =============================================================================

BEGIN;
SET LOCAL lock_timeout = '3s';

DROP FUNCTION IF EXISTS public.group_poll_stands(bigint, integer, bigint[]);
DROP FUNCTION IF EXISTS public.group_poll_answer(bigint, integer, bigint, integer[]);
DROP FUNCTION IF EXISTS public.group_poll_make(bigint, integer, uuid, text, integer, integer, integer, integer, jsonb);
ALTER TABLE IF EXISTS public.group_polls DROP CONSTRAINT IF EXISTS group_polls_answer_check;
ALTER TABLE IF EXISTS public.group_polls DROP CONSTRAINT IF EXISTS group_polls_max_check;
ALTER TABLE IF EXISTS public.group_polls DROP COLUMN IF EXISTS answer;
ALTER TABLE IF EXISTS public.group_polls DROP COLUMN IF EXISTS max_choices;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- التحقق (قراءة فقط): المتوقع 0 و 0 و 4
SELECT
  (SELECT count(*) FROM information_schema.columns c WHERE c.table_schema = 'public' AND c.table_name = 'group_polls' AND c.column_name IN ('max_choices', 'answer')) AS left_columns,
  (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = ANY (ARRAY['group_poll_make', 'group_poll_answer', 'group_poll_stands'])) AS left_functions,
  (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = ANY (ARRAY['group_poll_create', 'group_vote', 'group_poll_close', 'group_poll_results'])) AS functions_49;
