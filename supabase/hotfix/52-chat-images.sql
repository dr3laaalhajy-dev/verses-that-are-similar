-- =============================================================================
-- 52-chat-images.sql
--
-- لا يُشغَّل قبل المراجعة. يُشغَّل بعد 34 إلى 41 و43 إلى 50، على matin-test أولاً، ثم على الإنتاج بموافقة.
-- لا يحتاج 51، ويعمل قبله أو بعده.
--
-- قاعدة صور متين شات (docs/chat-images-design.md). الصور نفسها في Backblaze B2، ولا تُحفظ هنا بايتات ولا نص ولا مفتاح.
-- رقم الصورة داخل نص الرسالة المشفّر، فلا يتغير جدول الرسائل ولا chat_send ولا group_send.
--
-- جدولان:
--   chat_images         صف لكل ملف في B2. live: صورة رسالة، واسم ملفها live/<id>. evidence: نسخة بلاغ، واسمها evidence/<id>
--   chat_image_usage    عدّاد اليوم (بتوقيت GMT) لكل لاعب: صور أرسلها، وتنزيلات. اللاعب 0 يعني التطبيق كله
-- عمود واحد في جدول موجود:
--   chat_members.images_off    "لا أستقبل صوراً من هذا الصديق". في صف من اختاره. الأصل false: لا يتغير شيء عند أحد
--
-- الدوال:
--   chat_image_begin        قبل الرفع: تفحص من يحق له الإرسال والحدود، وتحجز رقم الصورة. الطلب نفسه مرة ثانية لا يُحسب ثانية
--   chat_image_count_read   قبل كل تنزيل من B2: تعدّه، أو ترفضه عند بلوغ حد اليوم
--   chat_set_images         تشغيل خيار الصديق وإطفاؤه
--   chat_image_keep         عند البلاغ: تحجز نسخة الدليل، وتمنع حذف الأصل حتى تُنسخ (أسبوعاً على الأكثر)
--   chat_image_kept         نُسخ الملف: تحفظ رقم نسخته وتترك الأصل للحذف
--   chat_images_take        المهمة اليومية: الملفات التي لم يعد لها سبب. يحذفها الخادم من B2 ثم يحذف صفوفها
--   chat_image_limit        جزء داخلي: حد من p_limits. الغائب أو غير الصالح يوقف العملية بخطأ، ولا يعني "بلا حد"
--
-- ما يكتبه الخادم مباشرة في chat_images، بلا دالة: رقم النسخة وطول الجزأين بعد الرفع، و started_at = null إن فشل الرفع
-- (لتعمل إعادة المحاولة فوراً)، و dropped = true إن رُفضت الرسالة، وحذف الصف بعد حذف ملفه.
--
-- لا ربط (foreign key) في chat_images بالرسائل ولا باللاعبين، عن قصد: لو حُذف الصف مع الرسالة لضاع اسم الملف وبقي في B2.
-- تُعرف رسالة الصورة برقم المرسل ورقم الطلب من جهازه (sender_id, client_id)، وهو فريد في جدولي الرسائل.
-- مدد الحذف (60 يوماً و72 ساعة) مكتوبة هنا كما في 37 و43، فلا يستطيع استدعاء أن يحذف أحدث منها. وباقي الحدود من الخادم في p_limits.
--
-- الميزة مخفية: الصف 16 الجديد في system_settings يبدأ مطفأً، والصور لا تعمل أيضاً إلا إذا كانت المحادثات (الصف 12) ظاهرة:
--   إظهار: UPDATE public.system_settings SET version_control = '{"chatImagesVisible":true}'::jsonb,  updated_at = now() WHERE id = 16;
--   إخفاء: UPDATE public.system_settings SET version_control = '{"chatImagesVisible":false}'::jsonb, updated_at = now() WHERE id = 16;
--
-- ليس هنا: سببا البلاغ الجديدان وإيقاف الصور عن لاعب (المرحلة 6)، وتغيير إعداد الصور في المجموعة (المرحلة 7). حتى ذلك
-- لا إعداد باسم images في أي مجموعة، فترفض chat_image_begin صور المجموعات كلها.
--
-- لا يغيّر أي دالة سابقة في public، ويتأكد من ذلك. ولا يحذف صفاً.
-- للخادم فقط (service_role): RLS بلا سياسات، ولا صلاحيات لـ anon أو authenticated، ولا إضافة إلى Realtime.
-- كل الدوال SECURITY INVOKER و search_path ثابت. يمكن تشغيله مرتين بلا ضرر. التراجع: 52-rollback.sql
-- =============================================================================

