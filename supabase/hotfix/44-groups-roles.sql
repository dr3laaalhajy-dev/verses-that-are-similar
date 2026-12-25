-- =============================================================================
-- 44-groups-roles.sql
--
-- لا يُشغَّل قبل المراجعة. يُشغَّل بعد 43، على matin-test أولاً، ثم على الإنتاج بموافقة.
--
-- المرحلة 3 من مجموعات متين شات: الأدوار، وإعدادات المجموعة، ورابط الدعوة، وطلبات الانضمام.
-- جدولان جديدان فارغان ودوال جديدة. لا يغيّر جدولاً موجوداً ولا دالة ولا بيانات، ولا المفتاحين 14 و 15.
-- ويقارن بصمة دوال الشات والدعم ودوال 43 قبله وبعده، ويتراجع كله إن اختلفت.
--   group_links          رابط الدعوة: بصمة الرمز (SHA-256) للبحث، ونسخة مشفّرة من الخادم ليراها المشرف ثانية.
--                        رابط واحد فعّال لكل مجموعة. عند الإيقاف أو التجديد تُمحى النسخة المشفّرة، ويموت الرابط فوراً
--   group_join_requests  طلب انضمام جاء من الرابط، حين تختار المجموعة أن يكون الدخول به بعد موافقة مشرف
-- الدخول بالرابط (إعداد join): direct وهو الأصل، أي فوراً. أو approve، أي طلب ينتظر مشرفاً.
-- ومن أُزيل من المجموعة لا يعود بالرابط فوراً أبداً: له طلب ينتظر الموافقة في الحالين.
--
-- الأفعال. كل واحدة تقفل صف المجموعة وتقرأ الدور الحالي في المعاملة نفسها:
--   group_update          الاسم والوصف والشكل واللون (القائد والمشرف)
--   group_settings_set    write: all أو admins، add: admins أو all، slow: 0 أو 10 أو 30 أو 60 ثانية (القائد والمشرف)،
--                         join: direct أو approve، أي هل يُدخل الرابط فوراً (من له حق الرابط)،
--                         edit و link: admins أو leader، أي هل للمشرفين حق التعديل، وحق الرابط والطلبات (القائد وحده)
--   group_set_role        تعيين مشرف وإنزاله (القائد وحده، وخمسة على الأكثر مع القائد)
--   group_member_mute     كتم عضو ساعة أو 8 ساعات أو يوماً أو أسبوعاً، وإلغاؤه (القائد، والمشرف للأعضاء)
--   group_unban           فك الحظر: لا يعيده إلى المجموعة، بل يسمح بدعوته أو طلبه
--   group_link_set, group_link_stop    رابط جديد (يقتل القديم)، وإيقافه
--   group_link_use        معاينة الرابط، أو الانضمام به فوراً أو بطلب. كل محاولة تُحسب، صحيحة أو خاطئة
--   group_request_answer  قبول الطلب أو رفضه. القبول يمر بـ group_add_member من 43، فلا يتجاوز الحد. ومثله الدخول الفوري
-- أجزاء داخلية: group_change_check, group_link_refuses
-- الإزالة والحظر (group_end_membership) والحذف (group_delete) ونقل القيادة (group_transfer) وتغيير live_key موجودة في 43.
--
-- ترتيب الأقفال كما في 43: اللاعب أولاً، ثم صف المجموعة. والحدود من api/_lib/groupLimits.ts في p_limits.
-- قاعدة الرابط: خاطئ، أو موقوف، أو منتهٍ، أو مجموعة محذوفة أو أوقفتها الإدارة، أو محظور منها، أو بينه وبين مشرف حظر،
-- أو رُفض طلبه قريباً: كلها جواب واحد (bad_link). الممتلئة وحدها يُقال إنها ممتلئة.
--
-- مفتاح الرابط (الصف 15) يبقى مطفأً، والخادم يرفض كل مسارات الرابط ما دام كذلك:
--   إظهار: UPDATE public.system_settings SET version_control = '{"groupInviteLinks":true}'::jsonb,  updated_at = now() WHERE id = 15;
--   إخفاء: UPDATE public.system_settings SET version_control = '{"groupInviteLinks":false}'::jsonb, updated_at = now() WHERE id = 15;
--
-- للخادم فقط (service_role): RLS بلا سياسات، ولا صلاحيات لـ anon أو authenticated، ولا إضافة إلى Realtime.
-- كل الدوال SECURITY INVOKER و search_path ثابت. يمكن تشغيله مرتين بلا ضرر. التراجع: 44-rollback.sql
-- =============================================================================

