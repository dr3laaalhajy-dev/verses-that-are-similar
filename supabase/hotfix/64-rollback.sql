-- =============================================================================
-- 64-rollback.sql
--
-- يتراجع عن 64-groups-second-leader.sql: يعيد الدوال الست كما هي في 43 و44 و46 حرفياً، ويحذف العلامة والدوال الثلاث الجديدة.
--
-- انتبه: كل قائد معيَّن يصبح مشرفاً، ولا يعود قائداً إلا بتعيين جديد. لا يُحذف عضو ولا رسالة.
-- الكود الجديد يعمل بعده بلا زر التعيين. يمكن تشغيله مرتين بلا ضرر.
-- =============================================================================

BEGIN;
SET LOCAL lock_timeout = '3s';

CREATE OR REPLACE FUNCTION public.group_promote_next(p_group bigint, p_actor integer)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY INVOKER
 SET search_path = public, pg_temp
AS $function$
declare
  v_next integer;
begin
  select m.player_id into v_next from public.group_members m
   where m.group_id = p_group and m.status = 'active'
   order by public.group_account_ok(m.player_id) desc, (m.role = 'admin') desc,
            case when m.role = 'admin' then m.role_since else m.joined_at end, m.player_id
   limit 1;
  if v_next is null then
    perform public.group_close(p_group, p_actor);
    return null;
  end if;
  update public.group_members m set role = 'leader', role_since = clock_timestamp() where m.group_id = p_group and m.player_id = v_next;
  perform public.group_note(p_group, 'leader', null, v_next);
  insert into public.group_events (group_id, kind, actor_id, target_id) values (p_group, 'leader', p_actor, v_next);
  return v_next;
end $function$;

CREATE OR REPLACE FUNCTION public.group_end_membership(p_group bigint, p_actor integer, p_target integer, p_how text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY INVOKER
 SET search_path = public, pg_temp
AS $function$
declare
  g      public.groups;
  a      public.group_members;
  t      public.group_members;
  v_next integer;
  v_now  timestamptz;
begin
  if p_group is null or p_actor is null or p_target is null or p_how is null or p_how not in ('left', 'removed', 'banned')
     or (p_how = 'left') <> (p_actor = p_target) then
    return jsonb_build_object('status', 'invalid');
  end if;
  select * into g from public.groups x where x.id = p_group and x.deleted_at is null for update;
  if not found then return jsonb_build_object('status', 'not_found'); end if;
  select * into a from public.group_members m where m.group_id = p_group and m.player_id = p_actor and m.status = 'active';
  if not found then return jsonb_build_object('status', 'not_found'); end if;
  if p_how <> 'left' and a.role = 'member' then return jsonb_build_object('status', 'forbidden'); end if;
  select * into t from public.group_members m where m.group_id = p_group and m.player_id = p_target;
  if not found then return jsonb_build_object('status', 'no_member'); end if;
  if t.status = p_how then return jsonb_build_object('status', 'ok'); end if;
  -- من خرج يمكن حظره، ولا يمكن إزالته
  if t.status <> 'active' and (p_how <> 'banned' or t.status = 'banned') then return jsonb_build_object('status', 'no_member'); end if;
  -- لا يتصرف مشرف في القائد ولا في مشرف آخر
  if p_how <> 'left' and a.role = 'admin' and t.role <> 'member' then return jsonb_build_object('status', 'forbidden'); end if;

  v_now := clock_timestamp();
  update public.group_members m
     set status = p_how, role = 'member', ended_at = coalesce(m.ended_at, v_now), until_seq = coalesce(m.until_seq, g.last_seq), open_until = null
   where m.group_id = p_group and m.player_id = p_target;
  update public.group_invites i set status = 'canceled', answered_at = v_now
   where i.group_id = p_group and i.status = 'pending' and (i.inviter_id = p_target or i.player_id = p_target);
  insert into public.group_events (group_id, kind, actor_id, target_id) values (p_group, p_how, p_actor, p_target);
  if t.status <> 'active' then return jsonb_build_object('status', 'ok'); end if;

  -- من خرج يعرف اسم القناة: اسم جديد للباقين
  update public.groups x set live_key = replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '') where x.id = p_group;
  -- للأعضاء "أُزيل" فقط، ولا يُقال إنه حُظر
  perform public.group_note(p_group, case when p_how = 'left' then 'left' else 'removed' end, case when p_how <> 'left' then p_actor end, p_target);
  if t.role = 'leader' then
    v_next := public.group_promote_next(p_group, p_actor);
    return jsonb_build_object('status', 'ok', 'next_leader', v_next, 'closed', v_next is null);
  end if;
  return jsonb_build_object('status', 'ok');