BEGIN;
SET LOCAL lock_timeout = '3s';

DO $do$
BEGIN
  IF to_regclass('public.chat_deleted_texts') IS NULL OR to_regprocedure('public.chat_set_block(integer, integer, boolean)') IS NULL
     OR NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'chat_members' AND column_name = 'muted_until')
     OR NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'player_reports' AND column_name = 'chat_body') THEN
    RAISE EXCEPTION 'شغّل 34 إلى 41 أولاً: لم يتغير شيء';
  END IF;
  IF to_regclass('public.groups') IS NULL OR to_regprocedure('public.group_send(bigint, integer, uuid, text, jsonb)') IS NULL THEN
    RAISE EXCEPTION 'شغّل 43 أولاً: لم يتغير شيء';
  END IF;
  IF to_regprocedure('public.group_change_check(bigint, integer, text)') IS NULL THEN
    RAISE EXCEPTION 'شغّل 44 أولاً: لم يتغير شيء';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint c
                  WHERE c.conrelid = to_regclass('public.group_player_settings') AND c.conname = 'group_player_settings_add_check'
                    AND pg_get_constraintdef(c.oid) LIKE '%anyone%') THEN
    RAISE EXCEPTION 'شغّل 45 أولاً: لم يتغير شيء';
  END IF;
  IF to_regprocedure('public.group_delete_message(bigint, integer, bigint)') IS NULL THEN
    RAISE EXCEPTION 'شغّل 46 أولاً: لم يتغير شيء';
  END IF;
  IF to_regclass('public.group_report_messages') IS NULL OR to_regprocedure('public.group_purge_reports()') IS NULL THEN
    RAISE EXCEPTION 'شغّل 47 أولاً: لم يتغير شيء';
  END IF;
  IF to_regclass('public.notifications') IS NULL
     OR has_table_privilege('anon', 'public.notifications', 'SELECT, INSERT, UPDATE, DELETE')
     OR has_table_privilege('authenticated', 'public.notifications', 'SELECT, INSERT, UPDATE, DELETE') THEN
    RAISE EXCEPTION 'شغّل 48 أولاً: لم يتغير شيء';
  END IF;
  IF to_regclass('public.group_polls') IS NULL OR to_regprocedure('public.group_purge_polls_cards()') IS NULL THEN
    RAISE EXCEPTION 'شغّل 49 أولاً: لم يتغير شيء';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'group_player_settings' AND column_name = 'notify') THEN
    RAISE EXCEPTION 'شغّل 50 أولاً: لم يتغير شيء';
  END IF;
  IF EXISTS (
    SELECT 1 FROM (VALUES ('chat_images', 'hold_until'), ('chat_image_usage', 'read_bytes')) t(tab, col)
     WHERE to_regclass('public.' || t.tab) IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM information_schema.columns c
                        WHERE c.table_schema = 'public' AND c.table_name = t.tab AND c.column_name = t.col)
  ) OR EXISTS (
    SELECT 1 FROM information_schema.columns c
     WHERE c.table_schema = 'public' AND c.table_name = 'chat_members' AND c.column_name = 'images_off' AND c.data_type <> 'boolean'
  ) THEN
    RAISE EXCEPTION 'يوجد جدول أو عمود بأحد أسماء هذا الملف لشيء آخر: لم يتغير شيء';
  END IF;
  IF EXISTS (SELECT 1 FROM public.system_settings s WHERE s.id = 16 AND (s.version_control IS NULL OR NOT (s.version_control ? 'chatImagesVisible'))) THEN
    RAISE EXCEPTION 'الصف 16 في system_settings مستعمل لشيء آخر: لم يتغير شيء';
  END IF;
  -- بصمة كل دالة سابقة في public، لا دوال الشات وحدها
  PERFORM set_config('matin.before_52', (
    SELECT coalesce(md5(string_agg(pg_get_functiondef(p.oid), '|' ORDER BY p.oid::regprocedure::text)), 'none') FROM pg_proc p
     WHERE p.pronamespace = 'public'::regnamespace AND p.prokind IN ('f', 'p')
       AND p.proname <> ALL (ARRAY['chat_image_limit', 'chat_image_begin', 'chat_image_count_read', 'chat_set_images',
    'chat_image_keep', 'chat_image_kept', 'chat_images_take'])), true);
