-- =============================================================================
-- 45-groups-add-anyone.sql
--
-- لا يُشغَّل قبل المراجعة. يُشغَّل بعد 43 (وقبل 44 أو بعده)، على matin-test أولاً، ثم على الإنتاج بموافقة.
--
-- خيار رابع في "من يستطيع إضافتي إلى مجموعة": anyone، أي يضيفني أي لاعب فوراً ولو لم يكن صديقي.
-- الأصل يبقى ask (اطلب إذني)، ولا يتغير إعداد أي لاعب.
-- يغيّر ثلاثة أشياء من 43 فقط:
--   1) القيم المسموحة في group_player_settings.who_can_add
--   2) group_check_add: لا تُشترط الصداقة مع من اختار anyone. الحظر وإيقاف الحساب والمحظورون من المجموعة كما هي
--   3) group_invite: من اختار anyone يُضاف فوراً مثل friends. ومن سبق أن خرج من المجموعة أو أُزيل تصله دعوة، كما كان
-- إن أُعيد تشغيل 43 بعده فيجب تشغيله مرة ثانية. يمكن تشغيله مرتين بلا ضرر. التراجع: 45-rollback.sql
-- =============================================================================

BEGIN;
SET LOCAL lock_timeout = '3s';

DO $do$
BEGIN
  IF to_regclass('public.group_player_settings') IS NULL
     OR to_regprocedure('public.group_check_add(bigint, integer, integer)') IS NULL
     OR to_regprocedure('public.group_invite(bigint, integer, integer, jsonb)') IS NULL THEN
    RAISE EXCEPTION 'شغّل 43 أولاً: لم يتغير شيء';
  END IF;
  PERFORM set_config('matin.before_45', (
    SELECT coalesce(md5(string_agg(pg_get_functiondef(p.oid), '|' ORDER BY p.oid::regprocedure::text)), 'none') FROM pg_proc p
     WHERE p.pronamespace = 'public'::regnamespace
       AND (p.proname LIKE 'chat\_%' OR p.proname LIKE 'support\_%' OR p.proname LIKE 'group\_%')
       AND p.proname NOT IN ('group_check_add', 'group_invite')), true);
END
$do$;

ALTER TABLE public.group_player_settings DROP CONSTRAINT IF EXISTS group_player_settings_add_check;
ALTER TABLE public.group_player_settings ADD CONSTRAINT group_player_settings_add_check CHECK (who_can_add IN ('ask', 'friends', 'anyone', 'nobody'));

CREATE OR REPLACE FUNCTION public.group_check_add(p_group bigint, p_actor integer, p_target integer)
 RETURNS text
 LANGUAGE plpgsql
 STABLE
 SECURITY INVOKER
 SET search_path = public, pg_temp
AS $function$
declare
  g      public.groups;
  v_role text;
begin
  select * into g from public.groups x where x.id = p_group and x.deleted_at is null;
  if not found then return 'not_found'; end if;
  select m.role into v_role from public.group_members m where m.group_id = p_group and m.player_id = p_actor and m.status = 'active';
  if not found then return 'not_found'; end if;
  if g.suspended_at is not null then return 'suspended'; end if;
  if v_role = 'member' and coalesce(g.settings ->> 'add', 'admins') <> 'all' then return 'forbidden'; end if;
  if exists (select 1 from public.group_members m where m.group_id = p_group and m.player_id = p_target and m.status = 'banned') then
    return 'not_allowed';
  end if;
  if not public.group_account_ok(p_target) then return 'not_allowed'; end if;
  -- صديقه، أو لاعب سمح لأي أحد أن يضيفه
  if not exists (select 1 from public.group_player_settings s where s.player_id = p_target and s.who_can_add = 'anyone')
     and not exists (
    select 1 from public.friendships f
     where f.status = 'ACCEPTED'
       and ((f.user_id::text = p_actor::text and f.friend_id::text = p_target::text)
         or (f.user_id::text = p_target::text and f.friend_id::text = p_actor::text))
  ) then return 'not_allowed'; end if;
  -- حظر بين المدعو وبين من يضيفه، أو القائد، أو أحد المشرفين
  if exists (
    select 1 from public.group_members m
     where m.group_id = p_group and m.status = 'active' and (m.player_id = p_actor or m.role <> 'member')
       and public.group_blocked(m.player_id, p_target)
  ) then return 'not_allowed'; end if;
  -- المدعو حظره من الشات
  if exists (
    select 1 from public.chat_members me join public.chat_members other
        on other.conversation_id = me.conversation_id and other.player_id = p_actor
     where me.player_id = p_target and me.chat_blocked
  ) then return 'not_allowed'; end if;
  return 'ok';
end $function$;

