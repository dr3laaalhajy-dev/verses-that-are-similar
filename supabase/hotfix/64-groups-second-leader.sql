-- =============================================================================
-- 64-groups-second-leader.sql
--
-- لا يُشغَّل قبل المراجعة. يُشغَّل بعد 64-check.sql، على matin-test أولاً، ثم على الإنتاج بموافقة.
--
-- قائد معيَّن في مجموعات متين شات. القائد الأول (منشئ المجموعة، أو من انتقلت إليه) يعيّن قائداً آخر ويسحب القيادة منه، ويبقى هو قائداً.
--   group_members.co_leader   العلامة. الدور في القاعدة يبقى admin، فكل ما يُسمح للمشرف يُسمح له بلا تغيير.
--                             وتُمحى العلامة وحدها (group_member_co_leader) متى لم يعد مشرفاً: أُنزل، أو خرج، أو صار القائد الأول
--   group_set_co_leader       التعيين والسحب، للقائد الأول وحده. بعد السحب يبقى مشرفاً
--   group_rank                القائد الأول 3، المعيَّن 2، المشرف 1، العضو 0. لا يتصرف أحد فيمن هو مثله أو فوقه
--
-- القائد المعيَّن: يعيّن المشرفين وينزلهم ويزيلهم، ويغيّر كل الإعدادات، ويحذف أي رسالة. ولا يزيل القائد الأول ولا ينزله ولا يمنعه من الكتابة،
-- ولا يعيّن قائداً، ولا ينقل القيادة، ولا يحذف المجموعة (group_transfer و group_delete كما هما: للقائد الأول وحده).
-- وإن غادر القائد الأول بلا اختيار انتقلت القيادة إلى القائد المعيَّن الأقدم قبل المشرفين.
-- القادة والمشرفون معاً خمسة على الأكثر كما كان (maxStaff).
--
-- ست دوال موجودة تتغير في هذه القاعدة وحدها، والباقي فيها كما كان حرفياً:
--   group_promote_next, group_end_membership, group_change_check,
--   group_set_role, group_member_mute, group_delete_message
-- لا يتغير دور أحد عند التشغيل: لا يوجد قائد معيَّن حتى يعيّنه القائد. ولا يغيّر أي دالة أخرى في public، ويتأكد من ذلك.
-- الكود المنشور قبل هذا الملف يعمل بعده، والكود الجديد يعمل قبله بلا زر التعيين.
--
-- للخادم فقط (service_role). يمكن تشغيله مرتين بلا ضرر. التراجع: 64-rollback.sql
-- إن شُغّل 43 أو 44 أو 46 مرة أخرى بعده فشغّل 64 بعده: هي تعيد الدوال القديمة.
-- =============================================================================

BEGIN;
SET LOCAL lock_timeout = '3s';

DO $do$
DECLARE
  f record;
BEGIN
  IF to_regclass('public.group_members') IS NULL OR to_regprocedure('public.group_delete_message(bigint, integer, bigint)') IS NULL THEN
    RAISE EXCEPTION 'شغّل 43 و44 و46 أولاً: لم يتغير شيء';
  END IF;
  -- أول تشغيل: الدوال كما تركتها ملفاتها، فلا يضيع تعديل لا نعرفه
  FOR f IN SELECT * FROM (VALUES
    ('group_promote_next', '0c72c5f2bda4642a06aa6530a1b02b95'),
    ('group_end_membership', 'f04e0dc0888ff5100d552db89f5a7135'),
    ('group_change_check', '94777a649dce43a0dcfd05c08798e5d1'),
    ('group_set_role', '4722905e8517111e83d913f5b42e7b45'),
    ('group_member_mute', 'b690c0f1274b1bbf45db874e3a9133f0'),
    ('group_delete_message', 'b2dba946a7c5dcc72aec011c865a941b')) AS v(name, body) LOOP
    IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = f.name
          AND (p.prosrc LIKE '%co_leader%' OR md5(regexp_replace(p.prosrc, '\s', '', 'g')) = f.body)) <> 1 THEN
      RAISE EXCEPTION 'الدالة % ليست كما نعرفها: لم يتغير شيء', f.name;
    END IF;
  END LOOP;
  PERFORM set_config('matin.before_64', (
    SELECT coalesce(md5(string_agg(pg_get_functiondef(p.oid), '|' ORDER BY p.oid::regprocedure::text)), 'none') FROM pg_proc p
     WHERE p.pronamespace = 'public'::regnamespace AND p.prokind IN ('f', 'p')
       AND p.proname <> ALL (ARRAY['group_rank', 'group_member_co_leader', 'group_set_co_leader',
         'group_promote_next', 'group_end_membership', 'group_change_check', 'group_set_role', 'group_member_mute', 'group_delete_message'])), true);