END
$do$;

-- 1) الجدولان والعمود -------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.chat_images (
  id           uuid        NOT NULL DEFAULT gen_random_uuid(),   -- واسم الملف في B2 بعد live/ أو evidence/
  kind         text        NOT NULL DEFAULT 'live',
  sender_id    integer     NOT NULL,                             -- صاحب الصورة. لازم لفتحها، فلا يُفرَّغ. بلا ربط
  client_id    uuid,                                             -- رقم الطلب من جهازه، وهو نفسه رقم رسالته
  friend_id    integer,                                          -- إلى صديق،
  group_id     bigint,                                           -- أو إلى مجموعة
  source_id    uuid,                                             -- لنسخة البلاغ: رقم الصورة الأصلي، ولا تُفتح إلا به
  report_kind  text,                                             -- chat: player_reports، group: group_reports
  report_id    uuid,
  version_id   text,                                             -- رقم النسخة في B2. فارغ: لم يكتمل الرفع أو النسخ
  thumb_bytes  integer,                                          -- طول الجزء المصغّر في الملف، ثم الكامل
  full_bytes   integer,
  created_at   timestamptz NOT NULL DEFAULT now(),
  started_at   timestamptz,                                      -- بداية آخر محاولة رفع. فارغ: انتهت بفشل
  hold_until   timestamptz,                                      -- لا تُحذف قبله: تُنسخ الآن إلى بلاغ
  dropped      boolean     NOT NULL DEFAULT false,               -- للحذف من B2. لا رجوع عنه
  delete_tries integer     NOT NULL DEFAULT 0,
  taken_at     timestamptz,                                      -- آخر محاولة حذف
  CONSTRAINT chat_images_pkey PRIMARY KEY (id),
  CONSTRAINT chat_images_kind_check CHECK (
    (kind = 'live' AND client_id IS NOT NULL AND (friend_id IS NULL) <> (group_id IS NULL)
      AND source_id IS NULL AND report_kind IS NULL AND report_id IS NULL)
    OR (kind = 'evidence' AND client_id IS NULL AND friend_id IS NULL AND group_id IS NULL
      AND source_id IS NOT NULL AND report_kind IS NOT NULL AND report_kind IN ('chat', 'group') AND report_id IS NOT NULL)
  ),
  CONSTRAINT chat_images_file_check CHECK (
    (version_id IS NULL OR (char_length(version_id) BETWEEN 1 AND 200 AND thumb_bytes IS NOT NULL AND full_bytes IS NOT NULL))
    AND (thumb_bytes IS NULL OR thumb_bytes BETWEEN 1 AND 100000) AND (full_bytes IS NULL OR full_bytes BETWEEN 1 AND 1000000)
  ),
  CONSTRAINT chat_images_tries_check CHECK (delete_tries >= 0)
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_chat_images_client ON public.chat_images (sender_id, client_id) WHERE kind = 'live';
CREATE UNIQUE INDEX IF NOT EXISTS uq_chat_images_report ON public.chat_images (report_kind, report_id) WHERE kind = 'evidence';
CREATE INDEX IF NOT EXISTS idx_chat_images_sender ON public.chat_images (sender_id, created_at) WHERE kind = 'live';
CREATE INDEX IF NOT EXISTS idx_chat_images_group  ON public.chat_images (group_id, created_at) WHERE group_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_chat_images_source ON public.chat_images (source_id) WHERE source_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.chat_image_usage (
  day        date    NOT NULL,                                   -- بتوقيت GMT، كسقوف B2
  player_id  integer NOT NULL,                                   -- 0: التطبيق كله. بلا ربط
  sent       integer NOT NULL DEFAULT 0,
  reads      integer NOT NULL DEFAULT 0,
  read_bytes bigint  NOT NULL DEFAULT 0,
  CONSTRAINT chat_image_usage_pkey PRIMARY KEY (day, player_id),
  CONSTRAINT chat_image_usage_check CHECK (player_id >= 0 AND sent >= 0 AND reads >= 0 AND read_bytes >= 0)
);

ALTER TABLE public.chat_members ADD COLUMN IF NOT EXISTS images_off boolean NOT NULL DEFAULT false;

ALTER TABLE public.chat_images      ENABLE ROW LEVEL SECURITY;  -- بلا سياسات عن قصد
ALTER TABLE public.chat_image_usage ENABLE ROW LEVEL SECURITY;  -- بلا سياسات عن قصد
REVOKE ALL ON public.chat_images, public.chat_image_usage FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.chat_images, public.chat_image_usage TO service_role;

-- 2) الدوال ----------------------------------------------------------------------

