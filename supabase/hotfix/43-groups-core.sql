-- =============================================================================
-- 43-groups-core.sql
--
-- لا يُشغَّل قبل المراجعة. يُشغَّل بعد 13 و 34 إلى 41، على matin-test أولاً، ثم على الإنتاج بموافقة.
--
-- أساس مجموعات متين شات. جداول جديدة فارغة، ودوال جديدة، وصفان جديدان (14 و 15) في system_settings.
-- لا يغيّر جدولاً موجوداً ولا دالة ولا بيانات. ويقارن بصمة دوال الشات والدعم قبله وبعده، ويتراجع كله إن اختلفت.
--   groups                 المجموعة: اسمها ووصفها (نص ظاهر)، وإعداداتها، واسم قناتها السري
--   group_members          العضوية والدور. من يخرج يبقى صفّه بحالة أخرى، فيبقى المحظور محظوراً
--   group_messages         الرسائل. النص مشفّر من الخادم، ورسائل النظام بلا نص: نوع الحدث وأرقام اللاعبين
--   group_deleted_texts    نسخة مشفّرة 72 ساعة من رسالة حُذفت للجميع (لا مسار يكتب فيها قبل المرحلة 4)
--   group_invites          الدعوات. واحدة معلّقة لكل لاعب في كل مجموعة
--   group_player_settings  "من يستطيع إضافتي": ask أو friends أو nobody. بلا صف تعني ask
--   group_events           سجل الأفعال بلا أي نص: لحدود المعدل، ثم للإدارة عند بلاغ
--
-- الأفعال التي يطلبها الخادم. كل واحدة تقفل صف المجموعة وتقرأ الدور الحالي في المعاملة نفسها:
--   group_create, group_invite, group_invite_answer, group_end_membership (مغادرة أو إزالة أو حظر),
--   group_transfer, group_delete, group_send, group_list, group_claim_notifications (للمرحلة 6)
-- التنظيف وحذف الحساب:
--   group_purge_old (60 يوماً), group_purge_deleted (72 ساعة), group_repair_leaders, group_remove_player
-- أجزاء داخلية تستعملها الدوال السابقة:
--   group_add_member (المدخل الوحيد لأي انضمام), group_check_add, group_promote_next, group_close, group_note,
--   group_count, group_blocked, group_account_ok, group_limit
--
-- ترتيب الأقفال ثابت: اللاعب أولاً (الأصغر رقماً ثم الأكبر)، ثم صف المجموعة. ولا تُقفل مجموعتان معاً إلا
-- في حذف الحساب والمهمة اليومية، وبترتيب أرقامها.
-- الحدود (30 عضواً وغيرها) مكتوبة في مكان واحد: api/_lib/groupLimits.ts، ويمررها الخادم في p_limits. الحد الغائب
-- أو غير الصالح يوقف العملية بخطأ، ولا يعني "بلا حد". ومدد الحذف مكتوبة هنا، فلا يستطيع استدعاء أن يحذف أحدث منها.
--
-- حذف حساب لاعب يحذف عضويته ورسائله ودعواته. والمجموعة تبقى، وينقل group_remove_player القيادة قبله.
--
-- المفتاحان يبدآن مطفأين. والمجموعات لا تعمل أيضاً إلا إذا كانت المحادثات (الصف 12) ظاهرة:
--   إظهار: UPDATE public.system_settings SET version_control = '{"groupsVisible":true}'::jsonb,  updated_at = now() WHERE id = 14;
--   إخفاء: UPDATE public.system_settings SET version_control = '{"groupsVisible":false}'::jsonb, updated_at = now() WHERE id = 14;
--   الصف 15 (groupInviteLinks) لرابط الدعوة، ولا يقرؤه أي مسار قبل المرحلة 3.
--
-- للخادم فقط (service_role): RLS بلا سياسات، ولا صلاحيات لـ anon أو authenticated، ولا إضافة إلى Realtime.
-- كل الدوال SECURITY INVOKER و search_path ثابت. يمكن تشغيله مرتين بلا ضرر. التراجع: 43-rollback.sql
-- =============================================================================

BEGIN;
SET LOCAL lock_timeout = '3s';

DO $do$
BEGIN
  IF to_regclass('public.player_blocks') IS NULL OR to_regclass('public.chat_deleted_texts') IS NULL
     OR NOT EXISTS (SELECT 1 FROM information_schema.columns
                     WHERE table_schema = 'public' AND table_name = 'chat_members' AND column_name = 'chat_blocked') THEN
    RAISE EXCEPTION 'شغّل 13 و 34 إلى 41 أولاً: لم يتغير شيء';
  END IF;
  IF to_regclass('public.groups') IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM information_schema.columns
                      WHERE table_schema = 'public' AND table_name = 'groups' AND column_name = 'live_key') THEN
    RAISE EXCEPTION 'يوجد جدول groups لشيء آخر: لم يتغير شيء';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.system_settings s JOIN (VALUES (14, 'groupsVisible'), (15, 'groupInviteLinks')) k(id, name) ON k.id = s.id
     WHERE s.version_control IS NULL OR NOT (s.version_control ? k.name)
  ) THEN
    RAISE EXCEPTION 'الصف 14 أو 15 في system_settings مستعمل لشيء آخر: لم يتغير شيء';
  END IF;
  PERFORM set_config('matin.before_43', (
    SELECT coalesce(md5(string_agg(pg_get_functiondef(p.oid), '|' ORDER BY p.oid::regprocedure::text)), 'none') FROM pg_proc p
     WHERE p.pronamespace = 'public'::regnamespace AND (p.proname LIKE 'chat\_%' OR p.proname LIKE 'support\_%')), true);
END
$do$;