BEGIN;
SET LOCAL lock_timeout = '3s';

DO $do$
BEGIN
  IF to_regclass('public.groups') IS NULL OR to_regclass('public.group_events') IS NULL
     OR to_regprocedure('public.group_add_member(bigint, integer, integer, text, jsonb)') IS NULL
     OR to_regprocedure('public.group_end_membership(bigint, integer, integer, text)') IS NULL THEN
    RAISE EXCEPTION 'شغّل 43 أولاً: لم يتغير شيء';
  END IF;
  IF (to_regclass('public.group_links') IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM information_schema.columns
                       WHERE table_schema = 'public' AND table_name = 'group_links' AND column_name = 'token_hash'))
     OR (to_regclass('public.group_join_requests') IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM information_schema.columns
                       WHERE table_schema = 'public' AND table_name = 'group_join_requests' AND column_name = 'link_id')) THEN
    RAISE EXCEPTION 'يوجد جدول group_links أو group_join_requests لشيء آخر: لم يتغير شيء';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.system_settings s WHERE s.id = 15 AND s.version_control ? 'groupInviteLinks') THEN
    RAISE EXCEPTION 'الصف 15 في system_settings ليس مفتاح الرابط: لم يتغير شيء';
  END IF;
  PERFORM set_config('matin.before_44', (
    SELECT coalesce(md5(string_agg(pg_get_functiondef(p.oid), '|' ORDER BY p.oid::regprocedure::text)), 'none') FROM pg_proc p
     WHERE p.pronamespace = 'public'::regnamespace
       AND (p.proname LIKE 'chat\_%' OR p.proname LIKE 'support\_%' OR p.proname LIKE 'group\_%')
       AND p.proname <> ALL (ARRAY[
    'group_change_check', 'group_link_refuses', 'group_update', 'group_settings_set', 'group_set_role', 'group_member_mute',
    'group_unban', 'group_link_set', 'group_link_stop', 'group_link_use', 'group_request_answer'])), true);
END
$do$;