END
$do$;

-- 1) العلامة --------------------------------------------------------------------

ALTER TABLE public.group_members ADD COLUMN IF NOT EXISTS co_leader boolean NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION public.group_member_co_leader()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY INVOKER
 SET search_path = public, pg_temp
AS $function$
begin
  if new.role <> 'admin' or new.status <> 'active' then new.co_leader := false; end if;
  return new;
end
$function$;

DROP TRIGGER IF EXISTS group_members_co_leader ON public.group_members;
CREATE TRIGGER group_members_co_leader BEFORE INSERT OR UPDATE ON public.group_members
  FOR EACH ROW EXECUTE FUNCTION public.group_member_co_leader();

-- 2) الدرجة، والتعيين والسحب ------------------------------------------------------

CREATE OR REPLACE FUNCTION public.group_rank(p_role text, p_co_leader boolean)
 RETURNS integer
 LANGUAGE sql
 IMMUTABLE
 SECURITY INVOKER
 SET search_path = public, pg_temp
AS $function$
  select case when p_role = 'leader' then 3 when p_role = 'admin' and p_co_leader then 2 when p_role = 'admin' then 1 else 0 end;
$function$;

CREATE OR REPLACE FUNCTION public.group_set_co_leader(p_group bigint, p_actor integer, p_target integer, p_on boolean, p_limits jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY INVOKER
 SET search_path = public, pg_temp
AS $function$
declare
  g      public.groups;
  t      public.group_members;
  v_role text;
begin
  if p_group is null or p_actor is null or p_target is null or p_on is null or p_actor = p_target then
    return jsonb_build_object('status', 'invalid');
  end if;
  perform pg_advisory_xact_lock(43, p_actor);
  select * into g from public.groups x where x.id = p_group and x.deleted_at is null for update;
  if not found then return jsonb_build_object('status', 'not_found'); end if;
  select m.role into v_role from public.group_members m where m.group_id = p_group and m.player_id = p_actor and m.status = 'active';
  if not found then return jsonb_build_object('status', 'not_found'); end if;
  if v_role <> 'leader' then return jsonb_build_object('status', 'forbidden'); end if;
  if g.suspended_at is not null then return jsonb_build_object('status', 'suspended'); end if;
  select * into t from public.group_members m where m.group_id = p_group and m.player_id = p_target and m.status = 'active';
  if not found then return jsonb_build_object('status', 'no_member'); end if;
  if t.co_leader = p_on then return jsonb_build_object('status', 'ok'); end if;
  if p_on then
    if not public.group_account_ok(p_target) then return jsonb_build_object('status', 'not_allowed'); end if;
    if t.role = 'member' and (select count(*) from public.group_members m where m.group_id = p_group and m.status = 'active' and m.role <> 'member')
       >= public.group_limit(p_limits, 'maxStaff') then
      return jsonb_build_object('status', 'staff_full');
    end if;
  end if;
  if (select count(*) from public.group_events e
       where e.actor_id = p_actor and e.kind in ('update', 'settings', 'role', 'mute', 'co_leader_on', 'co_leader_off')
         and e.created_at > clock_timestamp() - interval '1 hour') >= public.group_limit(p_limits, 'changesPerHour') then
    return jsonb_build_object('status', 'rate_limited');
  end if;
  update public.group_members m set role = 'admin', co_leader = p_on, role_since = clock_timestamp() where m.group_id = p_group and m.player_id = p_target;
  perform public.group_note(p_group, case when p_on then 'co_leader_on' else 'co_leader_off' end, p_actor, p_target);
  insert into public.group_events (group_id, kind, actor_id, target_id)
  values (p_group, case when p_on then 'co_leader_on' else 'co_leader_off' end, p_actor, p_target);
  return jsonb_build_object('status', 'ok');
end
$function$;

-- 3) الدوال الست ------------------------------------------------------------------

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
   order by public.group_account_ok(m.player_id) desc, m.co_leader desc, (m.role = 'admin') desc,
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
  -- لا يتصرف أحد فيمن هو مثله أو فوقه: القائد الأول، ثم القائد المعيَّن، ثم المشرف، ثم العضو
  if p_how <> 'left' and public.group_rank(a.role, a.co_leader) <= public.group_rank(t.role, t.co_leader) then return jsonb_build_object('status', 'forbidden'); end if;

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
  v_co   boolean;
