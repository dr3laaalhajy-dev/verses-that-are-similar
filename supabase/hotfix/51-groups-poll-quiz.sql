-- =============================================================================
-- 51-groups-poll-quiz.sql
--
-- لا يُشغَّل قبل المراجعة. يُشغَّل بعد 49، على matin-test أولاً، ثم على الإنتاج بموافقة. لا يحتاج 50.
-- يُشغَّل قبل نشر الكود الذي يستعمله: من دونه تتوقف الاستطلاعات وحدها، وتبقى المجموعات تعمل.
--
-- (أ) مدة الاستطلاع بالثواني (من 5 ثوانٍ إلى أسبوع، أو بلا موعد)، وأقصى عدد يختاره اللاعب.
-- (ب) سؤال وجواب: استطلاع له جواب صحيح واحد.
--
-- عمودان جديدان في group_polls، فارغان في كل استطلاع سابق، فيبقى كما كان:
--   max_choices   أقصى عدد يختاره اللاعب. فارغ: واحد، أو كل الخيارات إن كان متعدداً
--   answer        رقم الجواب الصحيح. فارغ: استطلاع رأي
-- الجواب رقم فقط، ونص الخيارات يبقى في الرسالة المشفّرة وحدها.
--
-- ثلاث دوال جديدة، تستدعي دوال 49 بكل فحوصها ثم تضيف القاعدة الجديدة:
--   group_poll_make      بدل group_poll_create. القائد والمشرفون
--   group_poll_answer    بدل group_vote. في السؤال: جواب واحد لا يتغير ولا يُسحب، وكاتبه لا يجيب عنه
--   group_poll_stands    بدل group_poll_results. الجواب الصحيح والأعداد لا تخرج من القاعدة لمن لم يجب، حتى يُغلق السؤال
-- الإغلاق والحذف والتنظيف اليومي وحذف الحساب كما هي في 49.
--
-- لا يغيّر أي دالة سابقة، ويتأكد من ذلك. لا جدول جديد.
-- للخادم فقط (service_role): جدول group_polls يبقى بلا سياسات ولا صلاحيات لـ anon أو authenticated، ولا Realtime.
-- كل الدوال SECURITY INVOKER و search_path ثابت. يمكن تشغيله مرتين بلا ضرر. التراجع: 51-rollback.sql
-- =============================================================================

BEGIN;
SET LOCAL lock_timeout = '3s';

DO $do$
BEGIN
  IF to_regclass('public.group_polls') IS NULL OR to_regclass('public.group_poll_votes') IS NULL
     OR to_regprocedure('public.group_poll_create(bigint, integer, uuid, text, integer, boolean, text, jsonb)') IS NULL
     OR to_regprocedure('public.group_vote(bigint, integer, bigint, integer[])') IS NULL
     OR to_regprocedure('public.group_poll_results(bigint, integer, bigint[])') IS NULL THEN
    RAISE EXCEPTION 'شغّل 49 أولاً: لم يتغير شيء';
  END IF;
  IF to_regprocedure('public.group_sees(bigint, integer, bigint)') IS NULL THEN
    RAISE EXCEPTION 'شغّل 46 أولاً: لم يتغير شيء';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns c
              WHERE c.table_schema = 'public' AND c.table_name = 'group_polls' AND c.column_name IN ('max_choices', 'answer') AND c.data_type <> 'smallint') THEN
    RAISE EXCEPTION 'في group_polls عمود بأحد الاسمين لشيء آخر: لم يتغير شيء';
  END IF;
  PERFORM set_config('matin.before_51', (
    SELECT coalesce(md5(string_agg(pg_get_functiondef(p.oid), '|' ORDER BY p.oid::regprocedure::text)), 'none') FROM pg_proc p
     WHERE p.pronamespace = 'public'::regnamespace AND p.prokind IN ('f', 'p')
       AND p.proname <> ALL (ARRAY['group_poll_make', 'group_poll_answer', 'group_poll_stands'])), true);
END
$do$;

-- 1) العمودان -------------------------------------------------------------------

ALTER TABLE public.group_polls ADD COLUMN IF NOT EXISTS max_choices smallint;
ALTER TABLE public.group_polls ADD COLUMN IF NOT EXISTS answer      smallint;
ALTER TABLE public.group_polls DROP CONSTRAINT IF EXISTS group_polls_max_check;
ALTER TABLE public.group_polls ADD  CONSTRAINT group_polls_max_check
  CHECK (max_choices IS NULL OR (max_choices BETWEEN 1 AND options AND multiple = (max_choices > 1)));