-- 1) الجدولان -------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.group_links (
  id           bigint      GENERATED ALWAYS AS IDENTITY,
  group_id     bigint      NOT NULL REFERENCES public.groups(id) ON DELETE CASCADE,
  token_hash   text        NOT NULL,                          -- SHA-256 لرمز عشوائي من 24 بايت
  token_sealed text,                                          -- الرمز مشفّراً بمفتاح الخادم. يُمحى عند الإيقاف
  created_by   integer     REFERENCES public.players(id) ON DELETE SET NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  expires_at   timestamptz,                                   -- فارغ: بلا انتهاء
  revoked_at   timestamptz,
  CONSTRAINT group_links_pkey PRIMARY KEY (id),
  CONSTRAINT group_links_hash_key UNIQUE (token_hash),
  CONSTRAINT group_links_hash_check CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  -- المشفّر فقط: لا يُحفظ رمز مكشوف حتى لو أخطأ الخادم
  CONSTRAINT group_links_sealed_check CHECK (
    (revoked_at IS NULL) = (token_sealed IS NOT NULL)
    AND (token_sealed IS NULL OR (char_length(token_sealed) <= 300 AND token_sealed ~ '^v[0-9]{1,3}:[A-Za-z0-9_-]{16}:[A-Za-z0-9_-]{22}:[A-Za-z0-9_-]+$')))
);
-- رابط واحد فعّال لكل مجموعة
CREATE UNIQUE INDEX IF NOT EXISTS uq_group_links_one_active ON public.group_links (group_id) WHERE revoked_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_group_links_creator ON public.group_links (created_by) WHERE created_by IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.group_join_requests (
  id          bigint      GENERATED ALWAYS AS IDENTITY,
  group_id    bigint      NOT NULL REFERENCES public.groups(id) ON DELETE CASCADE,
  player_id   integer     NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
  link_id     bigint      REFERENCES public.group_links(id) ON DELETE SET NULL,
  status      text        NOT NULL DEFAULT 'pending',
  created_at  timestamptz NOT NULL DEFAULT now(),
  expires_at  timestamptz NOT NULL,
  answered_at timestamptz,
  answered_by integer     REFERENCES public.players(id) ON DELETE SET NULL,
  CONSTRAINT group_join_requests_pkey PRIMARY KEY (id),
  CONSTRAINT group_join_requests_status_check CHECK (
    status IN ('pending', 'accepted', 'declined', 'canceled') AND (status = 'pending') = (answered_at IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_group_join_requests_one_pending ON public.group_join_requests (group_id, player_id) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS idx_group_join_requests_player  ON public.group_join_requests (player_id, status);
CREATE INDEX IF NOT EXISTS idx_group_join_requests_expires ON public.group_join_requests (expires_at);
CREATE INDEX IF NOT EXISTS idx_group_join_requests_link    ON public.group_join_requests (link_id) WHERE link_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_group_join_requests_answer  ON public.group_join_requests (answered_by) WHERE answered_by IS NOT NULL;

ALTER TABLE public.group_links         ENABLE ROW LEVEL SECURITY;  -- بلا سياسات عن قصد
ALTER TABLE public.group_join_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.group_links, public.group_join_requests FROM PUBLIC, anon, authenticated;
REVOKE ALL ON SEQUENCE public.group_links_id_seq, public.group_join_requests_id_seq FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.group_links, public.group_join_requests TO service_role;

-- 2) الأجزاء الداخلية ------------------------------------------------------------

-- هل يحق للاعب أن يغيّر المجموعة الآن؟ ok أو سبب الرفض. p_what: edit (البيانات والإعدادات)، أو link (الرابط والطلبات)،
-- أو lead (للقائد وحده)، أو staff (أي مشرف). يستدعيها من يقفل صف المجموعة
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

-- هل يُرفض هذا اللاعب بلا ذكر سبب: محظور من المجموعة، أو بينه وبين القائد أو مشرف حظر، أو حسابه موقوف أو ينتظر الحذف
CREATE OR REPLACE FUNCTION public.group_link_refuses(p_group bigint, p_player integer)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SECURITY INVOKER
 SET search_path = public, pg_temp
AS $function$
select not public.group_account_ok(p_player)
      or exists (select 1 from public.group_members m where m.group_id = p_group and m.player_id = p_player and m.status = 'banned')
      or exists (select 1 from public.group_members m
                  where m.group_id = p_group and m.status = 'active' and m.role <> 'member' and public.group_blocked(m.player_id, p_player));
$function$;

-- 3) الأفعال --------------------------------------------------------------------

-- القيمة الفارغة تعني: كما هي. الاسم والوصف يفحصهما الخادم (الطول والكلمات)، والطول مفحوص في الجدول أيضاً
CREATE OR REPLACE FUNCTION public.group_update(p_group bigint, p_actor integer, p_name text, p_description text, p_icon integer, p_color integer, p_limits jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY INVOKER
 SET search_path = public, pg_temp
AS $function$
declare
  g       public.groups;
  v_check text;
  v_name  boolean;
begin
  if p_group is null or p_actor is null then return jsonb_build_object('status', 'invalid'); end if;
  perform pg_advisory_xact_lock(43, p_actor);
  select * into g from public.groups x where x.id = p_group and x.deleted_at is null for update;
  v_check := public.group_change_check(p_group, p_actor, 'edit');
  if v_check <> 'ok' then return jsonb_build_object('status', v_check); end if;
  v_name := coalesce(p_name, g.name) <> g.name;
  if not v_name and coalesce(p_description, g.description) = g.description and coalesce(p_icon, g.icon) = g.icon and coalesce(p_color, g.color) = g.color then
    return jsonb_build_object('status', 'ok');
  end if;
  if (select count(*) from public.group_events e
       where e.actor_id = p_actor and e.kind in ('update', 'settings', 'role', 'mute') and e.created_at > clock_timestamp() - interval '1 hour')
     >= public.group_limit(p_limits, 'changesPerHour') then
    return jsonb_build_object('status', 'rate_limited');
  end if;
  update public.groups x
     set name = coalesce(p_name, x.name), description = coalesce(p_description, x.description), icon = coalesce(p_icon, x.icon), color = coalesce(p_color, x.color)
   where x.id = p_group;
  perform public.group_note(p_group, case when v_name then 'renamed' else 'edited' end, p_actor, null);
  insert into public.group_events (group_id, kind, actor_id) values (p_group, 'update', p_actor);
  return jsonb_build_object('status', 'ok');
end
$function$;

-- p_patch: المفاتيح المكتوبة في أعلى الملف فقط، وبقيمها فقط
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
       when 'slow'  then e.value in ('0'::jsonb, '10'::jsonb, '30'::jsonb, '60'::jsonb)
       else false end
  ) then return jsonb_build_object('status', 'invalid'); end if;
  perform pg_advisory_xact_lock(43, p_actor);
  select * into g from public.groups x where x.id = p_group and x.deleted_at is null for update;
  v_check := public.group_change_check(p_group, p_actor,
    case when p_patch ?| array['edit', 'link'] then 'lead' when p_patch - 'join' = '{}'::jsonb then 'link' else 'edit' end);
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

-- p_hours: 0 (إلغاء الكتم) أو 1 أو 8 أو 24 أو 168. بلا رسالة نظام: لا يُعلن الكتم للمجموعة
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

CREATE OR REPLACE FUNCTION public.group_unban(p_group bigint, p_actor integer, p_target integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY INVOKER
 SET search_path = public, pg_temp
AS $function$
declare
  v_check text;
begin
  if p_group is null or p_actor is null or p_target is null then return jsonb_build_object('status', 'invalid'); end if;
  perform 1 from public.groups x where x.id = p_group and x.deleted_at is null for update;
  v_check := public.group_change_check(p_group, p_actor, 'staff');
  if v_check <> 'ok' then return jsonb_build_object('status', v_check); end if;
  update public.group_members m set status = 'removed' where m.group_id = p_group and m.player_id = p_target and m.status = 'banned';
  if not found then return jsonb_build_object('status', 'no_member'); end if;
  insert into public.group_events (group_id, kind, actor_id, target_id) values (p_group, 'unban', p_actor, p_target);
  return jsonb_build_object('status', 'ok');
end
$function$;

-- رابط جديد، ويقتل القديم في الخطوة نفسها. p_days: 1 أو 7 أو 30، أو فارغ بلا انتهاء. الرمز يصنعه الخادم، ولا يصل إلى هنا إلا مجزّأً ومشفّراً
CREATE OR REPLACE FUNCTION public.group_link_set(p_group bigint, p_actor integer, p_hash text, p_sealed text, p_days integer, p_limits jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY INVOKER
 SET search_path = public, pg_temp
AS $function$
declare
  v_check   text;
  v_now     timestamptz;
  v_expires timestamptz;
begin
  if p_group is null or p_actor is null or p_hash is null or p_sealed is null or p_days not in (1, 7, 30) then
    return jsonb_build_object('status', 'invalid');
  end if;
  perform pg_advisory_xact_lock(43, p_actor);
  perform 1 from public.groups x where x.id = p_group and x.deleted_at is null for update;
  v_check := public.group_change_check(p_group, p_actor, 'link');
  if v_check <> 'ok' then return jsonb_build_object('status', v_check); end if;
  v_now := clock_timestamp();
  if (select count(*) from public.group_events e
       where e.actor_id = p_actor and e.kind = 'link_new' and e.created_at > v_now - interval '24 hours') >= public.group_limit(p_limits, 'linksPerDay') then
    return jsonb_build_object('status', 'rate_limited');
  end if;
  v_expires := v_now + make_interval(days => p_days);
  update public.group_links l set revoked_at = v_now, token_sealed = null where l.group_id = p_group and l.revoked_at is null;
  insert into public.group_links (group_id, token_hash, token_sealed, created_by, created_at, expires_at)
  values (p_group, p_hash, p_sealed, p_actor, v_now, v_expires);
  insert into public.group_events (group_id, kind, actor_id) values (p_group, 'link_new', p_actor);
  return jsonb_build_object('status', 'ok', 'expires_at', v_expires);
end
$function$;

CREATE OR REPLACE FUNCTION public.group_link_stop(p_group bigint, p_actor integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY INVOKER
 SET search_path = public, pg_temp
AS $function$
declare
  v_check text;
begin
  if p_group is null or p_actor is null then return jsonb_build_object('status', 'invalid'); end if;
  perform 1 from public.groups x where x.id = p_group and x.deleted_at is null for update;
  v_check := public.group_change_check(p_group, p_actor, 'link');
  -- أوقفت الإدارة المجموعة: يبقى للمشرف أن يوقف الرابط
  if v_check not in ('ok', 'suspended') then return jsonb_build_object('status', v_check); end if;
  update public.group_links l set revoked_at = clock_timestamp(), token_sealed = null where l.group_id = p_group and l.revoked_at is null;
  if found then insert into public.group_events (group_id, kind, actor_id) values (p_group, 'link_stop', p_actor); end if;
  return jsonb_build_object('status', 'ok');
end
$function$;

-- p_join: false معاينة، true انضمام: فوراً، أو بطلب ينتظر مشرفاً إن اختارت المجموعة ذلك أو كان اللاعب قد أُزيل منها
CREATE OR REPLACE FUNCTION public.group_link_use(p_player integer, p_hash text, p_join boolean, p_limits jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY INVOKER
 SET search_path = public, pg_temp
AS $function$
declare
  l         public.group_links;
  g         public.groups;
  v_now     timestamptz;
  v_members bigint;
  v_shown   jsonb;
  v_direct  boolean;
  v_result  text;
begin
  if p_player is null or p_hash is null or p_join is null then return jsonb_build_object('status', 'invalid'); end if;
  perform pg_advisory_xact_lock(43, p_player);
  v_now := clock_timestamp();
  if (select count(*) from public.group_events e
       where e.actor_id = p_player and e.kind = 'link_try' and e.created_at > v_now - interval '10 minutes') >= public.group_limit(p_limits, 'linkTries')
     or (select count(*) from public.group_events e
       where e.actor_id = p_player and e.kind = 'link_try' and e.created_at > v_now - interval '24 hours') >= public.group_limit(p_limits, 'linkTriesPerDay') then
    return jsonb_build_object('status', 'rate_limited');
  end if;
  select * into l from public.group_links x where x.token_hash = p_hash;
  insert into public.group_events (group_id, kind, actor_id) values (l.group_id, 'link_try', p_player);
  if l.id is null then return jsonb_build_object('status', 'bad_link'); end if;

  select * into g from public.groups x where x.id = l.group_id and x.deleted_at is null and x.suspended_at is null for update;
  if not found then return jsonb_build_object('status', 'bad_link'); end if;
  -- بعد القفل: قد يكون أُوقف أثناء الانتظار
  if not exists (select 1 from public.group_links x where x.id = l.id and x.revoked_at is null and coalesce(x.expires_at, 'infinity') > v_now)
     or public.group_link_refuses(g.id, p_player) then
    return jsonb_build_object('status', 'bad_link');
  end if;
  if exists (select 1 from public.group_members m where m.group_id = g.id and m.player_id = p_player and m.status = 'active') then
    return jsonb_build_object('status', 'already_member', 'group_id', g.id);
  end if;
  if exists (select 1 from public.group_join_requests r where r.group_id = g.id and r.player_id = p_player and r.status = 'declined'
              and r.answered_at > v_now - make_interval(days => public.group_limit(p_limits, 'declineWaitDays')))
     or (select count(*) from public.group_join_requests r where r.group_id = g.id and r.player_id = p_player and r.status = 'declined')
        >= public.group_limit(p_limits, 'declinesMax') then
    return jsonb_build_object('status', 'bad_link');
  end if;

  v_direct := coalesce(g.settings ->> 'join', 'direct') = 'direct'
    and not exists (select 1 from public.group_members m where m.group_id = g.id and m.player_id = p_player and m.status = 'removed');
  select count(*) into v_members from public.group_members m where m.group_id = g.id and m.status = 'active';
  v_shown := jsonb_build_object('name', g.name, 'description', g.description, 'icon', g.icon, 'color', g.color, 'members', v_members);
  if not v_direct and exists (select 1 from public.group_join_requests r where r.group_id = g.id and r.player_id = p_player and r.status = 'pending' and r.expires_at > v_now) then
    return jsonb_build_object('status', 'requested', 'group', v_shown);
  end if;
  if v_members >= public.group_limit(p_limits, 'maxMembers') then return jsonb_build_object('status', 'full'); end if;
  if not p_join then return jsonb_build_object('status', 'ok', 'group', v_shown, 'direct', v_direct); end if;

  if v_direct then
    v_result := public.group_add_member(g.id, p_player, null, 'link', p_limits);
    if v_result = 'joined' then
      -- طلب قديم من أيام الموافقة
      update public.group_join_requests r set status = 'accepted', answered_at = v_now where r.group_id = g.id and r.player_id = p_player and r.status = 'pending';
    end if;
    return jsonb_build_object('status', v_result, 'group_id', g.id);
  end if;

  if public.group_count(p_player, false) >= public.group_limit(p_limits, 'maxJoined') then return jsonb_build_object('status', 'too_many_groups'); end if;
  if (select count(*) from public.group_join_requests r where r.player_id = p_player and r.status = 'pending' and r.expires_at > v_now)
     >= public.group_limit(p_limits, 'pendingInvites') then
    return jsonb_build_object('status', 'rate_limited');
  end if;
  update public.group_join_requests r set status = 'canceled', answered_at = v_now where r.group_id = g.id and r.player_id = p_player and r.status = 'pending';
  insert into public.group_join_requests (group_id, player_id, link_id, created_at, expires_at)
  values (g.id, p_player, l.id, v_now, v_now + make_interval(days => public.group_limit(p_limits, 'inviteDays')));
  insert into public.group_events (group_id, kind, actor_id) values (g.id, 'requested', p_player);
  return jsonb_build_object('status', 'requested', 'group', v_shown);
end
$function$;

CREATE OR REPLACE FUNCTION public.group_request_answer(p_request bigint, p_actor integer, p_accept boolean, p_limits jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY INVOKER
 SET search_path = public, pg_temp
AS $function$
declare
  r        public.group_join_requests;
  v_check  text;
  v_result text;
begin
  if p_request is null or p_actor is null or p_accept is null then return jsonb_build_object('status', 'invalid'); end if;
  select * into r from public.group_join_requests x where x.id = p_request;
  if not found then return jsonb_build_object('status', 'not_found'); end if;
  perform pg_advisory_xact_lock(43, r.player_id);
  perform 1 from public.groups g where g.id = r.group_id for update;
  v_check := public.group_change_check(r.group_id, p_actor, 'link');
  if v_check <> 'ok' then return jsonb_build_object('status', v_check, 'group_id', r.group_id); end if;
  -- بعد القفل: قد يكون مشرف آخر أجاب
  select * into r from public.group_join_requests x where x.id = p_request for update;
  if not found or r.expires_at <= clock_timestamp() or r.status = 'canceled'
     or (r.status = 'accepted') <> p_accept and r.status <> 'pending' then
    return jsonb_build_object('status', 'request_gone');
  end if;
  -- الجواب نفسه مرة ثانية
  if r.status <> 'pending' then return jsonb_build_object('status', case when p_accept then 'joined' else 'declined' end, 'group_id', r.group_id, 'again', true); end if;

  if not p_accept then
    update public.group_join_requests x set status = 'declined', answered_at = clock_timestamp(), answered_by = p_actor where x.id = p_request;
    insert into public.group_events (group_id, kind, actor_id, target_id) values (r.group_id, 'request_declined', p_actor, r.player_id);
    return jsonb_build_object('status', 'declined', 'group_id', r.group_id);
  end if;
  if public.group_link_refuses(r.group_id, r.player_id) then
    update public.group_join_requests x set status = 'canceled', answered_at = clock_timestamp() where x.id = p_request;
    return jsonb_build_object('status', 'request_gone');
  end if;
  v_result := public.group_add_member(r.group_id, r.player_id, p_actor, 'request', p_limits);
  -- ممتلئة: يبقى الطلب، ويحاول المشرف لاحقاً
  if v_result in ('joined', 'already_member') then
    update public.group_join_requests x set status = 'accepted', answered_at = clock_timestamp(), answered_by = p_actor where x.id = p_request;
    return jsonb_build_object('status', 'joined', 'group_id', r.group_id);
  end if;
  -- "عنده مجموعات كثيرة" لا تُقال لغيره
  return jsonb_build_object('status', case when v_result = 'too_many_groups' then 'not_allowed' else v_result end);
end
$function$;

-- 4) الصلاحيات، ثم التأكد أن دوال الشات والدعم و 43 لم تتغير -------------------------------

DO $do$
DECLARE
  f regprocedure;
BEGIN
  FOR f IN SELECT p.oid::regprocedure FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = ANY (ARRAY[
    'group_change_check', 'group_link_refuses', 'group_update', 'group_settings_set', 'group_set_role', 'group_member_mute',
    'group_unban', 'group_link_set', 'group_link_stop', 'group_link_use', 'group_request_answer'])
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f);
  END LOOP;
  IF current_setting('matin.before_44') IS DISTINCT FROM (
    SELECT coalesce(md5(string_agg(pg_get_functiondef(p.oid), '|' ORDER BY p.oid::regprocedure::text)), 'none') FROM pg_proc p
     WHERE p.pronamespace = 'public'::regnamespace
       AND (p.proname LIKE 'chat\_%' OR p.proname LIKE 'support\_%' OR p.proname LIKE 'group\_%')
       AND p.proname <> ALL (ARRAY[
    'group_change_check', 'group_link_refuses', 'group_update', 'group_settings_set', 'group_set_role', 'group_member_mute',
    'group_unban', 'group_link_set', 'group_link_stop', 'group_link_use', 'group_request_answer'])) THEN
    RAISE EXCEPTION 'تغيّرت دالة من دوال الشات أو الدعم أو 43: لم يتغير شيء';
  END IF;
END
$do$;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- التحقق (قراءة فقط): صف واحد، والمتوقع:
-- new_tables = 2، all_rls = true، policies = 0، in_realtime = 0، one_link_index = true، functions = 11، unsafe_functions = 0،
-- functions_43 = 22، browser_can_use = false، browser_can_run = false، server_can_use = true، invite_links = false
WITH t AS (
  SELECT c.oid, c.relname, c.relrowsecurity FROM pg_class c
   WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relname IN ('group_links', 'group_join_requests')
), f AS (
  SELECT p.oid, p.prosecdef, p.proconfig FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace AND p.proname = ANY (ARRAY[
    'group_change_check', 'group_link_refuses', 'group_update', 'group_settings_set', 'group_set_role', 'group_member_mute',
    'group_unban', 'group_link_set', 'group_link_stop', 'group_link_use', 'group_request_answer'])
)
SELECT
  (SELECT count(*) FROM t) AS new_tables,
  (SELECT bool_and(relrowsecurity) FROM t) AS all_rls,
  (SELECT count(*) FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename IN (SELECT relname FROM t)) AS policies,
  (SELECT count(*) FROM pg_publication_tables p WHERE p.pubname = 'supabase_realtime' AND p.schemaname = 'public' AND p.tablename IN (SELECT relname FROM t)) AS in_realtime,
  (SELECT i.indisunique AND i.indisvalid FROM pg_index i WHERE i.indexrelid = 'public.uq_group_links_one_active'::regclass) AS one_link_index,
  (SELECT count(*) FROM f) AS functions,
  (SELECT count(*) FROM f WHERE prosecdef OR NOT coalesce('search_path=public, pg_temp' = ANY (proconfig), false)) AS unsafe_functions,
  (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'group\_%' AND p.oid NOT IN (SELECT oid FROM f)) AS functions_43,
  (SELECT bool_or(has_table_privilege(r, t.oid, 'SELECT, INSERT, UPDATE, DELETE')) FROM t, unnest(ARRAY['anon', 'authenticated']) r) AS browser_can_use,
  (SELECT bool_or(has_function_privilege(r, f.oid, 'EXECUTE')) FROM f, unnest(ARRAY['anon', 'authenticated']) r) AS browser_can_run,
  (SELECT bool_and(has_table_privilege('service_role', oid, 'INSERT')) FROM t) AND (SELECT bool_and(has_function_privilege('service_role', oid, 'EXECUTE')) FROM f) AS server_can_use,
  (SELECT version_control ->> 'groupInviteLinks' FROM public.system_settings WHERE id = 15) AS invite_links;
