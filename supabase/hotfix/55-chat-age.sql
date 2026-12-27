-- =============================================================================
-- 55-chat-age.sql
--
-- لا يُشغَّل قبل المراجعة. يُشغَّل بعد 54، على matin-test أولاً، ثم على الإنتاج بموافقة، وقبل نشر الكود.
--
-- ميزات التواصل (متين شات والمجموعات والصور) لمن يؤكد أن عمره 13 سنة أو أكثر. بقية التطبيق لكل الأعمار.
--   chat_age_confirmations   جدول جديد: صف لكل لاعب أكّد، أو سحبت الإدارة تأكيده. لا يحفظ تاريخ ميلاد ولا عمراً
--     confirmed_at           متى أكّد اللاعب
--     withdrawn_at           متى سحبت الإدارة التأكيد. لا يستطيع اللاعب أن يؤكد من جديد حتى ترفعه الإدارة
--   chat_age_confirm(لاعب)                 تأكيد اللاعب، مرة واحدة: التاريخ الأول يبقى
--   chat_age_withdraw(لاعب، أدمن، سحب؟)     سحب التأكيد، أو رفع السحب: يُحذف الصف فيُسأل اللاعب من جديد
--
-- الجدول يبدأ فارغاً: كل اللاعبين، الجدد والحاليون، يُسألون مرة واحدة قبل أول دخول إلى الشات.
-- لا تُحذف أي رسالة ولا صورة ولا مجموعة: من لم يؤكد بعد يجد محادثاته كما هي بعد التأكيد.
-- الخادم هو الذي يفحص التأكيد قبل كل طلب. وقبل هذا الملف يعمل الشات كما كان، بلا سؤال: لذلك يُشغَّل قبل نشر الكود.
--
-- لا يغيّر أي جدول ولا قيد ولا دالة سابقة، ويتأكد من ذلك.
-- الجدول والدالتان للخادم فقط (service_role): RLS بلا سياسات، ولا صلاحيات لـ anon أو authenticated، ولا إضافة إلى Realtime.
-- حذف حساب اللاعب يحذف صفه. يمكن تشغيل الملف مرتين بلا ضرر. التراجع: 55-rollback.sql
-- =============================================================================

BEGIN;
SET LOCAL lock_timeout = '3s';

DO $do$
BEGIN
  IF to_regclass('public.players') IS NULL OR to_regclass('public.admins') IS NULL OR to_regclass('public.chat_members') IS NULL THEN
    RAISE EXCEPTION 'جداول اللاعبين أو الشات غير موجودة: لم يتغير شيء';
  END IF;
  IF to_regclass('public.chat_age_confirmations') IS NOT NULL
     AND (SELECT count(*) FROM information_schema.columns
           WHERE table_schema = 'public' AND table_name = 'chat_age_confirmations'
             AND column_name IN ('player_id', 'confirmed_at', 'withdrawn_at', 'withdrawn_by')) <> 4 THEN
    RAISE EXCEPTION 'يوجد جدول باسم chat_age_confirmations لشيء آخر: لم يتغير شيء';
  END IF;
  PERFORM set_config('matin.before_55', (
    SELECT coalesce(md5(string_agg(pg_get_functiondef(p.oid), '|' ORDER BY p.oid::regprocedure::text)), 'none') FROM pg_proc p
     WHERE p.pronamespace = 'public'::regnamespace AND p.prokind IN ('f', 'p')
       AND p.proname <> ALL (ARRAY['chat_age_confirm', 'chat_age_withdraw'])), true);
END
$do$;

-- 1) الجدول -----------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.chat_age_confirmations (
  player_id    integer     NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
  confirmed_at timestamptz,
  withdrawn_at timestamptz,
  withdrawn_by integer     REFERENCES public.admins(id) ON DELETE SET NULL,
  CONSTRAINT chat_age_confirmations_pkey PRIMARY KEY (player_id),
  -- واحد منهما دائماً، ولا يجتمعان
  CONSTRAINT chat_age_confirmations_state_check CHECK ((confirmed_at IS NULL) <> (withdrawn_at IS NULL))
);
ALTER TABLE public.chat_age_confirmations ENABLE ROW LEVEL SECURITY;  -- بلا سياسات عن قصد
REVOKE ALL ON public.chat_age_confirmations FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.chat_age_confirmations TO service_role;

-- 2) الدالتان ---------------------------------------------------------------------

-- ok: مؤكد الآن. withdrawn: سحبته الإدارة، ولم يتغير شيء. not_found: لا لاعب بهذا الرقم
CREATE OR REPLACE FUNCTION public.chat_age_confirm(p_player integer)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY INVOKER
 SET search_path = public, pg_temp