-- group_limit من 43 تقف عند 1000، وسقف التنزيل بالبايت أكبر منها
CREATE OR REPLACE FUNCTION public.chat_image_limit(p_limits jsonb, p_name text)
 RETURNS bigint
 LANGUAGE plpgsql
 IMMUTABLE
 SECURITY INVOKER
 SET search_path = public, pg_temp
AS $function$
declare
  v bigint := (p_limits ->> p_name)::bigint;
begin
  if v is null or v < 1 or v > 10000000000 then
    raise exception 'chat_image_limit: %', p_name;
  end if;
  return v;
end
$function$;

-- p_friend أو p_group، واحد منهما. الجواب ok ومعه id: ارفع الآن بهذا الاسم.
-- sent: الرسالة محفوظة من قبل. busy: محاولة سابقة للطلب نفسه ما زالت تعمل، أو صورته تُحذف.
-- الصداقة والحظر والكتم والمعدل يحسمها chat_send و group_send بعد الرفع. الفحص هنا يمنع رفعاً نعرف أنه سيُرفض.
-- من حظره صديقه في الشات يأخذ الجواب المعتاد: لا يُقال له هنا شيء
CREATE OR REPLACE FUNCTION public.chat_image_begin(p_sender integer, p_friend integer, p_group bigint, p_client_id uuid, p_limits jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY INVOKER
 SET search_path = public, pg_temp
AS $function$
declare
  i        public.chat_images;
  g        public.groups;
  me       public.group_members;
  v_all    public.chat_image_usage;
  v_mine   public.chat_image_usage;
  v_now    timestamptz;
  v_day    date;
  v_images text;
begin
  if p_sender is null or p_sender < 1 or p_client_id is null or (p_friend is null) = (p_group is null) or p_friend = p_sender then
    return jsonb_build_object('status', 'invalid');
  end if;
  -- طلبات اللاعب نفسه واحداً بعد الآخر
  perform pg_advisory_xact_lock(52, p_sender);

  if exists (select 1 from public.chat_messages m where m.sender_id = p_sender and m.client_id = p_client_id)
     or exists (select 1 from public.group_messages m where m.sender_id = p_sender and m.client_id = p_client_id) then
    return jsonb_build_object('status', 'sent');
  end if;

  if p_friend is not null then
    if exists (select 1 from public.player_blocks b where b.blocker_id = p_sender and b.blocked_id = p_friend)
       or exists (
         select 1 from public.chat_members m join public.chat_conversations k on k.id = m.conversation_id
          where m.player_id = p_sender and m.chat_blocked
            and k.player_low = least(p_sender, p_friend) and k.player_high = greatest(p_sender, p_friend)
       ) then
      return jsonb_build_object('status', 'blocked_by_me');
    end if;
    if exists (select 1 from public.player_blocks b where b.blocker_id = p_friend and b.blocked_id = p_sender)
       or not exists (
         select 1 from public.friendships f
          where f.status = 'ACCEPTED'
            and ((f.user_id::text = p_sender::text and f.friend_id::text = p_friend::text)
              or (f.user_id::text = p_friend::text and f.friend_id::text = p_sender::text))
       ) then
      return jsonb_build_object('status', 'not_friends');
    end if;
    if exists (
      select 1 from public.chat_members m join public.chat_conversations k on k.id = m.conversation_id
       where m.player_id = p_friend and m.images_off
         and k.player_low = least(p_sender, p_friend) and k.player_high = greatest(p_sender, p_friend)
    ) then
      return jsonb_build_object('status', 'images_off');
    end if;
  else
    -- القفل يجعل صور المجموعة واحدة بعد الأخرى، فلا يتجاوز عضوان معاً حدها اليومي
    select * into g from public.groups x where x.id = p_group and x.deleted_at is null for update;
    if not found then return jsonb_build_object('status', 'not_found'); end if;
    select * into me from public.group_members x where x.group_id = p_group and x.player_id = p_sender and x.status = 'active';
    if not found then return jsonb_build_object('status', 'not_found'); end if;
    if g.suspended_at is not null then return jsonb_build_object('status', 'suspended'); end if;
    if me.write_muted_until > clock_timestamp() then return jsonb_build_object('status', 'muted', 'until', me.write_muted_until); end if;
    if me.role = 'member' and coalesce(g.settings ->> 'write', 'all') = 'admins' then return jsonb_build_object('status', 'admins_only'); end if;
    -- بلا إعداد: لا أحد، حتى يفتحها القائد
    v_images := coalesce(g.settings ->> 'images', 'none');
    if v_images not in ('admins', 'all') then return jsonb_build_object('status', 'images_closed'); end if;
    if v_images = 'admins' and me.role = 'member' then return jsonb_build_object('status', 'images_admins'); end if;
  end if;

  v_now := clock_timestamp();
  -- محاولة ثانية للصورة نفسها: الرقم نفسه، ولا تُحسب من الحدود
  select * into i from public.chat_images x where x.kind = 'live' and x.sender_id = p_sender and x.client_id = p_client_id for update;
  if found then
    if i.friend_id is distinct from p_friend or i.group_id is distinct from p_group then return jsonb_build_object('status', 'invalid'); end if;
    if i.dropped or i.started_at > v_now - interval '60 seconds' then return jsonb_build_object('status', 'busy'); end if;
    update public.chat_images x set started_at = v_now where x.id = i.id;
    return jsonb_build_object('status', 'ok', 'id', i.id);
  end if;

  if exists (select 1 from public.players p where p.id = p_sender
              and p."createdAt" > v_now - make_interval(hours => public.chat_image_limit(p_limits, 'accountHours')::integer)) then
    return jsonb_build_object('status', 'too_new');
  end if;
  if (select count(*) from public.chat_images x where x.kind = 'live' and x.sender_id = p_sender and x.created_at > v_now - interval '1 minute')
       >= public.chat_image_limit(p_limits, 'perMinute')
     or (select count(*) from public.chat_images x where x.kind = 'live' and x.sender_id = p_sender and x.created_at > v_now - interval '1 hour')
       >= public.chat_image_limit(p_limits, 'perHour') then
    return jsonb_build_object('status', 'rate_limited');
  end if;
  if p_group is not null and (select count(*) from public.chat_images x where x.group_id = p_group and x.created_at > v_now - interval '24 hours')
       >= public.chat_image_limit(p_limits, 'groupPerDay') then
    return jsonb_build_object('status', 'group_full');
  end if;

  -- صف التطبيق يُقفل أولاً دائماً، ثم صف اللاعب، هنا وفي chat_image_count_read: لا ينتظر أحدهما الآخر إلى الأبد
  v_day := (v_now at time zone 'UTC')::date;
  insert into public.chat_image_usage (day, player_id) values (v_day, 0) on conflict do nothing;
  select * into strict v_all from public.chat_image_usage u where u.day = v_day and u.player_id = 0 for update;
  insert into public.chat_image_usage (day, player_id) values (v_day, p_sender) on conflict do nothing;
  select * into strict v_mine from public.chat_image_usage u where u.day = v_day and u.player_id = p_sender for update;
  if v_mine.sent >= public.chat_image_limit(p_limits, 'perDay') then return jsonb_build_object('status', 'day_full'); end if;
  if v_all.sent >= public.chat_image_limit(p_limits, 'appPerDay') then return jsonb_build_object('status', 'app_full'); end if;
  update public.chat_image_usage u set sent = u.sent + 1 where u.day = v_day and u.player_id in (0, p_sender);

  insert into public.chat_images (sender_id, client_id, friend_id, group_id, created_at, started_at)
  values (p_sender, p_client_id, p_friend, p_group, v_now, v_now) returning * into strict i;
  return jsonb_build_object('status', 'ok', 'id', i.id);
end
$function$;

-- ok: عُدّ، فنزّل. day_full: حد هذا اللاعب. app_full: سقف التطبيق، بالعدد أو بالحجم
CREATE OR REPLACE FUNCTION public.chat_image_count_read(p_player integer, p_bytes integer, p_limits jsonb)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY INVOKER
 SET search_path = public, pg_temp
AS $function$
declare
  v_all  public.chat_image_usage;
  v_mine public.chat_image_usage;
  v_day  date := (clock_timestamp() at time zone 'UTC')::date;
begin
  if p_player is null or p_player < 1 or p_bytes is null or p_bytes < 1 then return 'invalid'; end if;
  insert into public.chat_image_usage (day, player_id) values (v_day, 0) on conflict do nothing;
  select * into strict v_all from public.chat_image_usage u where u.day = v_day and u.player_id = 0 for update;
  insert into public.chat_image_usage (day, player_id) values (v_day, p_player) on conflict do nothing;
  select * into strict v_mine from public.chat_image_usage u where u.day = v_day and u.player_id = p_player for update;
  if v_mine.reads >= public.chat_image_limit(p_limits, 'readsPerDay') then return 'day_full'; end if;
  if v_all.reads >= public.chat_image_limit(p_limits, 'appReadsPerDay')
     or v_all.read_bytes + p_bytes > public.chat_image_limit(p_limits, 'appReadBytesPerDay') then return 'app_full'; end if;
  update public.chat_image_usage u set reads = u.reads + 1, read_bytes = u.read_bytes + p_bytes where u.day = v_day and u.player_id in (0, p_player);
  return 'ok';
end
$function$;

-- p_player لا يستقبل صور p_other. اتجاه واحد. لصديق بلا محادثة تُنشأ فارغة، كما في chat_set_block، ولا تظهر في قائمة أحد
CREATE OR REPLACE FUNCTION public.chat_set_images(p_player integer, p_other integer, p_off boolean)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY INVOKER
 SET search_path = public, pg_temp
AS $function$
declare
  v_id bigint;
begin
  if p_player is null or p_other is null or p_player = p_other or p_off is null then return 'not_allowed'; end if;
  select k.id into v_id from public.chat_conversations k
   where k.player_low = least(p_player, p_other) and k.player_high = greatest(p_player, p_other);
  if v_id is null then
    if not p_off then return 'ok'; end if;
    if not exists (
      select 1 from public.friendships f
       where f.status = 'ACCEPTED'
         and ((f.user_id::text = p_player::text and f.friend_id::text = p_other::text)
           or (f.user_id::text = p_other::text and f.friend_id::text = p_player::text))
    ) then return 'not_allowed'; end if;
    insert into public.chat_conversations (player_low, player_high)
    values (least(p_player, p_other), greatest(p_player, p_other))
    on conflict (player_low, player_high) do nothing;
    select k.id into strict v_id from public.chat_conversations k
     where k.player_low = least(p_player, p_other) and k.player_high = greatest(p_player, p_other);
    insert into public.chat_members (conversation_id, player_id)
    values (v_id, p_player), (v_id, p_other)
    on conflict (conversation_id, player_id) do nothing;
  end if;
  update public.chat_members m set images_off = p_off where m.conversation_id = v_id and m.player_id = p_player;
  return 'ok';
end
$function$;

-- بعد حفظ البلاغ. ok: انسخ live/<p_image> بنسخته version إلى evidence/<id>. done: نُسخت من قبل. gone: لم يبق ملف يُنسخ
CREATE OR REPLACE FUNCTION public.chat_image_keep(p_image uuid, p_report_kind text, p_report uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY INVOKER
 SET search_path = public, pg_temp
AS $function$
declare
  i public.chat_images;
  e public.chat_images;
begin
  if p_image is null or p_report is null or p_report_kind is null or p_report_kind not in ('chat', 'group') then
    return jsonb_build_object('status', 'invalid');
  end if;
  -- القفل نفسه في chat_images_take: لا تُحذف الصورة بين هذا الفحص والنسخ
  select * into i from public.chat_images x where x.id = p_image and x.kind = 'live' for update;
  select * into e from public.chat_images x where x.kind = 'evidence' and x.report_kind = p_report_kind and x.report_id = p_report;
  if e.id is not null then
    if e.source_id <> p_image then return jsonb_build_object('status', 'invalid'); end if;
    if e.version_id is not null then return jsonb_build_object('status', 'done', 'id', e.id); end if;
  end if;
  if i.id is null or i.dropped or i.version_id is null then return jsonb_build_object('status', 'gone'); end if;
  if e.id is null then
    insert into public.chat_images (kind, sender_id, source_id, report_kind, report_id, thumb_bytes, full_bytes)
    values ('evidence', i.sender_id, i.id, p_report_kind, p_report, i.thumb_bytes, i.full_bytes) returning * into strict e;
    update public.chat_images x set hold_until = clock_timestamp() + interval '7 days' where x.id = i.id;
  end if;
  return jsonb_build_object('status', 'ok', 'id', e.id, 'version', i.version_id);
end
$function$;

-- بعد نجاح النسخ. الأصل يبقى محجوزاً ما دام بلاغ آخر عليه ينتظر نسخته. false: لا نسخة بهذا الرقم
CREATE OR REPLACE FUNCTION public.chat_image_kept(p_evidence uuid, p_version text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY INVOKER
 SET search_path = public, pg_temp
AS $function$
declare
  v_source uuid;
begin
  if p_evidence is null or coalesce(p_version, '') = '' then return false; end if;
  select x.source_id into v_source from public.chat_images x where x.id = p_evidence and x.kind = 'evidence';
  if not found then return false; end if;
  -- الأصل أولاً، كما في chat_image_keep
  perform 1 from public.chat_images x where x.id = v_source for update;
  update public.chat_images x set version_id = p_version where x.id = p_evidence;
  if not exists (select 1 from public.chat_images x where x.source_id = v_source and x.version_id is null and not x.dropped) then
    update public.chat_images x set hold_until = null where x.id = v_source;
  end if;
  return true;
end
$function$;

-- الملفات التي لم يعد لها سبب، p_limit منها على الأكثر. تُعلَّم للحذف وتُعدّ المحاولة في الخطوة نفسها، فلا تعود للإرسال.
-- يحذف الخادم ملف كل صف من B2 (إن كان له version) ثم يحذف الصف. ما فشل حذفه يعود في الليلة التالية، بعد غيره.
-- تُستدعى بعد حذف الحسابات والرسائل والمجموعات القديمة
CREATE OR REPLACE FUNCTION public.chat_images_take(p_limit integer)
 RETURNS TABLE (id uuid, kind text, version_id text, delete_tries integer)
 LANGUAGE sql
 VOLATILE
 SECURITY INVOKER
 SET search_path = public, pg_temp
AS $function$
  with due as (
    select i.id from public.chat_images i
     where (i.taken_at is null or i.taken_at < now() - interval '1 hour')
       and (i.hold_until is null or i.hold_until < now())
       and (
         i.dropped
         or (i.kind = 'live' and (
           i.created_at < now() - interval '60 days'
           -- لا رسالة لها: لم تكتمل، أو حُذفت رسالتها أو محادثتها أو مجموعتها أو حساب أحد الطرفين.
           -- الساعة مهلة لرفع يعمل الآن، وتُحسب من آخر محاولة
           or (greatest(i.created_at, i.started_at) < now() - interval '1 hour'
             and not exists (select 1 from public.chat_messages m where m.sender_id = i.sender_id and m.client_id = i.client_id)
             and not exists (select 1 from public.group_messages m where m.sender_id = i.sender_id and m.client_id = i.client_id))
           -- حُذفت عند الطرفين منذ 72 ساعة (نسخة نصها في 41)
           or exists (
             select 1 from public.chat_messages m
              where m.sender_id = i.sender_id and m.client_id = i.client_id and m.body = 'v0:deleted'
                and not exists (select 1 from public.chat_deleted_texts d
                                 where d.conversation_id = m.conversation_id and d.seq = m.seq and d.deleted_at > now() - interval '72 hours'))
           -- أخفاها الطرفان: لا أحد منهما يراها ولا يستطيع الإبلاغ عنها. المحذوفة عند الطرفين تتبع السطر السابق
           or exists (
             select 1 from public.chat_messages m
              where m.sender_id = i.sender_id and m.client_id = i.client_id and m.body <> 'v0:deleted'
                and not exists (select 1 from public.chat_members p
                                 where p.conversation_id = m.conversation_id and p.cleared_seq < m.seq
                                   and not case when p.player_id = m.sender_id then m.hidden_for_sender else m.hidden_for_recipient end))
           -- حُذفت عند الجميع في مجموعة منذ 72 ساعة
           or exists (
             select 1 from public.group_messages m
              where m.sender_id = i.sender_id and m.client_id = i.client_id and m.deleted_at < now() - interval '72 hours')
         ))
         -- نسخة البلاغ تذهب مع نسخة نصه: بعد 6 أشهر من المراجعة، أو مع حساب صاحب الرسالة
         or (i.kind = 'evidence' and case i.report_kind
           when 'chat' then not exists (select 1 from public.player_reports r where r.id = i.report_id and r.chat_body is not null)
           else not exists (select 1 from public.group_report_messages r where r.report_id = i.report_id and r.is_reported) end)
       )
     order by i.delete_tries, i.created_at
     limit least(greatest(coalesce(p_limit, 0), 0), 500)
       for update skip locked
  )
  update public.chat_images x
     set dropped = true, delete_tries = x.delete_tries + 1, taken_at = now()
    from due
   where x.id = due.id
  returning x.id, x.kind, x.version_id, x.delete_tries;
$function$;

-- 3) الصلاحيات والمفتاح، ثم التأكد أن كل دالة سابقة في public لم تتغير -------------------

DO $do$
DECLARE
  f regprocedure;
BEGIN
  FOR f IN SELECT p.oid::regprocedure FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = ANY (ARRAY['chat_image_limit', 'chat_image_begin', 'chat_image_count_read', 'chat_set_images',
    'chat_image_keep', 'chat_image_kept', 'chat_images_take'])
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f);
  END LOOP;
END
$do$;

INSERT INTO public.system_settings (id, version_control)
VALUES (16, '{"chatImagesVisible":false}'::jsonb)
ON CONFLICT (id) DO NOTHING;

DO $do$
BEGIN
  IF current_setting('matin.before_52') IS DISTINCT FROM (
    SELECT coalesce(md5(string_agg(pg_get_functiondef(p.oid), '|' ORDER BY p.oid::regprocedure::text)), 'none') FROM pg_proc p
     WHERE p.pronamespace = 'public'::regnamespace AND p.prokind IN ('f', 'p')
       AND p.proname <> ALL (ARRAY['chat_image_limit', 'chat_image_begin', 'chat_image_count_read', 'chat_set_images',
    'chat_image_keep', 'chat_image_kept', 'chat_images_take'])) THEN
    RAISE EXCEPTION 'تغيّرت دالة سابقة: لم يتغير شيء';
  END IF;
END
$do$;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- التحقق (قراءة فقط): صف واحد، والمتوقع:
-- new_tables = 2، all_rls = true، policies = 0، in_realtime = 0، links = 0، images_off_column = 1، turned_off = 0 (أول تشغيل)،
-- functions = 7، unsafe_functions = 0، browser_can_use = false، browser_can_run = false، server_can_use = true، images_visible = false
WITH t AS (
  SELECT c.oid, c.relname, c.relrowsecurity FROM pg_class c
   WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relname IN ('chat_images', 'chat_image_usage')
), f AS (
  SELECT p.oid, p.prosecdef, p.proconfig FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace AND p.proname = ANY (ARRAY['chat_image_limit', 'chat_image_begin', 'chat_image_count_read', 'chat_set_images',
    'chat_image_keep', 'chat_image_kept', 'chat_images_take'])
)
SELECT
  (SELECT count(*) FROM t) AS new_tables,
  (SELECT bool_and(relrowsecurity) FROM t) AS all_rls,
  (SELECT count(*) FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename IN (SELECT relname FROM t)) AS policies,
  (SELECT count(*) FROM pg_publication_tables p WHERE p.pubname = 'supabase_realtime' AND p.schemaname = 'public' AND p.tablename IN (SELECT relname FROM t)) AS in_realtime,
  (SELECT count(*) FROM pg_constraint k WHERE k.contype = 'f' AND k.conrelid IN (SELECT oid FROM t)) AS links,
  (SELECT count(*) FROM information_schema.columns c WHERE c.table_schema = 'public' AND c.table_name = 'chat_members' AND c.column_name = 'images_off'
      AND c.data_type = 'boolean' AND c.is_nullable = 'NO' AND c.column_default = 'false') AS images_off_column,
  (SELECT count(*) FROM public.chat_members m WHERE m.images_off) AS turned_off,
  (SELECT count(*) FROM f) AS functions,
  (SELECT count(*) FROM f WHERE prosecdef OR NOT coalesce('search_path=public, pg_temp' = ANY (proconfig), false)) AS unsafe_functions,
  (SELECT bool_or(has_table_privilege(r, t.oid, 'SELECT, INSERT, UPDATE, DELETE')) FROM t, unnest(ARRAY['anon', 'authenticated']) r) AS browser_can_use,
  (SELECT bool_or(has_function_privilege(r, f.oid, 'EXECUTE')) FROM f, unnest(ARRAY['anon', 'authenticated']) r) AS browser_can_run,
  (SELECT bool_and(has_table_privilege('service_role', oid, 'INSERT') AND has_table_privilege('service_role', oid, 'DELETE')) FROM t)
    AND (SELECT bool_and(has_function_privilege('service_role', oid, 'EXECUTE')) FROM f) AS server_can_use,
  (SELECT version_control ->> 'chatImagesVisible' FROM public.system_settings WHERE id = 16) AS images_visible;
