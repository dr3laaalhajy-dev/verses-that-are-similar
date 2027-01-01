-- =============================================================================
-- 59-chat-voice-groups.sql
--
-- لا يُشغَّل قبل المراجعة. يُشغَّل بعد 57 و58، على matin-test أولاً، ثم على الإنتاج بموافقة في المرحلة 8.
--
-- إعداد "الرسائل الصوتية" في المجموعات (المرحلة 7 في docs/voice-messages-design.md):
--   group_settings_set    الدالة نفسها من 54، ومعها إعداد واحد جديد: voice، وقيمه none أو admins أو all، ويغيّره القائد وحده.
--                         باقي الإعدادات ومن يغيّرها وحدودها كما كانت حرفياً
--
-- لا تتغير أي مجموعة: الإعداد الغائب يعني "لا أحد"، فالصوت مغلق في كل المجموعات حتى يفتحه قائدها.
-- الباقي موجود من 57 و58: ‏chat_voice_begin يفحص العضوية والكتم وإيقاف المجموعة وهذا الإعداد وعمر الحساب والحدود اليومية،
-- والسبب "صوت غير لائق" مقبول في بلاغات المجموعات.
-- قبل هذا الملف: يعمل كل شيء كما هو، ولا يستطيع القائد فتح الصوت.
--
-- لا يغيّر أي دالة أخرى في public، ويتأكد من ذلك. ولا يحذف صفاً ولا يعدّله.
-- الدالة للخادم فقط (service_role). يمكن تشغيله مرتين بلا ضرر. التراجع: 59-rollback.sql
-- إن شُغّل 54 مرة أخرى بعده فشغّل 59 بعده: 54 يعيد الدالة القديمة.
-- =============================================================================

BEGIN;
SET LOCAL lock_timeout = '3s';

DO $do$
BEGIN
  IF to_regprocedure('public.chat_voice_begin(integer, integer, bigint, uuid, jsonb)') IS NULL THEN
    RAISE EXCEPTION 'شغّل 57 أولاً: لم يتغير شيء';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint c WHERE c.conrelid = to_regclass('public.group_reports') AND c.conname = 'group_reports_reason_check'
       AND pg_get_constraintdef(c.oid) LIKE '%indecent_voice%') THEN
    RAISE EXCEPTION 'شغّل 58 أولاً: لم يتغير شيء';
  END IF;
  -- أول تشغيل: الدالة هي دالة 54 نفسها، فلا يضيع تعديل لا نعرفه
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc p WHERE p.oid = to_regprocedure('public.group_settings_set(bigint, integer, jsonb, jsonb)')
       AND (p.prosrc LIKE '%when ''voice'' then%' OR md5(regexp_replace(p.prosrc, '\s', '', 'g')) = 'f45071dc52bbefe34e137ff5a7489d4e')
  ) THEN
    RAISE EXCEPTION 'دالة إعدادات المجموعة ليست كما تركها 54: لم يتغير شيء';
  END IF;
  PERFORM set_config('matin.before_59', (
    SELECT coalesce(md5(string_agg(pg_get_functiondef(p.oid), '|' ORDER BY p.oid::regprocedure::text)), 'none') FROM pg_proc p
     WHERE p.pronamespace = 'public'::regnamespace AND p.prokind IN ('f', 'p') AND p.proname <> 'group_settings_set'), true);
END
$do$;