begin
  select * into g from public.groups x where x.id = p_group and x.deleted_at is null;
  if not found then return 'not_found'; end if;
  select m.role, m.co_leader into v_role, v_co from public.group_members m where m.group_id = p_group and m.player_id = p_actor and m.status = 'active';
  if not found then return 'not_found'; end if;
  if v_role = 'member' or (v_role = 'admin' and not v_co and (p_what = 'lead' or (p_what in ('edit', 'link') and g.settings ->> p_what = 'leader'))) then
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
  v_mine  integer;
  v_rank  integer;
begin
  if p_group is null or p_actor is null or p_target is null or p_actor = p_target or p_role is null or p_role not in ('admin', 'member') then
    return jsonb_build_object('status', 'invalid');
  end if;
  perform pg_advisory_xact_lock(43, p_actor);
  perform 1 from public.groups x where x.id = p_group and x.deleted_at is null for update;
  v_check := public.group_change_check(p_group, p_actor, 'lead');
  if v_check <> 'ok' then return jsonb_build_object('status', v_check); end if;
  select m.role, public.group_rank(m.role, m.co_leader) into v_role, v_rank from public.group_members m where m.group_id = p_group and m.player_id = p_target and m.status = 'active';
  if not found then return jsonb_build_object('status', 'no_member'); end if;
  select public.group_rank(m.role, m.co_leader) into v_mine from public.group_members m where m.group_id = p_group and m.player_id = p_actor;
  if v_mine <= v_rank then return jsonb_build_object('status', 'forbidden'); end if;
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
  v_mine  integer;
  v_role  integer;
  v_until timestamptz;
begin
  if p_group is null or p_actor is null or p_target is null or p_actor = p_target or p_hours is null or p_hours not in (0, 1, 8, 24, 168) then
    return jsonb_build_object('status', 'invalid');
  end if;
  perform pg_advisory_xact_lock(43, p_actor);
  perform 1 from public.groups x where x.id = p_group and x.deleted_at is null for update;
  v_check := public.group_change_check(p_group, p_actor, 'staff');
  if v_check <> 'ok' then return jsonb_build_object('status', v_check); end if;
  select public.group_rank(m.role, m.co_leader) into v_role from public.group_members m where m.group_id = p_group and m.player_id = p_target and m.status = 'active';
  if not found then return jsonb_build_object('status', 'no_member'); end if;
  select public.group_rank(m.role, m.co_leader) into v_mine from public.group_members m where m.group_id = p_group and m.player_id = p_actor;
  if v_mine <= v_role then return jsonb_build_object('status', 'forbidden'); end if;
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
  v_co     boolean;
begin
  if p_group is null or p_actor is null or p_seq is null then return jsonb_build_object('status', 'invalid'); end if;
  select * into g from public.groups x where x.id = p_group and x.deleted_at is null for update;
  if not found then return jsonb_build_object('status', 'not_found'); end if;
  select x.role, x.co_leader into v_mine, v_co from public.group_members x where x.group_id = p_group and x.player_id = p_actor and x.status = 'active';
  if not found then return jsonb_build_object('status', 'not_found'); end if;
  if g.suspended_at is not null then return jsonb_build_object('status', 'suspended'); end if;
  if not public.group_sees(p_group, p_actor, p_seq) then return jsonb_build_object('status', 'no_message'); end if;
  select * into m from public.group_messages x where x.group_id = p_group and x.seq = p_seq;

  if m.sender_id <> p_actor then
    -- من خرج من المجموعة يُعامل كعضو
    select x.role into v_theirs from public.group_members x where x.group_id = p_group and x.player_id = m.sender_id and x.status = 'active';
    if v_mine = 'member' or (v_mine = 'admin' and not v_co and coalesce(v_theirs, 'member') <> 'member') then
      return jsonb_build_object('status', 'forbidden');
    end if;
  elsif m.deleted_at is null and v_mine <> 'leader' and not v_co and m.created_at < clock_timestamp() - interval '1 hour' then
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

