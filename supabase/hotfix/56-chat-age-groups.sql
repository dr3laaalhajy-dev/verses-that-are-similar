-- =============================================================================
-- 56-chat-age-groups.sql
--
-- لا يُشغَّل قبل المراجعة. يُشغَّل بعد 55، على matin-test أولاً، ثم على الإنتاج بموافقة، وقبل نشر الكود.
--
-- من أُقفلت عنه ميزات التواصل (أجاب "لا" عن العمر، أو سحبت الإدارة تأكيده) يُعامل كمن غادر كل مجموعاته:
--   chat_age_leave_groups()   جديدة، يشغّلها الجدول chat_age_confirmations وحده لحظة القفل، في العملية نفسها:
--     - يغادر كل مجموعاته بالدالة group_remove_player من ملف 43، وهي نفسها التي تعمل عند حذف الحساب.
--       فإن كان قائداً انتقلت القيادة: أقدم مشرف ثم أقدم عضو. وإن لم يبق في المجموعة أحد حُذفت.
--     - تُلغى الدعوات وطلبات الانضمام التي تنتظر
--     تظهر في المجموعة عبارة المغادرة العادية. ورسائله القديمة تبقى، مثل أي عضو غادر.
--     إن فشلت المغادرة لم يُحفظ القفل أيضاً، ويحاول من جديد.
--   group_account_ok(لاعب)    من ملف 43، يُضاف إليها شرط واحد: ليس مقفلاً. بها تُرفض إضافته ودعوته، ودخوله برابط،
--     وقبول طلب قديم له، وتعيينه مشرفاً أو قائداً، بالرد العام الموجود نفسه الذي لا يذكر السبب
--
-- من لم يجب بعد لا يتغير عليه شيء. ورفع القفل لا يعيد اللاعب إلى مجموعاته: يحتاج دعوة جديدة.
-- إن وُجد من أُقفل قبل تشغيل الملف فإنه يغادر مجموعاته عند التشغيل. على الإنتاج: لا أحد.
--
-- لا يغيّر أي جدول ولا قيد، ولا أي دالة غير group_account_ok، ويتأكد من ذلك ومن أنها كما تركها ملف 43.
-- الدالتان للخادم فقط. يمكن تشغيل الملف مرتين بلا ضرر. التراجع: 56-rollback.sql، قبل 55-rollback.sql
-- =============================================================================

BEGIN;
SET LOCAL lock_timeout = '3s';

DO $do$
DECLARE
  v_body text;
BEGIN
  IF to_regclass('public.chat_age_confirmations') IS NULL OR to_regprocedure('public.chat_age_deny(integer)') IS NULL THEN
    RAISE EXCEPTION 'شغّل ملف 55-chat-age.sql أولاً: لم يتغير شيء';
  END IF;
  IF to_regclass('public.group_join_requests') IS NULL OR to_regprocedure('public.group_remove_player(integer)') IS NULL THEN
    RAISE EXCEPTION 'ملفات المجموعات 43 و44 لم تُشغَّل: لم يتغير شيء';
  END IF;
  SELECT regexp_replace(p.prosrc, '\s+', '', 'g') INTO v_body FROM pg_proc p WHERE p.oid = to_regprocedure('public.group_account_ok(integer)');
  IF v_body IS NULL OR v_body NOT IN (
    regexp_replace($b$select exists (select 1 from public.players p
                  where p.id = p_player and not coalesce(p."isBlocked", false) and to_jsonb(p) ->> 'scheduledDeleteAt' is null);$b$, '\s+', '', 'g'),
    regexp_replace($b$select exists (select 1 from public.players p
                  where p.id = p_player and not coalesce(p."isBlocked", false) and to_jsonb(p) ->> 'scheduledDeleteAt' is null)
     and not exists (select 1 from public.chat_age_confirmations c where c.player_id = p_player and c.withdrawn_at is not null);$b$, '\s+', '', 'g')) THEN
    RAISE EXCEPTION 'الدالة group_account_ok ليست كما تركها ملف 43: لم يتغير شيء';
  END IF;
  PERFORM set_config('matin.before_56', (
    SELECT coalesce(md5(string_agg(pg_get_functiondef(p.oid), '|' ORDER BY p.oid::regprocedure::text)), 'none') FROM pg_proc p
     WHERE p.pronamespace = 'public'::regnamespace AND p.prokind IN ('f', 'p')
       AND p.proname <> ALL (ARRAY['chat_age_leave_groups', 'group_account_ok'])), true);
END
$do$;

-- 1) لا يُضاف ولا يُدعى ------------------------------------------------------------

-- الحساب موجود، وغير موقوف، ولا ينتظر الحذف، ولم تُقفل عنه ميزات التواصل
CREATE OR REPLACE FUNCTION public.group_account_ok(p_player integer)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SECURITY INVOKER
 SET search_path = public, pg_temp