CREATE OR REPLACE FUNCTION public.group_invite(p_group bigint, p_actor integer, p_target integer, p_limits jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY INVOKER
 SET search_path = public, pg_temp
AS $function$
declare
  v_check  text;
  v_who    text;
  v_past   text;
  v_invite bigint;
  v_now    timestamptz;
begin
  if p_group is null or p_actor is null or p_target is null or p_actor = p_target then
    return jsonb_build_object('status', 'invalid');
  end if;
  perform pg_advisory_xact_lock(43, least(p_actor, p_target));
  perform pg_advisory_xact_lock(43, greatest(p_actor, p_target));
  perform 1 from public.groups g where g.id = p_group for update;

  v_check := public.group_check_add(p_group, p_actor, p_target);
  if v_check <> 'ok' then return jsonb_build_object('status', v_check); end if;
  select m.status into v_past from public.group_members m where m.group_id = p_group and m.player_id = p_target;
  if v_past = 'active' then return jsonb_build_object('status', 'already_member'); end if;
  select s.who_can_add into v_who from public.group_player_settings s where s.player_id = p_target;
  v_who := coalesce(v_who, 'ask');
  if v_who = 'nobody' then return jsonb_build_object('status', 'not_allowed'); end if;
  if (select count(*) from public.group_members m where m.group_id = p_group and m.status = 'active') >= public.group_limit(p_limits, 'maxMembers') then
    return jsonb_build_object('status', 'full');
  end if;

  v_now := clock_timestamp();
  if (select count(*) from public.group_events e
       where e.actor_id = p_actor and e.kind in ('invited', 'add') and e.created_at > v_now - interval '24 hours') >= public.group_limit(p_limits, 'invitesPerDay')
     or (select count(*) from public.group_events e
       where e.actor_id = p_actor and e.kind in ('invited', 'add') and e.target_id = p_target
         and e.created_at > v_now - interval '24 hours') >= public.group_limit(p_limits, 'invitesPerTarget')
     or (select count(distinct i.player_id) from public.group_invites i
       where i.inviter_id = p_actor and i.status = 'declined' and i.answered_at > v_now - interval '24 hours') >= public.group_limit(p_limits, 'declinersPerDay') then
    return jsonb_build_object('status', 'rate_limited');
  end if;

  -- إضافة مباشرة لمن سمح بها ولم يخرج من هذه المجموعة من قبل
  if v_who in ('friends', 'anyone') and v_past is null then
    v_check := public.group_add_member(p_group, p_target, p_actor, 'add', p_limits);
    if v_check = 'joined' then
      update public.group_invites i set status = 'canceled', answered_at = v_now
       where i.group_id = p_group and i.player_id = p_target and i.status = 'pending';
    end if;
    -- "عنده مجموعات كثيرة" لا تُقال لغيره
    return jsonb_build_object('status', case when v_check = 'too_many_groups' then 'not_allowed' else v_check end);
  end if;

  update public.group_invites i set status = 'canceled', answered_at = v_now
   where i.group_id = p_group and i.player_id = p_target and i.status = 'pending' and i.expires_at <= v_now;
  if exists (select 1 from public.group_invites i where i.group_id = p_group and i.player_id = p_target and i.status = 'pending') then
    return jsonb_build_object('status', 'already_invited');
  end if;
  if exists (select 1 from public.group_invites i where i.group_id = p_group and i.player_id = p_target and i.status = 'declined'
              and i.answered_at > v_now - make_interval(days => public.group_limit(p_limits, 'declineWaitDays')))
     or (select count(*) from public.group_invites i where i.group_id = p_group and i.player_id = p_target and i.status = 'declined')
        >= public.group_limit(p_limits, 'declinesMax')
     or (select count(*) from public.group_invites i where i.player_id = p_target and i.status = 'pending' and i.expires_at > v_now)
        >= public.group_limit(p_limits, 'pendingInvites') then
    return jsonb_build_object('status', 'not_allowed');
  end if;

  insert into public.group_invites (group_id, player_id, inviter_id, created_at, expires_at)
  values (p_group, p_target, p_actor, v_now, v_now + make_interval(days => public.group_limit(p_limits, 'inviteDays')))
  returning id into v_invite;
  insert into public.group_events (group_id, kind, actor_id, target_id) values (p_group, 'invited', p_actor, p_target);
  return jsonb_build_object('status', 'invited', 'invite_id', v_invite);
end $function$;

DO $do$
DECLARE
  f regprocedure;
BEGIN
  FOREACH f IN ARRAY ARRAY['public.group_check_add(bigint, integer, integer)', 'public.group_invite(bigint, integer, integer, jsonb)']::regprocedure[]
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f);
  END LOOP;
  IF current_setting('matin.before_45') IS DISTINCT FROM (
    SELECT coalesce(md5(string_agg(pg_get_functiondef(p.oid), '|' ORDER BY p.oid::regprocedure::text)), 'none') FROM pg_proc p
     WHERE p.pronamespace = 'public'::regnamespace
       AND (p.proname LIKE 'chat\_%' OR p.proname LIKE 'support\_%' OR p.proname LIKE 'group\_%')
       AND p.proname NOT IN ('group_check_add', 'group_invite')) THEN
    RAISE EXCEPTION 'تغيّرت دالة أخرى من دوال الشات أو الدعم أو المجموعات: لم يتغير شيء';
  END IF;
END
$do$;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- التحقق (قراءة فقط): صف واحد، والمتوقع:
-- allows_anyone = true، functions = 2، functions_with_anyone = 2، unsafe_functions = 0، browser_can_run = false، server_can_run = true
WITH f AS (
  SELECT p.oid, p.prosecdef, p.proconfig, p.prosrc FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('group_check_add', 'group_invite')
)
SELECT
  (SELECT pg_get_constraintdef(c.oid) LIKE '%anyone%' FROM pg_constraint c
    WHERE c.conrelid = 'public.group_player_settings'::regclass AND c.conname = 'group_player_settings_add_check') AS allows_anyone,
  (SELECT count(*) FROM f) AS functions,
  (SELECT count(*) FROM f WHERE prosrc LIKE '%anyone%') AS functions_with_anyone,
  (SELECT count(*) FROM f WHERE prosecdef OR NOT coalesce('search_path=public, pg_temp' = ANY (proconfig), false)) AS unsafe_functions,
  (SELECT bool_or(has_function_privilege(r, f.oid, 'EXECUTE')) FROM f, unnest(ARRAY['anon', 'authenticated']) r) AS browser_can_run,
  (SELECT bool_and(has_function_privilege('service_role', oid, 'EXECUTE')) FROM f) AS server_can_run;