-- 4) الصلاحيات، ثم التأكد أن باقي الدوال لم يتغير -------------------------------------

DO $do$
DECLARE
  f regprocedure;
BEGIN
  FOR f IN SELECT p.oid::regprocedure FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = ANY (ARRAY[
    'group_rank', 'group_member_co_leader', 'group_set_co_leader', 'group_promote_next', 'group_end_membership', 'group_change_check', 'group_set_role', 'group_member_mute', 'group_delete_message'])
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f);
  END LOOP;
  IF current_setting('matin.before_64') IS DISTINCT FROM (
    SELECT coalesce(md5(string_agg(pg_get_functiondef(p.oid), '|' ORDER BY p.oid::regprocedure::text)), 'none') FROM pg_proc p
     WHERE p.pronamespace = 'public'::regnamespace AND p.prokind IN ('f', 'p')
       AND p.proname <> ALL (ARRAY['group_rank', 'group_member_co_leader', 'group_set_co_leader',
         'group_promote_next', 'group_end_membership', 'group_change_check', 'group_set_role', 'group_member_mute', 'group_delete_message'])) THEN
    RAISE EXCEPTION 'تغيّرت دالة أخرى: لم يتغير شيء';
  END IF;
END
$do$;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- التحقق (قراءة فقط): صف واحد، والمتوقع:
-- new_column = true، trigger_on = true، changed_functions = 6، new_functions = 3، unsafe_functions = 0، browser_can_run = false، server_can_run = true،
-- one_leader_index = true، co_leaders = 0 (عند أول تشغيل)
WITH f AS (
  SELECT p.oid, p.proname, p.prosrc, p.prosecdef, p.proconfig FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace AND p.proname = ANY (ARRAY[
    'group_rank', 'group_member_co_leader', 'group_set_co_leader', 'group_promote_next', 'group_end_membership', 'group_change_check', 'group_set_role', 'group_member_mute', 'group_delete_message'])
)
SELECT
  EXISTS (SELECT 1 FROM information_schema.columns c WHERE c.table_schema = 'public' AND c.table_name = 'group_members' AND c.column_name = 'co_leader') AS new_column,
  EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = 'public.group_members'::regclass AND t.tgname = 'group_members_co_leader' AND t.tgenabled = 'O') AS trigger_on,
  (SELECT count(*) FROM f WHERE prosrc LIKE '%co_leader%' AND proname = ANY (ARRAY['group_promote_next', 'group_end_membership', 'group_change_check', 'group_set_role', 'group_member_mute', 'group_delete_message'])) AS changed_functions,
  (SELECT count(*) FROM f WHERE proname IN ('group_rank', 'group_member_co_leader', 'group_set_co_leader')) AS new_functions,
  (SELECT count(*) FROM f WHERE prosecdef OR NOT coalesce('search_path=public, pg_temp' = ANY (proconfig), false)) AS unsafe_functions,
  (SELECT bool_or(has_function_privilege(r, f.oid, 'EXECUTE')) FROM f, unnest(ARRAY['anon', 'authenticated']) r) AS browser_can_run,
  (SELECT bool_and(has_function_privilege('service_role', oid, 'EXECUTE')) FROM f) AS server_can_run,
  (SELECT i.indisunique AND i.indisvalid FROM pg_index i WHERE i.indexrelid = 'public.uq_group_members_one_leader'::regclass) AS one_leader_index,
  (SELECT count(*) FROM public.group_members WHERE co_leader) AS co_leaders;