AS $function$
begin
  if not exists (select 1 from public.players p where p.id = p_player) then return 'not_found'; end if;
  insert into public.chat_age_confirmations (player_id, confirmed_at) values (p_player, now())
  on conflict (player_id) do nothing;
  if exists (select 1 from public.chat_age_confirmations c where c.player_id = p_player and c.confirmed_at is not null) then return 'ok'; end if;
  return 'withdrawn';
end
$function$;

-- changed أو same أو not_found. يصح السحب ولو لم يؤكد اللاعب بعد: يمنعه من التأكيد
CREATE OR REPLACE FUNCTION public.chat_age_withdraw(p_player integer, p_admin integer, p_withdrawn boolean)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY INVOKER
 SET search_path = public, pg_temp
AS $function$
begin
  if p_withdrawn is null or not exists (select 1 from public.players p where p.id = p_player) then return 'not_found'; end if;
  if p_withdrawn then
    insert into public.chat_age_confirmations as c (player_id, withdrawn_at, withdrawn_by) values (p_player, now(), p_admin)
    on conflict (player_id) do update set confirmed_at = null, withdrawn_at = excluded.withdrawn_at, withdrawn_by = excluded.withdrawn_by
      where c.withdrawn_at is null;
  else
    delete from public.chat_age_confirmations c where c.player_id = p_player and c.withdrawn_at is not null;
  end if;
  return case when found then 'changed' else 'same' end;
end
$function$;

DO $do$
DECLARE
  f regprocedure;
BEGIN
  FOR f IN SELECT p.oid::regprocedure FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = ANY (ARRAY['chat_age_confirm', 'chat_age_withdraw'])
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f);
  END LOOP;
  IF current_setting('matin.before_55') IS DISTINCT FROM (
    SELECT coalesce(md5(string_agg(pg_get_functiondef(p.oid), '|' ORDER BY p.oid::regprocedure::text)), 'none') FROM pg_proc p
     WHERE p.pronamespace = 'public'::regnamespace AND p.prokind IN ('f', 'p')
       AND p.proname <> ALL (ARRAY['chat_age_confirm', 'chat_age_withdraw'])) THEN
    RAISE EXCEPTION 'تغيّرت دالة سابقة: لم يتغير شيء';
  END IF;
END
$do$;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- التحقق (قراءة فقط): صف واحد، والمتوقع:
-- age_table = 1، rls = true، policies = 0، in_realtime = 0، confirmed = 0 و withdrawn = 0 (أول تشغيل)،
-- functions = 2، unsafe_functions = 0، browser_can_use = false، browser_can_run = false، server_can_use = true
WITH f AS (
  SELECT p.oid, p.prosecdef, p.proconfig FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace AND p.proname = ANY (ARRAY['chat_age_confirm', 'chat_age_withdraw'])
)
SELECT
  (SELECT count(*) FROM pg_class c WHERE c.oid = 'public.chat_age_confirmations'::regclass AND c.relkind = 'r') AS age_table,
  (SELECT c.relrowsecurity FROM pg_class c WHERE c.oid = 'public.chat_age_confirmations'::regclass) AS rls,
  (SELECT count(*) FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = 'chat_age_confirmations') AS policies,
  (SELECT count(*) FROM pg_publication_tables p WHERE p.pubname = 'supabase_realtime' AND p.schemaname = 'public' AND p.tablename = 'chat_age_confirmations') AS in_realtime,
  (SELECT count(*) FROM public.chat_age_confirmations c WHERE c.confirmed_at IS NOT NULL) AS confirmed,
  (SELECT count(*) FROM public.chat_age_confirmations c WHERE c.withdrawn_at IS NOT NULL) AS withdrawn,
  (SELECT count(*) FROM f) AS functions,
  (SELECT count(*) FROM f WHERE prosecdef OR NOT coalesce('search_path=public, pg_temp' = ANY (proconfig), false)) AS unsafe_functions,
  (SELECT bool_or(has_table_privilege(r, 'public.chat_age_confirmations', 'SELECT, INSERT, UPDATE, DELETE')) FROM unnest(ARRAY['anon', 'authenticated']) r) AS browser_can_use,
  (SELECT bool_or(has_function_privilege(r, f.oid, 'EXECUTE')) FROM f, unnest(ARRAY['anon', 'authenticated']) r) AS browser_can_run,
  has_table_privilege('service_role', 'public.chat_age_confirmations', 'INSERT') AND has_table_privilege('service_role', 'public.chat_age_confirmations', 'DELETE')
    AND (SELECT bool_and(has_function_privilege('service_role', oid, 'EXECUTE')) FROM f) AS server_can_use;
