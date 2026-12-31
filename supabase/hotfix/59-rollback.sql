-- =============================================================================
-- 59-rollback.sql
--
-- يتراجع عن 59-chat-voice-groups.sql: يعيد group_settings_set كما هي في 54 حرفياً، ويحذف إعداد voice من المجموعات، فيُغلق الصوت فيها كلها.
-- الرسائل الصوتية السابقة والبلاغات تبقى. يضيع فقط اختيار كل قائد.
-- يُشغَّل بعد إعادة الكود السابق، وقبل 58-rollback.sql و57-rollback.sql. يمكن تشغيله مرتين بلا ضرر.
-- =============================================================================

BEGIN;
SET LOCAL lock_timeout = '3s';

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
       when 'slow'  then e.value in ('0'::jsonb, '10'::jsonb, '30'::jsonb, '60'::jsonb)
       else false end
  ) then return jsonb_build_object('status', 'invalid'); end if;
  perform pg_advisory_xact_lock(43, p_actor);
  select * into g from public.groups x where x.id = p_group and x.deleted_at is null for update;
  v_check := public.group_change_check(p_group, p_actor,
    case when p_patch ?| array['edit', 'link', 'images'] then 'lead' when p_patch - 'join' = '{}'::jsonb then 'link' else 'edit' end);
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

UPDATE public.groups SET settings = settings - 'voice' WHERE settings ? 'voice';

COMMIT;

NOTIFY pgrst, 'reload schema';

-- التحقق (قراءة فقط): المتوقع false و 0
SELECT
  (SELECT p.prosrc LIKE '%when ''voice'' then%' FROM pg_proc p WHERE p.oid = 'public.group_settings_set(bigint, integer, jsonb, jsonb)'::regprocedure) AS voice_setting,
  (SELECT count(*) FROM public.groups g WHERE g.settings ? 'voice') AS left_settings;