ALTER TABLE public.group_polls DROP CONSTRAINT IF EXISTS group_polls_answer_check;
ALTER TABLE public.group_polls ADD  CONSTRAINT group_polls_answer_check
  CHECK (answer IS NULL OR (answer BETWEEN 1 AND options AND max_choices IS NOT DISTINCT FROM 1::smallint));

-- 2) الدوال ---------------------------------------------------------------------

-- p_max: أقصى عدد يختاره اللاعب. p_seconds: المدة، وفارغ يعني بلا موعد. p_answer: رقم الجواب الصحيح، وفارغ يعني استطلاع رأي.
-- الموعد من وقت الرسالة بساعة القاعدة
-- النسخة الأولى من هذا الملف كانت بالدقائق: تُحذف إن كانت قد شُغّلت، وإلا فلا أثر للسطر
DROP FUNCTION IF EXISTS public.group_poll_make(bigint, integer, uuid, text, integer, integer, integer, integer, jsonb);
CREATE FUNCTION public.group_poll_make(
  p_group bigint, p_player integer, p_client_id uuid, p_body text, p_options integer, p_max integer, p_seconds integer, p_answer integer, p_limits jsonb
)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY INVOKER
 SET search_path = public, pg_temp
AS $function$
declare
  v_result jsonb;
  v_closes timestamptz;
begin
  if p_options is null or p_options not between 2 and 6 or p_max is null or p_max not between 1 and p_options
     or (p_seconds is not null and p_seconds not between 5 and 604800)
     or (p_answer is not null and (p_answer not between 1 and p_options or p_max <> 1)) then
    return jsonb_build_object('status', 'invalid');
  end if;
  v_result := public.group_poll_create(p_group, p_player, p_client_id, p_body, p_options, p_max > 1, 'none', p_limits);
  -- الطلب نفسه مرة ثانية: يبقى كما حُفظ أول مرة
  if v_result ->> 'status' <> 'sent' then return v_result; end if;
  v_closes := (v_result ->> 'created_at')::timestamptz + make_interval(secs => p_seconds);
  update public.group_polls p set max_choices = p_max, answer = p_answer, closes_at = v_closes
   where p.group_id = p_group and p.seq = (v_result ->> 'seq')::bigint;
  return v_result || jsonb_build_object('closes_at', v_closes);
end
$function$;

-- p_choices: كل اختياراته الآن. answered: أجاب عن السؤال من قبل بجواب آخر. الجواب نفسه مرة ثانية ليس خطأ
CREATE OR REPLACE FUNCTION public.group_poll_answer(p_group bigint, p_player integer, p_seq bigint, p_choices integer[])
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY INVOKER
 SET search_path = public, pg_temp
AS $function$
declare
  p        public.group_polls;
  v_author integer;
  v_mine   integer;
begin
  if p_group is null or p_player is null or p_seq is null or p_choices is null then return jsonb_build_object('status', 'invalid'); end if;
  -- القفل نفسه في group_vote: جوابان معاً من جهازين، يُحفظ أولهما فقط
  perform pg_advisory_xact_lock(43, p_player);
  select x.* into p from public.group_polls x where x.group_id = p_group and x.seq = p_seq;
  -- ما لا يراه ترد عليه group_vote كما في 49
  if found and public.group_sees(p_group, p_player, p_seq) then
    if cardinality(p_choices) > p.max_choices then return jsonb_build_object('status', 'invalid'); end if;
    if p.answer is not null then
      if cardinality(p_choices) <> 1 then return jsonb_build_object('status', 'invalid'); end if;
      select m.sender_id into v_author from public.group_messages m where m.group_id = p_group and m.seq = p_seq;
      if v_author = p_player then return jsonb_build_object('status', 'own_quiz'); end if;
      select v.choice into v_mine from public.group_poll_votes v where v.group_id = p_group and v.seq = p_seq and v.player_id = p_player;
      if found and v_mine is distinct from p_choices[1] then return jsonb_build_object('status', 'answered'); end if;
    end if;
  end if;
  return public.group_vote(p_group, p_player, p_seq, p_choices);
end
$function$;