end $function$;

CREATE OR REPLACE FUNCTION public.group_change_check(p_group bigint, p_actor integer, p_what text)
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
  if v_role = 'member' or (v_role = 'admin' and (p_what = 'lead' or (p_what in ('edit', 'link') and g.settings ->> p_what = 'leader'))) then
    return 'forbidden';
  end if;
  if g.suspended_at is not null then return 'suspended'; end if;
  return 'ok';
end
$function$;

CREATE OR REPLACE FUNCTION public.group_set_role(p_group bigint, p_actor integer, p_target integer, p_role text, p_limits jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY INVOKER
 SET search_path = public, pg_temp
AS $function$
declare
  v_check text;
  v_role  text;
begin
  if p_group is null or p_actor is null or p_target is null or p_actor = p_target or p_role is null or p_role not in ('admin', 'member') then
    return jsonb_build_object('status', 'invalid');
  end if;
  perform pg_advisory_xact_lock(43, p_actor);
  perform 1 from public.groups x where x.id = p_group and x.deleted_at is null for update;
  v_check := public.group_change_check(p_group, p_actor, 'lead');
  if v_check <> 'ok' then return jsonb_build_object('status', v_check); end if;
  select m.role into v_role from public.group_members m where m.group_id = p_group and m.player_id = p_target and m.status = 'active';
  if not found then return jsonb_build_object('status', 'no_member'); end if;
  if v_role = p_role then return jsonb_build_object('status', 'ok'); end if;
  if p_role = 'admin' then
    if not public.group_account_ok(p_target) then return jsonb_build_object('status', 'not_allowed'); end if;
    if (select count(*) from public.group_members m where m.group_id = p_group and m.status = 'active' and m.role <> 'member')
       >= public.group_limit(p_limits, 'maxStaff') then
      return jsonb_build_object('status', 'staff_full');
    end if;
  end if;
  if (select count(*) from public.group_events e
       where e.actor_id = p_actor and e.kind in ('update', 'settings', 'role', 'mute') and e.created_at > clock_timestamp() - interval '1 hour')
     >= public.group_limit(p_limits, 'changesPerHour') then
    return jsonb_build_object('status', 'rate_limited');
  end if;
  update public.group_members m set role = p_role, role_since = clock_timestamp() where m.group_id = p_group and m.player_id = p_target;
  perform public.group_note(p_group, case when p_role = 'admin' then 'admin_on' else 'admin_off' end, p_actor, p_target);
  insert into public.group_events (group_id, kind, actor_id, target_id) values (p_group, 'role', p_actor, p_target);
  return jsonb_build_object('status', 'ok');
end
$function$;

CREATE OR REPLACE FUNCTION public.group_member_mute(p_group bigint, p_actor integer, p_target integer, p_hours integer, p_limits jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY INVOKER
 SET search_path = public, pg_temp
AS $function$
declare
  v_check text;
  v_mine  text;
  v_role  text;
  v_until timestamptz;
begin
  if p_group is null or p_actor is null or p_target is null or p_actor = p_target or p_hours is null or p_hours not in (0, 1, 8, 24, 168) then
    return jsonb_build_object('status', 'invalid');
  end if;
  perform pg_advisory_xact_lock(43, p_actor);
  perform 1 from public.groups x where x.id = p_group and x.deleted_at is null for update;
  v_check := public.group_change_check(p_group, p_actor, 'staff');
  if v_check <> 'ok' then return jsonb_build_object('status', v_check); end if;
  select m.role into v_role from public.group_members m where m.group_id = p_group and m.player_id = p_target and m.status = 'active';
  if not found then return jsonb_build_object('status', 'no_member'); end if;
  select m.role into v_mine from public.group_members m where m.group_id = p_group and m.player_id = p_actor;
  if v_mine <> 'leader' and v_role <> 'member' then return jsonb_build_object('status', 'forbidden'); end if;
  if (select count(*) from public.group_events e
       where e.actor_id = p_actor and e.kind in ('update', 'settings', 'role', 'mute') and e.created_at > clock_timestamp() - interval '1 hour')
     >= public.group_limit(p_limits, 'changesPerHour') then
    return jsonb_build_object('status', 'rate_limited');
  end if;
  v_until := case when p_hours > 0 then clock_timestamp() + make_interval(hours => p_hours) end;
  update public.group_members m set write_muted_until = v_until where m.group_id = p_group and m.player_id = p_target;
  insert into public.group_events (group_id, kind, actor_id, target_id) values (p_group, 'mute', p_actor, p_target);
  return jsonb_build_object('status', 'ok', 'until', v_until);
end
$function$;

CREATE OR REPLACE FUNCTION public.group_delete_message(p_group bigint, p_actor integer, p_seq bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY INVOKER
 SET search_path = public, pg_temp
AS $function$
declare
  g        public.groups;
  m        public.group_messages;
  v_mine   text;
  v_theirs text;
begin
  if p_group is null or p_actor is null or p_seq is null then return jsonb_build_object('status', 'invalid'); end if;
  select * into g from public.groups x where x.id = p_group and x.deleted_at is null for update;
  if not found then return jsonb_build_object('status', 'not_found'); end if;
  select x.role into v_mine from public.group_members x where x.group_id = p_group and x.player_id = p_actor and x.status = 'active';
  if not found then return jsonb_build_object('status', 'not_found'); end if;
  if g.suspended_at is not null then return jsonb_build_object('status', 'suspended'); end if;
  if not public.group_sees(p_group, p_actor, p_seq) then return jsonb_build_object('status', 'no_message'); end if;
  select * into m from public.group_messages x where x.group_id = p_group and x.seq = p_seq;

  if m.sender_id <> p_actor then
    -- من خرج من المجموعة يُعامل كعضو
    select x.role into v_theirs from public.group_members x where x.group_id = p_group and x.player_id = m.sender_id and x.status = 'active';
    if v_mine = 'member' or (v_mine = 'admin' and coalesce(v_theirs, 'member') <> 'member') then
      return jsonb_build_object('status', 'forbidden');
    end if;
  elsif m.deleted_at is null and v_mine <> 'leader' and m.created_at < clock_timestamp() - interval '1 hour' then
    return jsonb_build_object('status', 'too_late');
  end if;
  if m.deleted_at is not null then return jsonb_build_object('status', 'ok', 'changed', false); end if;

  -- النسخة أولاً. إن فشلت لا يُمحى النص، فالخطوتان معاملة واحدة
  insert into public.group_deleted_texts (group_id, seq, body) values (p_group, p_seq, m.body);
  update public.group_messages x
     set body = null, deleted_at = clock_timestamp(), deleted_by_admin = (m.sender_id <> p_actor), reply_seq = null, pinned_at = null
   where x.group_id = p_group and x.seq = p_seq;
  delete from public.group_reactions r where r.group_id = p_group and r.seq = p_seq;
  if m.sender_id <> p_actor then
    insert into public.group_events (group_id, kind, actor_id, target_id) values (p_group, 'message_delete', p_actor, m.sender_id);
  end if;
  return jsonb_build_object('status', 'ok', 'changed', true, 'by_admin', m.sender_id <> p_actor);
end
$function$;

DROP TRIGGER IF EXISTS group_members_co_leader ON public.group_members;
DROP FUNCTION IF EXISTS public.group_member_co_leader();
DROP FUNCTION IF EXISTS public.group_set_co_leader(bigint, integer, integer, boolean, jsonb);
DROP FUNCTION IF EXISTS public.group_rank(text, boolean);
ALTER TABLE public.group_members DROP COLUMN IF EXISTS co_leader;

DO $do$
DECLARE
  f regprocedure;
BEGIN
  FOR f IN SELECT p.oid::regprocedure FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = ANY (ARRAY[
    'group_promote_next', 'group_end_membership', 'group_change_check', 'group_set_role', 'group_member_mute', 'group_delete_message'])
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f);
  END LOOP;
END
$do$;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- التحقق (قراءة فقط): المتوقع left_functions = 0، left_columns = 0
SELECT
  (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND (p.prosrc LIKE '%co_leader%' OR p.proname = 'group_rank')) AS left_functions,
  (SELECT count(*) FROM information_schema.columns c WHERE c.table_schema = 'public' AND c.table_name = 'group_members' AND c.column_name = 'co_leader') AS left_columns;