-- 1) الجداول -------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.groups (
  id              bigint      GENERATED ALWAYS AS IDENTITY,
  name            text        NOT NULL,
  description     text        NOT NULL DEFAULT '',
  icon            smallint    NOT NULL DEFAULT 1,             -- من قائمة جاهزة في التطبيق
  color           smallint    NOT NULL DEFAULT 1,
  created_by      integer     REFERENCES public.players(id) ON DELETE SET NULL,
  client_id       uuid        NOT NULL,                       -- إعادة الطلب نفسه لا تنشئ مجموعة ثانية
  last_seq        bigint      NOT NULL DEFAULT 0,
  last_message_at timestamptz NOT NULL DEFAULT now(),
  live_key        text        NOT NULL DEFAULT replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  settings        jsonb       NOT NULL DEFAULT '{}'::jsonb,   -- الغائب يعني القيمة الافتراضية
  suspended_at    timestamptz,                                -- أوقفتها الإدارة
  suspended_by    integer     REFERENCES public.admins(id) ON DELETE SET NULL,
  deleted_at      timestamptz,                                -- تختفي فوراً، وتُمحى بعد 72 ساعة
  created_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT groups_pkey PRIMARY KEY (id),
  CONSTRAINT groups_client_key UNIQUE (created_by, client_id),
  CONSTRAINT groups_live_key_key UNIQUE (live_key),
  CONSTRAINT groups_name_check CHECK (char_length(name) BETWEEN 2 AND 40 AND name = btrim(name) AND name !~ '[[:cntrl:]]'),
  CONSTRAINT groups_description_length CHECK (char_length(description) <= 300),
  CONSTRAINT groups_shape_check CHECK (icon BETWEEN 1 AND 12 AND color BETWEEN 1 AND 8),
  CONSTRAINT groups_live_key_check CHECK (live_key ~ '^[0-9a-f]{64}$'),
  CONSTRAINT groups_settings_check CHECK (jsonb_typeof(settings) = 'object' AND octet_length(settings::text) <= 1000)
);
CREATE INDEX IF NOT EXISTS idx_groups_deleted ON public.groups (deleted_at) WHERE deleted_at IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.group_members (
  group_id          bigint      NOT NULL REFERENCES public.groups(id) ON DELETE CASCADE,
  player_id         integer     NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
  role              text        NOT NULL DEFAULT 'member',
  status            text        NOT NULL DEFAULT 'active',
  joined_at         timestamptz NOT NULL DEFAULT now(),
  role_since        timestamptz NOT NULL DEFAULT now(),
  from_seq          bigint      NOT NULL DEFAULT 0,           -- يرى ما بعد هذا الرقم فقط
  until_seq         bigint,                                   -- آخر رسالة كان يحق له رؤيتها، ووقت خروجه
  ended_at          timestamptz,
  read_seq          bigint      NOT NULL DEFAULT 0,
  cleared_seq       bigint      NOT NULL DEFAULT 0,           -- "مسح المحادثة من عندي"
  write_muted_until timestamptz,                              -- كتمه مشرف: لا يكتب. يبقى لو خرج وعاد
  muted_until       timestamptz,                              -- كتم هو إشعارات المجموعة
  open_until        timestamptz,                              -- المجموعة أمامه الآن: لا إشعار
  notified_at       timestamptz,                              -- آخر إشعار وصله منها
  pinned            boolean     NOT NULL DEFAULT false,
  hidden            boolean     NOT NULL DEFAULT false,
  CONSTRAINT group_members_pkey PRIMARY KEY (group_id, player_id),
  CONSTRAINT group_members_role_check CHECK (role IN ('leader', 'admin', 'member')),
  CONSTRAINT group_members_status_check CHECK (
    (status = 'active' AND ended_at IS NULL AND until_seq IS NULL)
    OR (status IN ('left', 'removed', 'banned') AND role = 'member' AND ended_at IS NOT NULL AND until_seq IS NOT NULL)
  )
);
-- قائد واحد على الأكثر لكل مجموعة
CREATE UNIQUE INDEX IF NOT EXISTS uq_group_members_one_leader ON public.group_members (group_id) WHERE role = 'leader';
CREATE INDEX IF NOT EXISTS idx_group_members_player ON public.group_members (player_id, status);
CREATE INDEX IF NOT EXISTS idx_group_members_ended  ON public.group_members (ended_at) WHERE ended_at IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.group_messages (
  group_id         bigint      NOT NULL REFERENCES public.groups(id) ON DELETE CASCADE,
  seq              bigint      NOT NULL,
  kind             text        NOT NULL DEFAULT 'text',
  sender_id        integer     REFERENCES public.players(id) ON DELETE CASCADE,
  client_id        uuid,                                      -- إعادة الإرسال لا تكرّر الرسالة
  body             text,
  event            text,                                      -- لرسائل النظام: ماذا حدث، ومن فعله، وعلى من
  actor_id         integer     REFERENCES public.players(id) ON DELETE SET NULL,
  target_id        integer     REFERENCES public.players(id) ON DELETE SET NULL,
  reply_seq        bigint,
  deleted_at       timestamptz,                               -- حُذفت للجميع: بلا نص
  deleted_by_admin boolean     NOT NULL DEFAULT false,
  pinned_at        timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT group_messages_pkey PRIMARY KEY (group_id, seq),
  CONSTRAINT group_messages_client_key UNIQUE (sender_id, client_id),
  CONSTRAINT group_messages_reply_check CHECK (reply_seq IS NULL OR (reply_seq > 0 AND reply_seq < seq)),
  CONSTRAINT group_messages_kind_check CHECK (
    (kind = 'system' AND sender_id IS NULL AND client_id IS NULL AND body IS NULL AND event IS NOT NULL AND event ~ '^[a-z_]{3,30}$')
    OR (kind IN ('text', 'poll', 'challenge') AND sender_id IS NOT NULL AND client_id IS NOT NULL
        AND event IS NULL AND actor_id IS NULL AND target_id IS NULL AND (body IS NULL) = (deleted_at IS NOT NULL))
  ),
  -- المشفّر فقط، بصيغة chat_send في 39: لا يُحفظ نص مكشوف حتى لو أخطأ الخادم
  CONSTRAINT group_messages_body_sealed CHECK (
    body IS NULL OR (char_length(body) <= 5500 AND body ~ '^v[0-9]{1,3}:[A-Za-z0-9_-]{16}:[A-Za-z0-9_-]{22}:[A-Za-z0-9_-]+$'))
);
-- لحساب معدل اللاعب ومعدل المجموعة، وللحذف بعد 60 يوماً
CREATE INDEX IF NOT EXISTS idx_group_messages_sender  ON public.group_messages (sender_id, created_at) WHERE sender_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_group_messages_group   ON public.group_messages (group_id, created_at);
CREATE INDEX IF NOT EXISTS idx_group_messages_created ON public.group_messages (created_at);
-- لحذف الحساب
CREATE INDEX IF NOT EXISTS idx_group_messages_actor   ON public.group_messages (actor_id) WHERE actor_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_group_messages_target  ON public.group_messages (target_id) WHERE target_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.group_deleted_texts (
  group_id   bigint      NOT NULL,
  seq        bigint      NOT NULL,
  body       text        NOT NULL,
  deleted_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT group_deleted_texts_pkey PRIMARY KEY (group_id, seq),
  CONSTRAINT group_deleted_texts_message_fkey FOREIGN KEY (group_id, seq)
    REFERENCES public.group_messages (group_id, seq) ON DELETE CASCADE,
  CONSTRAINT group_deleted_texts_body_sealed CHECK (
    char_length(body) <= 5500 AND body ~ '^v[0-9]{1,3}:[A-Za-z0-9_-]{16}:[A-Za-z0-9_-]{22}:[A-Za-z0-9_-]+$')
);
CREATE INDEX IF NOT EXISTS idx_group_deleted_texts_deleted ON public.group_deleted_texts (deleted_at);

