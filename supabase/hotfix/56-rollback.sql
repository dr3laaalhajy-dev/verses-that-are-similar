-- =============================================================================
-- 56-rollback.sql
--
-- يتراجع عن 56-chat-age-groups.sql: من يُقفل عنه بعد ذلك لا يغادر مجموعاته، وتعود group_account_ok كما في ملف 43.
--
-- لا يضيع شيء، ولا يعود أحد إلى مجموعة غادرها. يُشغَّل قبل 55-rollback.sql. يمكن تشغيله مرتين بلا ضرر.
-- =============================================================================

BEGIN;
SET LOCAL lock_timeout = '3s';

DO $do$
BEGIN
  IF to_regclass('public.chat_age_confirmations') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS chat_age_leave_groups ON public.chat_age_confirmations;
  END IF;
END
$do$;
DROP FUNCTION IF EXISTS public.chat_age_leave_groups();

-- الحساب موجود، وغير موقوف، ولا ينتظر الحذف
CREATE OR REPLACE FUNCTION public.group_account_ok(p_player integer)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SECURITY INVOKER
 SET search_path = public, pg_temp
AS $function$
  select exists (select 1 from public.players p
                  where p.id = p_player and not coalesce(p."isBlocked", false) and to_jsonb(p) ->> 'scheduledDeleteAt' is null);
$function$;
REVOKE ALL ON FUNCTION public.group_account_ok(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.group_account_ok(integer) TO service_role;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- التحقق (قراءة فقط): المتوقع 0 و 0 و false
SELECT
  (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'chat_age_leave_groups') AS left_functions,
  (SELECT count(*) FROM pg_trigger t WHERE t.tgname = 'chat_age_leave_groups') AS left_triggers,
  (SELECT p.prosrc LIKE '%chat_age_confirmations%' FROM pg_proc p WHERE p.oid = 'public.group_account_ok(integer)'::regprocedure) AS checks_age;