-- p_patch: المفاتيح المكتوبة هنا فقط، وبقيمها فقط
CREATE OR REPLACE FUNCTION public.group_settings_set(p_group bigint, p_actor integer, p_patch jsonb, p_limits jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY INVOKER
 SET search_path = public, pg_temp
AS $function$
declare
  g       public.groups;
  v_check text;
  v_new   jsonb;
begin
  if p_group is null or p_actor is null or p_patch is null or jsonb_typeof(p_patch) <> 'object' or p_patch = '{}'::jsonb then
    return jsonb_build_object('status', 'invalid');
  end if;
  if exists (
    select 1 from jsonb_each(p_patch) e
     where not case e.key
       when 'write' then e.value in ('"all"'::jsonb, '"admins"'::jsonb)
       when 'add'   then e.value in ('"all"'::jsonb, '"admins"'::jsonb)
       when 'edit'  then e.value in ('"admins"'::jsonb, '"leader"'::jsonb)
       when 'link'  then e.value in ('"admins"'::jsonb, '"leader"'::jsonb)
       when 'join'  then e.value in ('"direct"'::jsonb, '"approve"'::jsonb)
       when 'images' then e.value in ('"none"'::jsonb, '"admins"'::jsonb, '"all"'::jsonb)
       when 'voice' then e.value in ('"none"'::jsonb, '"admins"'::jsonb, '"all"'::jsonb)
       when 'slow'  then e.value in ('0'::jsonb, '10'::jsonb, '30'::jsonb, '60'::jsonb)
       else false end
  ) then return jsonb_build_object('status', 'invalid'); end if;
  perform pg_advisory_xact_lock(43, p_actor);
  select * into g from public.groups x where x.id = p_group and x.deleted_at is null for update;
  v_check := public.group_change_check(p_group, p_actor,
    case when p_patch ?| array['edit', 'link', 'images', 'voice'] then 'lead' when p_patch - 'join' = '{}'::jsonb then 'link' else 'edit' end);
  if v_check = 'ok' and p_patch ? 'join' then v_check := public.group_change_check(p_group, p_actor, 'link'); end if;
  if v_check <> 'ok' then return jsonb_build_object('status', v_check); end if;
  v_new := g.settings || p_patch;
  if v_new = g.settings then return jsonb_build_object('status', 'ok', 'settings', v_new); end if;
  if (select count(*) from public.group_events e
       where e.actor_id = p_actor and e.kind in ('update', 'settings', 'role', 'mute') and e.created_at > clock_timestamp() - interval '1 hour')
     >= public.group_limit(p_limits, 'changesPerHour') then
    return jsonb_build_object('status', 'rate_limited');
  end if;
  update public.groups x set settings = v_new where x.id = p_group;
  if coalesce(v_new ->> 'write', 'all') <> coalesce(g.settings ->> 'write', 'all') then
    perform public.group_note(p_group, case when v_new ->> 'write' = 'admins' then 'write_admins' else 'write_all' end, p_actor, null);
  end if;
  insert into public.group_events (group_id, kind, actor_id) values (p_group, 'settings', p_actor);
  return jsonb_build_object('status', 'ok', 'settings', v_new);
end
$function$;

REVOKE ALL ON FUNCTION public.group_settings_set(bigint, integer, jsonb, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.group_settings_set(bigint, integer, jsonb, jsonb) TO service_role;

DO $do$
BEGIN
  IF current_setting('matin.before_59') IS DISTINCT FROM (
    SELECT coalesce(md5(string_agg(pg_get_functiondef(p.oid), '|' ORDER BY p.oid::regprocedure::text)), 'none') FROM pg_proc p
     WHERE p.pronamespace = 'public'::regnamespace AND p.prokind IN ('f', 'p') AND p.proname <> 'group_settings_set') THEN
    RAISE EXCEPTION 'تغيّرت دالة أخرى: لم يتغير شيء';
  END IF;
END
$do$;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- التحقق (قراءة فقط): صف واحد، والمتوقع:
-- new_setting = true، leader_only = true، functions = 1، unsafe_functions = 0، browser_can_run = false، server_can_run = true،
-- opened_groups = 0 (أول تشغيل)، voice_visible = كما كان
WITH f AS (
  SELECT p.oid, p.prosecdef, p.proconfig, p.prosrc AS body FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'group_settings_set'
)
SELECT
  (SELECT bool_and(body LIKE '%when ''voice'' then%') FROM f) AS new_setting,
  (SELECT bool_and(body LIKE '%array[''edit'', ''link'', ''images'', ''voice'']%') FROM f) AS leader_only,
  (SELECT count(*) FROM f) AS functions,
  (SELECT count(*) FROM f WHERE prosecdef OR NOT coalesce('search_path=public, pg_temp' = ANY (proconfig), false)) AS unsafe_functions,
  (SELECT bool_or(has_function_privilege(r, f.oid, 'EXECUTE')) FROM f, unnest(ARRAY['anon', 'authenticated']) r) AS browser_can_run,
  (SELECT bool_and(has_function_privilege('service_role', oid, 'EXECUTE')) FROM f) AS server_can_run,
  (SELECT count(*) FROM public.groups g WHERE g.settings ->> 'voice' IN ('admins', 'all')) AS opened_groups,
  (SELECT version_control ->> 'chatVoiceVisible' FROM public.system_settings WHERE id = 17) AS voice_visible;