CREATE TABLE IF NOT EXISTS public.group_invites (
  id          bigint      GENERATED ALWAYS AS IDENTITY,
  group_id    bigint      NOT NULL REFERENCES public.groups(id) ON DELETE CASCADE,
  player_id   integer     NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,   -- المدعو
  inviter_id  integer     NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
  status      text        NOT NULL DEFAULT 'pending',
  created_at  timestamptz NOT NULL DEFAULT now(),
  expires_at  timestamptz NOT NULL,
  answered_at timestamptz,
  CONSTRAINT group_invites_pkey PRIMARY KEY (id),
  CONSTRAINT group_invites_not_self CHECK (player_id <> inviter_id),
  CONSTRAINT group_invites_status_check CHECK (
    status IN ('pending', 'accepted', 'declined', 'canceled') AND (status = 'pending') = (answered_at IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_group_invites_one_pending ON public.group_invites (group_id, player_id) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS idx_group_invites_player  ON public.group_invites (player_id, status);
CREATE INDEX IF NOT EXISTS idx_group_invites_inviter ON public.group_invites (inviter_id, created_at);
CREATE INDEX IF NOT EXISTS idx_group_invites_created ON public.group_invites (created_at);

CREATE TABLE IF NOT EXISTS public.group_player_settings (
  player_id   integer     NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
  who_can_add text        NOT NULL DEFAULT 'ask',
  updated_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT group_player_settings_pkey PRIMARY KEY (player_id),
  CONSTRAINT group_player_settings_add_check CHECK (who_can_add IN ('ask', 'friends', 'nobody'))
);

-- يبقى الصف بعد محو المجموعة أو حذف الحساب، بلا رقمه
CREATE TABLE IF NOT EXISTS public.group_events (
  id         bigint      GENERATED ALWAYS AS IDENTITY,
  group_id   bigint      REFERENCES public.groups(id) ON DELETE SET NULL,
  kind       text        NOT NULL,
  actor_id   integer     REFERENCES public.players(id) ON DELETE SET NULL,
  target_id  integer     REFERENCES public.players(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT group_events_pkey PRIMARY KEY (id),
  CONSTRAINT group_events_kind_check CHECK (kind ~ '^[a-z_]{3,30}$')
);
CREATE INDEX IF NOT EXISTS idx_group_events_actor   ON public.group_events (actor_id, kind, created_at);
CREATE INDEX IF NOT EXISTS idx_group_events_target  ON public.group_events (target_id) WHERE target_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_group_events_group   ON public.group_events (group_id, created_at);
CREATE INDEX IF NOT EXISTS idx_group_events_created ON public.group_events (created_at);

ALTER TABLE public.groups                ENABLE ROW LEVEL SECURITY;  -- كلها بلا سياسات عن قصد
ALTER TABLE public.group_members         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.group_messages        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.group_deleted_texts   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.group_invites         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.group_player_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.group_events          ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.groups, public.group_members, public.group_messages, public.group_deleted_texts, public.group_invites,
  public.group_player_settings, public.group_events FROM PUBLIC, anon, authenticated;
REVOKE ALL ON SEQUENCE public.groups_id_seq, public.group_invites_id_seq, public.group_events_id_seq FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.groups, public.group_members, public.group_messages, public.group_deleted_texts,
  public.group_invites, public.group_player_settings, public.group_events TO service_role;

-- 2) الأجزاء الداخلية ------------------------------------------------------------

-- حد من api/_lib/groupLimits.ts. الغائب أو غير الصالح يوقف العملية
CREATE OR REPLACE FUNCTION public.group_limit(p_limits jsonb, p_name text)
 RETURNS integer
 LANGUAGE plpgsql
 IMMUTABLE
 SECURITY INVOKER
 SET search_path = public, pg_temp
AS $function$
declare
  v integer := (p_limits ->> p_name)::integer;
begin
  if v is null or v < 1 or v > (case when p_name = 'maxMembers' then 100 else 1000 end) then
    raise exception 'group_limit: %', p_name;
  end if;
  return v;
end $function$;

-- حظر من الملف في أي اتجاه
CREATE OR REPLACE FUNCTION public.group_blocked(p_a integer, p_b integer)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SECURITY INVOKER
 SET search_path = public, pg_temp
AS $function$
  select exists (select 1 from public.player_blocks b
                  where (b.blocker_id = p_a and b.blocked_id = p_b) or (b.blocker_id = p_b and b.blocked_id = p_a));
$function$;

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

-- عدد مجموعات اللاعب القائمة: التي يقودها، أو كلها
CREATE OR REPLACE FUNCTION public.group_count(p_player integer, p_owned boolean)
 RETURNS integer
 LANGUAGE sql
 STABLE
 SECURITY INVOKER
 SET search_path = public, pg_temp
AS $function$
  select count(*)::integer
    from public.group_members m join public.groups g on g.id = m.group_id
   where m.player_id = p_player and m.status = 'active' and g.deleted_at is null and (not p_owned or m.role = 'leader');
$function$;

-- رسالة نظام. يستدعيها من يقفل صف المجموعة
CREATE OR REPLACE FUNCTION public.group_note(p_group bigint, p_event text, p_actor integer, p_target integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY INVOKER
 SET search_path = public, pg_temp
AS $function$
declare
  v_seq bigint;
  v_now timestamptz := clock_timestamp();
begin
  update public.groups g set last_seq = g.last_seq + 1, last_message_at = v_now where g.id = p_group returning g.last_seq into strict v_seq;
  insert into public.group_messages (group_id, seq, kind, event, actor_id, target_id, created_at)
  values (p_group, v_seq, 'system', p_event, p_actor, p_target, v_now);
end $function$;

-- حذف ناعم. يستدعيها من يقفل صف المجموعة
CREATE OR REPLACE FUNCTION public.group_close(p_group bigint, p_actor integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY INVOKER
 SET search_path = public, pg_temp
AS $function$
begin
  update public.groups g
     set deleted_at = clock_timestamp(), live_key = replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')
   where g.id = p_group and g.deleted_at is null;
  update public.group_invites i set status = 'canceled', answered_at = clock_timestamp() where i.group_id = p_group and i.status = 'pending';
  insert into public.group_events (group_id, kind, actor_id) values (p_group, 'close', p_actor);
end $function$;

-- لمجموعة بلا قائد: أقدم مشرف، ثم أقدم عضو، ثم الأصغر رقماً. الحساب الموقوف أو الذي ينتظر الحذف آخر من يُختار.
-- ولا أحد: تُحذف المجموعة وتعود فارغة. يستدعيها من يقفل صف المجموعة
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

-- هل يحق لـ p_actor أن يضيف p_target الآن؟ ok أو سبب الرفض. تُفحص عند الدعوة، ومرة ثانية عند قبولها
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
  if not exists (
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

-- المدخل الوحيد لأي انضمام. لا يفحص من أذن به: ذلك على من يستدعيه. p_via: add أو invite (وفي 44: link و request)
CREATE OR REPLACE FUNCTION public.group_add_member(p_group bigint, p_player integer, p_actor integer, p_via text, p_limits jsonb)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY INVOKER
 SET search_path = public, pg_temp
AS $function$
declare
  g        public.groups;
  v_status text;
begin
  perform pg_advisory_xact_lock(43, p_player);
  select * into g from public.groups x where x.id = p_group and x.deleted_at is null for update;
  if not found then return 'not_found'; end if;
  if g.suspended_at is not null then return 'suspended'; end if;
  select m.status into v_status from public.group_members m where m.group_id = p_group and m.player_id = p_player;
  if v_status = 'active' then return 'already_member'; end if;
  if v_status = 'banned' then return 'not_allowed'; end if;
  if (select count(*) from public.group_members m where m.group_id = p_group and m.status = 'active') >= public.group_limit(p_limits, 'maxMembers') then
    return 'full';
  end if;
  if public.group_count(p_player, false) >= public.group_limit(p_limits, 'maxJoined') then return 'too_many_groups'; end if;

  -- من عاد يبدأ من عودته: لا يرى ما فاته، ويبقى كتم المشرف له كما كان
  insert into public.group_members (group_id, player_id, from_seq, read_seq, joined_at, role_since)
  values (p_group, p_player, g.last_seq, g.last_seq, clock_timestamp(), clock_timestamp())
  on conflict (group_id, player_id) do update
     set role = 'member', status = 'active', joined_at = excluded.joined_at, role_since = excluded.role_since,
         from_seq = excluded.from_seq, read_seq = excluded.read_seq, cleared_seq = 0, until_seq = null, ended_at = null,
         muted_until = null, open_until = null, notified_at = null, pinned = false, hidden = false;
  perform public.group_note(p_group, case when p_via = 'add' then 'added' else 'joined' end, case when p_via = 'add' then p_actor end, p_player);
  insert into public.group_events (group_id, kind, actor_id, target_id) values (p_group, p_via, p_actor, p_player);
  return 'joined';
end $function$;

-- 3) أفعال اللاعبين --------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.group_create(
  p_player integer, p_client_id uuid, p_name text, p_description text, p_icon integer, p_color integer, p_limits jsonb
)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY INVOKER
 SET search_path = public, pg_temp
AS $function$
declare
  v_group bigint;
  v_now   timestamptz;
begin
  if p_player is null or p_client_id is null or p_name is null then
    return jsonb_build_object('status', 'invalid');
  end if;
  -- طلبات اللاعب نفسه واحداً بعد الآخر: طلبان معاً لا يتجاوزان حداً
  perform pg_advisory_xact_lock(43, p_player);
  select g.id into v_group from public.groups g where g.created_by = p_player and g.client_id = p_client_id;
  if found then return jsonb_build_object('status', 'duplicate', 'group_id', v_group); end if;

  v_now := clock_timestamp();
  if exists (select 1 from public.players p where p.id = p_player
              and p."createdAt" > v_now - make_interval(hours => public.group_limit(p_limits, 'accountHours'))) then
    return jsonb_build_object('status', 'too_new');
  end if;
  if public.group_count(p_player, true) >= public.group_limit(p_limits, 'maxOwned') then
    return jsonb_build_object('status', 'owns_max');
  end if;
  if public.group_count(p_player, false) >= public.group_limit(p_limits, 'maxJoined') then
    return jsonb_build_object('status', 'too_many_groups');
  end if;
  -- من السجل لا من الجدول: مجموعة أُنشئت ثم حُذفت تُحسب
  if (select count(*) from public.group_events e
       where e.actor_id = p_player and e.kind = 'create' and e.created_at > v_now - interval '24 hours') >= public.group_limit(p_limits, 'createsPerDay') then
    return jsonb_build_object('status', 'rate_limited');
  end if;

  insert into public.groups (name, description, icon, color, created_by, client_id)
  values (p_name, coalesce(p_description, ''), p_icon, p_color, p_player, p_client_id)
  returning id into v_group;
  insert into public.group_members (group_id, player_id, role, read_seq) values (v_group, p_player, 'leader', 1);
  perform public.group_note(v_group, 'created', p_player, null);
  insert into public.group_events (group_id, kind, actor_id) values (v_group, 'create', p_player);
  return jsonb_build_object('status', 'created', 'group_id', v_group);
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
  if v_who = 'friends' and v_past is null then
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

CREATE OR REPLACE FUNCTION public.group_invite_answer(p_invite bigint, p_player integer, p_accept boolean, p_limits jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY INVOKER
 SET search_path = public, pg_temp
AS $function$
declare
  i        public.group_invites;
  v_result text;
begin
  if p_invite is null or p_player is null or p_accept is null then return jsonb_build_object('status', 'invalid'); end if;
  perform pg_advisory_xact_lock(43, p_player);
  select * into i from public.group_invites x where x.id = p_invite and x.player_id = p_player;
  if not found then return jsonb_build_object('status', 'not_found'); end if;
  perform 1 from public.groups g where g.id = i.group_id for update;
  -- بعد القفل: قد يكون تغيّر أثناء الانتظار
  select * into i from public.group_invites x where x.id = p_invite for update;
  if not found then return jsonb_build_object('status', 'not_found'); end if;
  -- الجواب نفسه مرة ثانية
  if i.status = 'accepted' and p_accept and exists (
    select 1 from public.group_members m where m.group_id = i.group_id and m.player_id = p_player and m.status = 'active'
  ) then return jsonb_build_object('status', 'joined', 'group_id', i.group_id); end if;
  if i.status = 'declined' and not p_accept then return jsonb_build_object('status', 'declined'); end if;
  if i.status <> 'pending' or i.expires_at <= clock_timestamp() then return jsonb_build_object('status', 'not_found'); end if;

  if not p_accept then
    update public.group_invites x set status = 'declined', answered_at = clock_timestamp() where x.id = p_invite;
    insert into public.group_events (group_id, kind, actor_id, target_id) values (i.group_id, 'declined', p_player, i.inviter_id);
    return jsonb_build_object('status', 'declined');
  end if;

  v_result := public.group_check_add(i.group_id, i.inviter_id, p_player);
  -- إيقاف الإدارة قد ينتهي: تبقى الدعوة
  if v_result = 'suspended' then return jsonb_build_object('status', 'suspended'); end if;
  if v_result <> 'ok' then
    update public.group_invites x set status = 'canceled', answered_at = clock_timestamp() where x.id = p_invite;
    return jsonb_build_object('status', 'gone');
  end if;
  v_result := public.group_add_member(i.group_id, p_player, i.inviter_id, 'invite', p_limits);
  -- ممتلئة، أو عنده 20 مجموعة: تبقى الدعوة، ويحاول لاحقاً
  if v_result in ('joined', 'already_member') then
    update public.group_invites x set status = 'accepted', answered_at = clock_timestamp() where x.id = p_invite;
    return jsonb_build_object('status', 'joined', 'group_id', i.group_id);
  end if;
  return jsonb_build_object('status', v_result);
end $function$;

-- p_how: left (اللاعب نفسه)، أو removed أو banned (من القائد، أو من مشرف على عضو)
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

CREATE OR REPLACE FUNCTION public.group_transfer(p_group bigint, p_actor integer, p_target integer, p_limits jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY INVOKER
 SET search_path = public, pg_temp
AS $function$
declare
  g        public.groups;
  v_role   text;
  v_admins integer;
begin
  if p_group is null or p_actor is null or p_target is null or p_actor = p_target then return jsonb_build_object('status', 'invalid'); end if;
  perform pg_advisory_xact_lock(43, p_target);
  select * into g from public.groups x where x.id = p_group and x.deleted_at is null for update;
  if not found then return jsonb_build_object('status', 'not_found'); end if;
  select m.role into v_role from public.group_members m where m.group_id = p_group and m.player_id = p_actor and m.status = 'active';
  if not found then return jsonb_build_object('status', 'not_found'); end if;
  if v_role <> 'leader' then return jsonb_build_object('status', 'forbidden'); end if;
  if g.suspended_at is not null then return jsonb_build_object('status', 'suspended'); end if;
  if not exists (select 1 from public.group_members m where m.group_id = p_group and m.player_id = p_target and m.status = 'active') then
    return jsonb_build_object('status', 'no_member');
  end if;
  if not public.group_account_ok(p_target) or public.group_count(p_target, true) >= public.group_limit(p_limits, 'maxOwned') then
    return jsonb_build_object('status', 'not_allowed');
  end if;
  -- القائد السابق يصبح مشرفاً، أو عضواً إن اكتمل العدد
  select count(*) into v_admins from public.group_members m
   where m.group_id = p_group and m.status = 'active' and m.role = 'admin' and m.player_id <> p_target;
  update public.group_members m
     set role = case when v_admins + 2 <= public.group_limit(p_limits, 'maxStaff') then 'admin' else 'member' end, role_since = clock_timestamp()
   where m.group_id = p_group and m.player_id = p_actor;
  update public.group_members m set role = 'leader', role_since = clock_timestamp() where m.group_id = p_group and m.player_id = p_target;
  perform public.group_note(p_group, 'leader', p_actor, p_target);
  insert into public.group_events (group_id, kind, actor_id, target_id) values (p_group, 'leader', p_actor, p_target);
  return jsonb_build_object('status', 'ok');
end $function$;

CREATE OR REPLACE FUNCTION public.group_delete(p_group bigint, p_actor integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY INVOKER
 SET search_path = public, pg_temp
AS $function$
declare
  v_role text;
begin
  perform 1 from public.groups x where x.id = p_group and x.deleted_at is null for update;
  if not found then return jsonb_build_object('status', 'not_found'); end if;
  select m.role into v_role from public.group_members m where m.group_id = p_group and m.player_id = p_actor and m.status = 'active';
  if not found then return jsonb_build_object('status', 'not_found'); end if;
  if v_role <> 'leader' then return jsonb_build_object('status', 'forbidden'); end if;
  perform public.group_close(p_group, p_actor);
  return jsonb_build_object('status', 'ok');
end $function$;

-- الطريق الوحيد لحفظ رسالة لاعب. p_body مشفّر من الخادم، والطول الأصلي (1000 حرف) يفحصه الخادم قبل التشفير
CREATE OR REPLACE FUNCTION public.group_send(p_group bigint, p_sender integer, p_client_id uuid, p_body text, p_limits jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY INVOKER
 SET search_path = public, pg_temp
AS $function$
declare
  g      public.groups;
  me     public.group_members;
  m      public.group_messages;
  v_now  timestamptz;
  v_slow integer;
begin
  if p_group is null or p_sender is null or p_client_id is null or p_body is null or char_length(p_body) > 5500
     or p_body !~ '^v[0-9]{1,3}:[A-Za-z0-9_-]{16}:[A-Za-z0-9_-]{22}:[A-Za-z0-9_-]+$' then
    return jsonb_build_object('status', 'invalid');
  end if;
  perform pg_advisory_xact_lock(43, p_sender);
  select * into g from public.groups x where x.id = p_group and x.deleted_at is null for update;
  if not found then return jsonb_build_object('status', 'not_found'); end if;
  select * into me from public.group_members x where x.group_id = p_group and x.player_id = p_sender and x.status = 'active';
  if not found then return jsonb_build_object('status', 'not_found'); end if;

  select * into m from public.group_messages x where x.sender_id = p_sender and x.client_id = p_client_id;
  if found then
    if m.group_id <> p_group then return jsonb_build_object('status', 'invalid'); end if;
    return jsonb_build_object('status', 'duplicate', 'seq', m.seq, 'body', m.body, 'created_at', m.created_at);
  end if;

  v_now := clock_timestamp();
  if g.suspended_at is not null then return jsonb_build_object('status', 'suspended'); end if;
  if me.write_muted_until > v_now then return jsonb_build_object('status', 'muted', 'until', me.write_muted_until); end if;
  if me.role = 'member' then
    if coalesce(g.settings ->> 'write', 'all') = 'admins' then return jsonb_build_object('status', 'admins_only'); end if;
    v_slow := coalesce((g.settings ->> 'slow')::integer, 0);
    if v_slow > 0 and exists (
      select 1 from public.group_messages x
       where x.sender_id = p_sender and x.group_id = p_group and x.created_at > v_now - make_interval(secs => v_slow)
    ) then return jsonb_build_object('status', 'slow_mode'); end if;
  end if;
  if (select count(*) from public.group_messages x
       where x.sender_id = p_sender and x.created_at > v_now - interval '1 minute') >= public.group_limit(p_limits, 'messagesPerMinute')
     or (select count(*) from public.group_messages x
       where x.sender_id = p_sender and x.created_at > v_now - interval '1 hour') >= public.group_limit(p_limits, 'messagesPerHour')
     or (select count(*) from public.group_messages x
       where x.group_id = p_group and x.kind <> 'system' and x.created_at > v_now - interval '1 minute') >= public.group_limit(p_limits, 'groupMessagesPerMinute') then
    return jsonb_build_object('status', 'rate_limited');
  end if;

  update public.groups x set last_seq = x.last_seq + 1, last_message_at = v_now where x.id = p_group returning x.* into g;
  insert into public.group_messages (group_id, seq, sender_id, client_id, body, created_at)
  values (p_group, g.last_seq, p_sender, p_client_id, p_body, v_now);
  return jsonb_build_object('status', 'sent', 'seq', g.last_seq, 'body', p_body, 'created_at', v_now);
end $function$;

-- مجموعات اللاعب، ومعها آخر رسالة يراها، وغير المقروء (حتى 99، بلا رسائل النظام ومن حظرهم)
CREATE OR REPLACE FUNCTION public.group_list(p_player integer, p_since timestamptz)
 RETURNS TABLE (
   group_id bigint, name text, icon smallint, color smallint, suspended boolean, role text, members bigint,
   pinned boolean, hidden boolean, muted_until timestamptz, active_at timestamptz, unread bigint,
   seq bigint, kind text, sender_id integer, body text, event text, actor_id integer, target_id integer,
   deleted boolean, created_at timestamptz
 )
 LANGUAGE sql
 STABLE
 SECURITY INVOKER
 SET search_path = public, pg_temp
AS $function$
  select g.id, g.name, g.icon, g.color, g.suspended_at is not null, me.role,
         (select count(*) from public.group_members x where x.group_id = g.id and x.status = 'active'),
         me.pinned, me.hidden, me.muted_until, coalesce(last.created_at, g.last_message_at),
         (select count(*) from (
            select 1 from public.group_messages u
             where u.group_id = g.id and u.seq > greatest(me.read_seq, me.cleared_seq, me.from_seq) and u.created_at >= p_since
               and u.kind <> 'system' and u.sender_id <> p_player and u.deleted_at is null
               and not exists (select 1 from public.player_blocks b where b.blocker_id = p_player and b.blocked_id = u.sender_id)
             limit 99) few),
         last.seq, last.kind, last.sender_id, last.body, last.event, last.actor_id, last.target_id, last.deleted_at is not null, last.created_at
    from public.group_members me
    join public.groups g on g.id = me.group_id and g.deleted_at is null
    left join lateral (
      select m.* from public.group_messages m
       where m.group_id = g.id and m.seq > greatest(me.cleared_seq, me.from_seq) and m.created_at >= p_since
         and not exists (select 1 from public.player_blocks b where b.blocker_id = p_player and b.blocked_id = m.sender_id)
       order by m.seq desc
       limit 1
    ) last on true
   where me.player_id = p_player and me.status = 'active'
   order by 11 desc;
$function$;

-- من يصله إشعار هذه الرسالة الآن، ويسجّل الوقت لهم في الخطوة نفسها. p_reply_to: صاحب الرسالة المردود عليها
CREATE OR REPLACE FUNCTION public.group_claim_notifications(p_group bigint, p_sender integer, p_reply_to integer)
 RETURNS SETOF integer
 LANGUAGE plpgsql
 SECURITY INVOKER
 SET search_path = public, pg_temp
AS $function$
declare
  v_now timestamptz;
begin
  perform 1 from public.groups g where g.id = p_group and g.deleted_at is null and g.suspended_at is null for update;
  if not found then return; end if;
  v_now := clock_timestamp();
  return query
  update public.group_members m set notified_at = v_now
   where m.group_id = p_group and m.status = 'active' and m.player_id <> p_sender and not m.hidden
     and coalesce(m.muted_until, '-infinity') <= v_now and coalesce(m.open_until, '-infinity') <= v_now
     and coalesce(m.notified_at, '-infinity') <= v_now - case when m.player_id = p_reply_to then interval '1 minute' else interval '5 minutes' end
     and public.group_account_ok(m.player_id)
     and not exists (select 1 from public.player_blocks b where b.blocker_id = m.player_id and b.blocked_id = p_sender)
     and not exists (select 1 from public.chat_members me join public.chat_members other
                         on other.conversation_id = me.conversation_id and other.player_id = p_sender
                      where me.player_id = m.player_id and me.chat_blocked)
  returning m.player_id;
end $function$;

-- 4) التنظيف وحذف الحساب ----------------------------------------------------------

CREATE OR REPLACE FUNCTION public.group_purge_old(p_limit integer)
 RETURNS integer
 LANGUAGE sql
 VOLATILE
 SECURITY INVOKER
 SET search_path = public, pg_temp
AS $function$
  with old as (
    select m.group_id, m.seq from public.group_messages m
     where m.created_at < now() - interval '60 days'
     order by m.created_at
     limit least(greatest(coalesce(p_limit, 0), 0), 5000)
       for update skip locked
  ), gone as (
    delete from public.group_messages m using old where m.group_id = old.group_id and m.seq = old.seq returning 1
  )
  select count(*)::integer from gone;
$function$;

CREATE OR REPLACE FUNCTION public.group_purge_deleted(p_limit integer)
 RETURNS integer
 LANGUAGE sql
 VOLATILE
 SECURITY INVOKER
 SET search_path = public, pg_temp
AS $function$
  with old as (
    select g.id from public.groups g
     where g.deleted_at < now() - interval '72 hours'
     order by g.id
     limit least(greatest(coalesce(p_limit, 0), 0), 100)
       for update skip locked
  ), gone as (
    delete from public.groups g using old where g.id = old.id returning 1
  )
  select count(*)::integer from gone;
$function$;

-- مجموعة قائمة بلا قائد (فشلت خطوة في حذف حساب). p_group فارغ: كل المجموعات، حتى 200 في المرة
CREATE OR REPLACE FUNCTION public.group_repair_leaders(p_group bigint)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY INVOKER
 SET search_path = public, pg_temp
AS $function$
declare
  v_id    bigint;
  v_count integer := 0;
begin
  for v_id in
    select g.id from public.groups g
     where g.deleted_at is null and (p_group is null or g.id = p_group)
       and not exists (select 1 from public.group_members m where m.group_id = g.id and m.role = 'leader')
     order by g.id limit 200 for update skip locked
  loop
    -- قد يكون تغيّر قبل القفل
    if not exists (select 1 from public.group_members m where m.group_id = v_id and m.role = 'leader') then
      perform public.group_promote_next(v_id, null);
      v_count := v_count + 1;
    end if;
  end loop;
  return v_count;
end $function$;

-- قبل حذف حساب اللاعب: يغادر كل مجموعاته، فتنتقل القيادة أو تُحذف المجموعة. تعيد عدد المجموعات
CREATE OR REPLACE FUNCTION public.group_remove_player(p_player integer)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY INVOKER
 SET search_path = public, pg_temp
AS $function$
declare
  v_id    bigint;
  v_count integer := 0;
begin
  perform pg_advisory_xact_lock(43, p_player);
  for v_id in
    select m.group_id from public.group_members m join public.groups g on g.id = m.group_id
     where m.player_id = p_player and m.status = 'active' and g.deleted_at is null
     order by m.group_id
  loop
    perform public.group_end_membership(v_id, p_player, p_player, 'left');
    v_count := v_count + 1;
  end loop;
  return v_count;
end $function$;

-- 5) الصلاحيات والمفتاحان، ثم التأكد أن دوال الشات والدعم لم تتغير -----------------------

DO $do$
DECLARE
  f regprocedure;
BEGIN
  FOR f IN SELECT p.oid::regprocedure FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = ANY (ARRAY[
    'group_limit', 'group_blocked', 'group_account_ok', 'group_count', 'group_note', 'group_close', 'group_promote_next', 'group_check_add',
    'group_add_member', 'group_create', 'group_invite', 'group_invite_answer', 'group_end_membership', 'group_transfer', 'group_delete',
    'group_send', 'group_list', 'group_claim_notifications', 'group_purge_old', 'group_purge_deleted', 'group_repair_leaders', 'group_remove_player'])
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f);
  END LOOP;
END
$do$;

INSERT INTO public.system_settings (id, version_control)
VALUES (14, '{"groupsVisible":false}'::jsonb), (15, '{"groupInviteLinks":false}'::jsonb)
ON CONFLICT (id) DO NOTHING;

DO $do$
BEGIN
  IF current_setting('matin.before_43') IS DISTINCT FROM (
    SELECT coalesce(md5(string_agg(pg_get_functiondef(p.oid), '|' ORDER BY p.oid::regprocedure::text)), 'none') FROM pg_proc p
     WHERE p.pronamespace = 'public'::regnamespace AND (p.proname LIKE 'chat\_%' OR p.proname LIKE 'support\_%')) THEN
    RAISE EXCEPTION 'تغيّرت دالة من دوال الشات أو الدعم: لم يتغير شيء';
  END IF;
END
$do$;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- التحقق (قراءة فقط): صف واحد، والمتوقع:
-- new_tables = 7، all_rls = true، policies = 0، in_realtime = 0، one_leader_index = true، functions = 22، unsafe_functions = 0،
-- browser_can_use = false، browser_can_run = false، server_can_use = true، groups_visible = false، invite_links = false
WITH t AS (
  SELECT c.oid, c.relname, c.relrowsecurity FROM pg_class c
   WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relname IN
     ('groups', 'group_members', 'group_messages', 'group_deleted_texts', 'group_invites', 'group_player_settings', 'group_events')
), f AS (
  SELECT p.oid, p.prosecdef, p.proconfig FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace AND p.proname = ANY (ARRAY[
    'group_limit', 'group_blocked', 'group_account_ok', 'group_count', 'group_note', 'group_close', 'group_promote_next', 'group_check_add',
    'group_add_member', 'group_create', 'group_invite', 'group_invite_answer', 'group_end_membership', 'group_transfer', 'group_delete',
    'group_send', 'group_list', 'group_claim_notifications', 'group_purge_old', 'group_purge_deleted', 'group_repair_leaders', 'group_remove_player'])
)
SELECT
  (SELECT count(*) FROM t) AS new_tables,
  (SELECT bool_and(relrowsecurity) FROM t) AS all_rls,
  (SELECT count(*) FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename IN (SELECT relname FROM t)) AS policies,
  (SELECT count(*) FROM pg_publication_tables p WHERE p.pubname = 'supabase_realtime' AND p.schemaname = 'public' AND p.tablename IN (SELECT relname FROM t)) AS in_realtime,
  (SELECT i.indisunique AND i.indisvalid FROM pg_index i WHERE i.indexrelid = 'public.uq_group_members_one_leader'::regclass) AS one_leader_index,
  (SELECT count(*) FROM f) AS functions,
  (SELECT count(*) FROM f WHERE prosecdef OR NOT coalesce('search_path=public, pg_temp' = ANY (proconfig), false)) AS unsafe_functions,
  (SELECT bool_or(has_table_privilege(r, t.oid, 'SELECT, INSERT, UPDATE, DELETE')) FROM t, unnest(ARRAY['anon', 'authenticated']) r) AS browser_can_use,
  (SELECT bool_or(has_function_privilege(r, f.oid, 'EXECUTE')) FROM f, unnest(ARRAY['anon', 'authenticated']) r) AS browser_can_run,
  (SELECT bool_and(has_table_privilege('service_role', oid, 'INSERT')) FROM t) AND (SELECT bool_and(has_function_privilege('service_role', oid, 'EXECUTE')) FROM f) AS server_can_use,
  (SELECT version_control ->> 'groupsVisible' FROM public.system_settings WHERE id = 14) AS groups_visible,
  (SELECT version_control ->> 'groupInviteLinks' FROM public.system_settings WHERE id = 15) AS invite_links;