AS $function$
  select exists (select 1 from public.players p
                  where p.id = p_player and not coalesce(p."isBlocked", false) and to_jsonb(p) ->> 'scheduledDeleteAt' is null)
     and not exists (select 1 from public.chat_age_confirmations c where c.player_id = p_player and c.withdrawn_at is not null);
$function$;

-- 2) المغادرة لحظة القفل -----------------------------------------------------------

CREATE OR REPLACE FUNCTION public.chat_age_leave_groups()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY INVOKER
 SET search_path = public, pg_temp
AS $function$
begin
  -- تنتظر أي انضمام جارٍ لهذا اللاعب، ثم تُخرجه منه أيضاً
  perform public.group_remove_player(new.player_id);
  update public.group_invites i set status = 'canceled', answered_at = clock_timestamp()
   where i.status = 'pending' and (i.player_id = new.player_id or i.inviter_id = new.player_id);
  update public.group_join_requests r set status = 'canceled', answered_at = clock_timestamp()
   where r.status = 'pending' and r.player_id = new.player_id;
  return null;
end
$function$;

DROP TRIGGER IF EXISTS chat_age_leave_groups ON public.chat_age_confirmations;
CREATE TRIGGER chat_age_leave_groups AFTER INSERT OR UPDATE ON public.chat_age_confirmations
  FOR EACH ROW WHEN (NEW.withdrawn_at IS NOT NULL) EXECUTE FUNCTION public.chat_age_leave_groups();

-- من أُقفل قبل هذا الملف: تعمل الدالة نفسها، والصف لا يتغير
UPDATE public.chat_age_confirmations c SET withdrawn_at = c.withdrawn_at WHERE c.withdrawn_at IS NOT NULL;

DO $do$
DECLARE
  f regprocedure;
BEGIN
  FOR f IN SELECT p.oid::regprocedure FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = ANY (ARRAY['chat_age_leave_groups', 'group_account_ok'])
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f);
  END LOOP;
  IF current_setting('matin.before_56') IS DISTINCT FROM (
    SELECT coalesce(md5(string_agg(pg_get_functiondef(p.oid), '|' ORDER BY p.oid::regprocedure::text)), 'none') FROM pg_proc p
     WHERE p.pronamespace = 'public'::regnamespace AND p.prokind IN ('f', 'p')
       AND p.proname <> ALL (ARRAY['chat_age_leave_groups', 'group_account_ok'])) THEN
    RAISE EXCEPTION 'تغيّرت دالة أخرى: لم يتغير شيء';
  END IF;
END
$do$;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- التحقق (قراءة فقط): صف واحد، والمتوقع:
-- functions = 2، checks_age = true، trigger_on = 1، unsafe_functions = 0، closed_in_groups = 0، closed_waiting = 0،
-- browser_can_run = false، server_can_run = true
WITH f AS (
  SELECT p.oid, p.prosecdef, p.proconfig, p.prosrc FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace AND p.proname = ANY (ARRAY['chat_age_leave_groups', 'group_account_ok'])
), closed AS (
  SELECT c.player_id FROM public.chat_age_confirmations c WHERE c.withdrawn_at IS NOT NULL
)
SELECT
  (SELECT count(*) FROM f) AS functions,
  (SELECT prosrc LIKE '%chat_age_confirmations%' FROM f WHERE oid = 'public.group_account_ok(integer)'::regprocedure) AS checks_age,
  (SELECT count(*) FROM pg_trigger t WHERE t.tgrelid = 'public.chat_age_confirmations'::regclass AND NOT t.tgisinternal AND t.tgenabled = 'O') AS trigger_on,
  (SELECT count(*) FROM f WHERE prosecdef OR NOT coalesce('search_path=public, pg_temp' = ANY (proconfig), false)) AS unsafe_functions,
  (SELECT count(*) FROM public.group_members m JOIN public.groups g ON g.id = m.group_id WHERE m.status = 'active' AND g.deleted_at IS NULL AND m.player_id IN (SELECT player_id FROM closed)) AS closed_in_groups,
  (SELECT count(*) FROM public.group_invites i WHERE i.status = 'pending' AND i.player_id IN (SELECT player_id FROM closed))
    + (SELECT count(*) FROM public.group_join_requests r WHERE r.status = 'pending' AND r.player_id IN (SELECT player_id FROM closed)) AS closed_waiting,
  (SELECT bool_or(has_function_privilege(r, f.oid, 'EXECUTE')) FROM f, unnest(ARRAY['anon', 'authenticated']) r) AS browser_can_run,
  (SELECT bool_and(has_function_privilege('service_role', oid, 'EXECUTE')) FROM f) AS server_can_run;