-- ما تعيده group_poll_results لهذا اللاعب، ومعه القاعدة الجديدة. quiz: سؤال وجواب.
-- answer و counts فارغان في السؤال حتى يجيب، أو يُغلق، أو يكون كاتبه. voters عدد من أجاب، ويظهر دائماً
CREATE OR REPLACE FUNCTION public.group_poll_stands(p_group bigint, p_player integer, p_seqs bigint[])
 RETURNS TABLE (seq bigint, max_choices integer, closes_at timestamptz, closed boolean, voters integer, counts integer[], mine integer[], quiz boolean, answer integer)
 LANGUAGE sql
 STABLE
 SECURITY INVOKER
 SET search_path = public, pg_temp
AS $function$
  select r.seq, coalesce(p.max_choices, case when r.multiple then r.options else 1 end)::integer, r.closes_at, r.closed, r.voters,
         case when s.shown then r.counts end, r.mine, p.answer is not null, case when s.shown then p.answer::integer end
    from public.group_poll_results(p_group, p_player, p_seqs) r
    join public.group_polls p on p.group_id = p_group and p.seq = r.seq
    join public.group_messages m on m.group_id = p_group and m.seq = r.seq
   cross join lateral (select p.answer is null or r.closed or cardinality(r.mine) > 0 or coalesce(m.sender_id = p_player, false) as shown) s
   order by r.seq desc;
$function$;

-- 3) الصلاحيات، ثم التأكد أن كل دالة سابقة في public لم تتغير ----------------------------

DO $do$
DECLARE
  f regprocedure;
BEGIN
  FOR f IN SELECT p.oid::regprocedure FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = ANY (ARRAY['group_poll_make', 'group_poll_answer', 'group_poll_stands'])
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f);
  END LOOP;
  IF current_setting('matin.before_51') IS DISTINCT FROM (
    SELECT coalesce(md5(string_agg(pg_get_functiondef(p.oid), '|' ORDER BY p.oid::regprocedure::text)), 'none') FROM pg_proc p
     WHERE p.pronamespace = 'public'::regnamespace AND p.prokind IN ('f', 'p')
       AND p.proname <> ALL (ARRAY['group_poll_make', 'group_poll_answer', 'group_poll_stands'])) THEN
    RAISE EXCEPTION 'تغيّرت دالة سابقة: لم يتغير شيء';
  END IF;
END
$do$;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- التحقق (قراءة فقط): صف واحد، والمتوقع:
-- new_columns = 2، new_checks = 2، functions = 3، unsafe_functions = 0، functions_49 = 4، rls = true، policies = 0، in_realtime = 0،
-- browser_can_use = false، browser_can_run = false، server_can_run = true
WITH f AS (
  SELECT p.oid, p.prosecdef, p.proconfig FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace AND p.proname = ANY (ARRAY['group_poll_make', 'group_poll_answer', 'group_poll_stands'])
)
SELECT
  (SELECT count(*) FROM information_schema.columns c WHERE c.table_schema = 'public' AND c.table_name = 'group_polls' AND c.column_name IN ('max_choices', 'answer')) AS new_columns,
  (SELECT count(*) FROM pg_constraint k WHERE k.conrelid = 'public.group_polls'::regclass AND k.conname IN ('group_polls_max_check', 'group_polls_answer_check')) AS new_checks,
  (SELECT count(*) FROM f) AS functions,
  (SELECT count(*) FROM f WHERE prosecdef OR NOT coalesce('search_path=public, pg_temp' = ANY (proconfig), false)) AS unsafe_functions,
  (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = ANY (ARRAY['group_poll_create', 'group_vote', 'group_poll_close', 'group_poll_results'])) AS functions_49,
  (SELECT c.relrowsecurity FROM pg_class c WHERE c.oid = 'public.group_polls'::regclass) AS rls,
  (SELECT count(*) FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = 'group_polls') AS policies,
  (SELECT count(*) FROM pg_publication_tables p WHERE p.pubname = 'supabase_realtime' AND p.schemaname = 'public' AND p.tablename = 'group_polls') AS in_realtime,
  (SELECT bool_or(has_table_privilege(r, 'public.group_polls', 'SELECT, INSERT, UPDATE, DELETE')) FROM unnest(ARRAY['anon', 'authenticated']) r) AS browser_can_use,
  (SELECT bool_or(has_function_privilege(r, f.oid, 'EXECUTE')) FROM f, unnest(ARRAY['anon', 'authenticated']) r) AS browser_can_run,
  (SELECT bool_and(has_function_privilege('service_role', oid, 'EXECUTE')) FROM f) AS server_can_run;
