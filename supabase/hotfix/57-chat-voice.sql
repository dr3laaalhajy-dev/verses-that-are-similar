-- =============================================================================
-- 57-chat-voice.sql
--
-- لا يُشغَّل قبل المراجعة. يُشغَّل بعد 52 إلى 56، وبعد 57-check.sql، على matin-test أولاً، ثم على الإنتاج بموافقة.
--
-- قاعدة الرسائل الصوتية في متين شات (docs/voice-messages-design.md)، فوق جداول الصور من 52. التسجيل نفسه في B2، ولا يُحفظ
-- هنا صوت ولا نص ولا مفتاح. رقم التسجيل ومدته وصيغته داخل نص الرسالة المشفّر.
--
-- أعمدة جديدة:
--   chat_images.media                                          image أو voice. كل صف سابق image
--   chat_image_usage.voice_sent, voice_reads, voice_read_bytes  عدّاد الصوت. و sent و reads و read_bytes تبقى للصور وحدها
--   chat_members.voice_off                                     "لا أستقبل رسائل صوتية من هذا الصديق". الأصل false
-- قيد واحد يُستبدل: chat_images_file_check. شرط الصور كما كان، والصوت بلا مصغّرة، وحتى 600000 بايت.
--
-- دوال جديدة:
--   chat_media_begin        جزء داخلي: جسم chat_image_begin من 52 للنوعين
--   chat_voice_begin        قبل الرفع: من يحق له إرسال الصوت، وحدوده
--   chat_voice_count_read   قبل كل تنزيل: يعدّه، أو يرفضه عند حد اللاعب أو حصة الصوت أو السقف المشترك
--   chat_set_voice          تشغيل خيار الصديق وإطفاؤه
-- دوال من 52 تتغير، بالاسم والمدخلات والأجوبة نفسها، فيعمل معها الكود المنشور:
--   chat_image_begin        لا تعدّ الصوت في حدود الصور
--   chat_image_count_read   تحسب تنزيلات الصوت من سقف التطبيق: appReadsPerDay و appReadBytesPerDay للنوعين معاً
--   chat_image_keep         نسخة الدليل تحمل نوع الأصل
-- الحذف اليومي (chat_images_take) كما هو: يعمل برقم الرسالة، لا بالنوع.
--
-- p_limits للصوت بأسماء حدود الصور نفسها، ومعها sharedReadsPerDay و sharedReadBytesPerDay: سقف النوعين معاً.
-- لا إعداد باسم voice في أي مجموعة حتى 59، فترفض chat_voice_begin صوت المجموعات كلها.
-- الصف 17 في system_settings: مخفي. لا يغيّر أي دالة أخرى، ويتأكد من ذلك. ولا يحذف صفاً.
--
-- يتوقف وحده إن كانت الدوال الثلاث غير نسخة 52. يمكن تشغيله مرتين بلا ضرر.
-- إن شُغّل 52 مرة أخرى بعده فشغّل 57 بعده: 52 يعيد الدوال الثلاث القديمة. التراجع: 57-rollback.sql
-- =============================================================================

BEGIN;
SET LOCAL lock_timeout = '3s';

DO $do$
BEGIN
  IF to_regclass('public.chat_images') IS NULL OR to_regclass('public.chat_image_usage') IS NULL
     OR to_regprocedure('public.chat_image_limit(jsonb, text)') IS NULL OR to_regprocedure('public.chat_images_take(integer)') IS NULL
     OR NOT EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conrelid = to_regclass('public.chat_images') AND k.conname = 'chat_images_file_check') THEN
    RAISE EXCEPTION 'شغّل 52 أولاً: لم يتغير شيء';
  END IF;
  -- عمود بأحد هذه الأسماء من نوع آخر
  IF EXISTS (
    SELECT 1 FROM (VALUES ('chat_images', 'media', 'text'), ('chat_image_usage', 'voice_sent', 'integer'), ('chat_image_usage', 'voice_reads', 'integer'),
                          ('chat_image_usage', 'voice_read_bytes', 'bigint'), ('chat_members', 'voice_off', 'boolean')) t(tab, col, typ)
      JOIN information_schema.columns c ON c.table_schema = 'public' AND c.table_name = t.tab AND c.column_name = t.col
     WHERE c.data_type <> t.typ
  ) THEN
    RAISE EXCEPTION 'يوجد عمود بأحد أسماء هذا الملف لشيء آخر: لم يتغير شيء';
  END IF;
  -- أول تشغيل: الدوال التي تُستبدل هي دوال 52 نفسها، فلا يضيع تعديل لا نعرفه
  IF to_regprocedure('public.chat_media_begin(text, integer, integer, bigint, uuid, jsonb)') IS NULL AND 3 <> (
  SELECT count(*) FROM (VALUES
    ('chat_image_begin', '8ceb45375b540d4b02e8ef6c41e45858'),
    ('chat_image_count_read', '868cdf92acf8a47adcc2377f423c80f1'),
    ('chat_image_keep', 'ae16bc82da880e235f3b72ab1e1cdbc5')
  ) w(name, body) JOIN pg_proc p ON p.pronamespace = 'public'::regnamespace AND p.proname = w.name
   WHERE md5(regexp_replace(p.prosrc, '\s', '', 'g')) = w.body
  ) THEN
    RAISE EXCEPTION 'دوال الصور ليست كما تركها 52: لم يتغير شيء';
  END IF;
  IF EXISTS (SELECT 1 FROM public.system_settings s WHERE s.id = 17 AND (s.version_control IS NULL OR NOT (s.version_control ? 'chatVoiceVisible'))) THEN
    RAISE EXCEPTION 'الصف 17 في system_settings مستعمل لشيء آخر: لم يتغير شيء';
  END IF;
  -- بصمة كل دالة أخرى في public
  PERFORM set_config('matin.before_57', (
    SELECT coalesce(md5(string_agg(pg_get_functiondef(p.oid), '|' ORDER BY p.oid::regprocedure::text)), 'none') FROM pg_proc p
     WHERE p.pronamespace = 'public'::regnamespace AND p.prokind IN ('f', 'p')
       AND p.proname <> ALL (ARRAY['chat_image_begin', 'chat_image_count_read', 'chat_image_keep', 'chat_media_begin', 'chat_voice_begin', 'chat_voice_count_read', 'chat_set_voice'])), true);
END
$do$;

-- 1) الأعمدة والقيد --------------------------------------------------------------

ALTER TABLE public.chat_images ADD COLUMN IF NOT EXISTS media text NOT NULL DEFAULT 'image';
ALTER TABLE public.chat_images DROP CONSTRAINT IF EXISTS chat_images_media_check;
ALTER TABLE public.chat_images ADD CONSTRAINT chat_images_media_check CHECK (media IN ('image', 'voice'));
ALTER TABLE public.chat_images DROP CONSTRAINT chat_images_file_check;
ALTER TABLE public.chat_images ADD CONSTRAINT chat_images_file_check CHECK (
  (version_id IS NULL OR (char_length(version_id) BETWEEN 1 AND 200 AND full_bytes IS NOT NULL AND (media = 'voice' OR thumb_bytes IS NOT NULL)))
  AND (thumb_bytes IS NULL OR (media = 'image' AND thumb_bytes BETWEEN 1 AND 100000))
  AND (full_bytes IS NULL OR full_bytes BETWEEN 1 AND CASE media WHEN 'voice' THEN 600000 ELSE 1000000 END)
);

ALTER TABLE public.chat_image_usage
  ADD COLUMN IF NOT EXISTS voice_sent       integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS voice_reads      integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS voice_read_bytes bigint  NOT NULL DEFAULT 0;
ALTER TABLE public.chat_image_usage DROP CONSTRAINT IF EXISTS chat_image_usage_voice_check;
ALTER TABLE public.chat_image_usage ADD CONSTRAINT chat_image_usage_voice_check CHECK (voice_sent >= 0 AND voice_reads >= 0 AND voice_read_bytes >= 0);

ALTER TABLE public.chat_members ADD COLUMN IF NOT EXISTS voice_off boolean NOT NULL DEFAULT false;

-- 2) الدوال ----------------------------------------------------------------------

-- جسم chat_image_begin من 52، للنوعين. p_media: image أو voice. لا يستدعيها الخادم إلا من الدالتين بعدها.
-- p_friend أو p_group، واحد منهما. الجواب ok ومعه id: ارفع الآن بهذا الاسم.
-- sent: الرسالة محفوظة من قبل. busy: محاولة سابقة للطلب نفسه ما زالت تعمل، أو ملفه يُحذف.
-- images_off و images_closed و images_admins تصير للصوت voice_off و voice_closed و voice_admins. وباقي الأجوبة واحد.
-- من حظره صديقه في الشات يأخذ الجواب المعتاد: لا يُقال له هنا شيء
CREATE OR REPLACE FUNCTION public.chat_media_begin(p_media text, p_sender integer, p_friend integer, p_group bigint, p_client_id uuid, p_limits jsonb)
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
  v_open   text;
  -- إعداد المجموعة، وبداية الأجوبة الخاصة بالنوع: images_off أو voice_off ومثلهما
  v_name   text := case p_media when 'image' then 'images' when 'voice' then 'voice' end;
begin
  if v_name is null or p_sender is null or p_sender < 1 or p_client_id is null or (p_friend is null) = (p_group is null) or p_friend = p_sender then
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
       where m.player_id = p_friend and case p_media when 'voice' then m.voice_off else m.images_off end
         and k.player_low = least(p_sender, p_friend) and k.player_high = greatest(p_sender, p_friend)
    ) then
      return jsonb_build_object('status', v_name || '_off');
    end if;
  else
    -- القفل يجعل إرسال المجموعة واحداً بعد الآخر، فلا يتجاوز عضوان معاً حدها اليومي
    select * into g from public.groups x where x.id = p_group and x.deleted_at is null for update;
    if not found then return jsonb_build_object('status', 'not_found'); end if;
    select * into me from public.group_members x where x.group_id = p_group and x.player_id = p_sender and x.status = 'active';
    if not found then return jsonb_build_object('status', 'not_found'); end if;
    if g.suspended_at is not null then return jsonb_build_object('status', 'suspended'); end if;
    if me.write_muted_until > clock_timestamp() then return jsonb_build_object('status', 'muted', 'until', me.write_muted_until); end if;
    if me.role = 'member' and coalesce(g.settings ->> 'write', 'all') = 'admins' then return jsonb_build_object('status', 'admins_only'); end if;
    -- بلا إعداد: لا أحد، حتى يفتحها القائد
    v_open := coalesce(g.settings ->> v_name, 'none');
    if v_open not in ('admins', 'all') then return jsonb_build_object('status', v_name || '_closed'); end if;
    if v_open = 'admins' and me.role = 'member' then return jsonb_build_object('status', v_name || '_admins'); end if;
  end if;

  v_now := clock_timestamp();
  -- محاولة ثانية للملف نفسه: الرقم نفسه، ولا تُحسب من الحدود
  select * into i from public.chat_images x where x.kind = 'live' and x.sender_id = p_sender and x.client_id = p_client_id for update;
  if found then
    if i.media <> p_media or i.friend_id is distinct from p_friend or i.group_id is distinct from p_group then return jsonb_build_object('status', 'invalid'); end if;
    if i.dropped or i.started_at > v_now - interval '60 seconds' then return jsonb_build_object('status', 'busy'); end if;
    update public.chat_images x set started_at = v_now where x.id = i.id;
    return jsonb_build_object('status', 'ok', 'id', i.id);
  end if;

  if exists (select 1 from public.players p where p.id = p_sender
              and p."createdAt" > v_now - make_interval(hours => public.chat_image_limit(p_limits, 'accountHours')::integer)) then
    return jsonb_build_object('status', 'too_new');
  end if;
  if (select count(*) from public.chat_images x where x.kind = 'live' and x.media = p_media and x.sender_id = p_sender and x.created_at > v_now - interval '1 minute')
       >= public.chat_image_limit(p_limits, 'perMinute')
     or (select count(*) from public.chat_images x where x.kind = 'live' and x.media = p_media and x.sender_id = p_sender and x.created_at > v_now - interval '1 hour')
       >= public.chat_image_limit(p_limits, 'perHour') then
    return jsonb_build_object('status', 'rate_limited');
  end if;
  if p_group is not null and (select count(*) from public.chat_images x where x.media = p_media and x.group_id = p_group and x.created_at > v_now - interval '24 hours')
       >= public.chat_image_limit(p_limits, 'groupPerDay') then
    return jsonb_build_object('status', 'group_full');
  end if;

  -- صف التطبيق يُقفل أولاً دائماً، ثم صف اللاعب، هنا وفي دالتي عدّ التنزيل: لا ينتظر أحدهما الآخر إلى الأبد
  v_day := (v_now at time zone 'UTC')::date;
  insert into public.chat_image_usage (day, player_id) values (v_day, 0) on conflict do nothing;
  select * into strict v_all from public.chat_image_usage u where u.day = v_day and u.player_id = 0 for update;
  insert into public.chat_image_usage (day, player_id) values (v_day, p_sender) on conflict do nothing;
  select * into strict v_mine from public.chat_image_usage u where u.day = v_day and u.player_id = p_sender for update;
  if (case p_media when 'voice' then v_mine.voice_sent else v_mine.sent end) >= public.chat_image_limit(p_limits, 'perDay') then return jsonb_build_object('status', 'day_full'); end if;
  if (case p_media when 'voice' then v_all.voice_sent else v_all.sent end) >= public.chat_image_limit(p_limits, 'appPerDay') then return jsonb_build_object('status', 'app_full'); end if;
  update public.chat_image_usage u set sent = u.sent + (p_media = 'image')::integer, voice_sent = u.voice_sent + (p_media = 'voice')::integer
   where u.day = v_day and u.player_id in (0, p_sender);

  insert into public.chat_images (media, sender_id, client_id, friend_id, group_id, created_at, started_at)
  values (p_media, p_sender, p_client_id, p_friend, p_group, v_now, v_now) returning * into strict i;
  return jsonb_build_object('status', 'ok', 'id', i.id);
end
$function$;

CREATE OR REPLACE FUNCTION public.chat_image_begin(p_sender integer, p_friend integer, p_group bigint, p_client_id uuid, p_limits jsonb)
 RETURNS jsonb
 LANGUAGE sql
 VOLATILE
 SECURITY INVOKER
 SET search_path = public, pg_temp
AS $function$
  select public.chat_media_begin('image', p_sender, p_friend, p_group, p_client_id, p_limits);
$function$;

CREATE OR REPLACE FUNCTION public.chat_voice_begin(p_sender integer, p_friend integer, p_group bigint, p_client_id uuid, p_limits jsonb)
 RETURNS jsonb
 LANGUAGE sql
 VOLATILE
 SECURITY INVOKER
 SET search_path = public, pg_temp
AS $function$
  select public.chat_media_begin('voice', p_sender, p_friend, p_group, p_client_id, p_limits);
$function$;

-- للصور. ok: عُدّ، فنزّل. day_full: حد هذا اللاعب من الصور. app_full: سقف التطبيق للصور والصوت معاً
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
  if v_all.reads + v_all.voice_reads >= public.chat_image_limit(p_limits, 'appReadsPerDay')
     or v_all.read_bytes + v_all.voice_read_bytes + p_bytes > public.chat_image_limit(p_limits, 'appReadBytesPerDay') then return 'app_full'; end if;
  update public.chat_image_usage u set reads = u.reads + 1, read_bytes = u.read_bytes + p_bytes where u.day = v_day and u.player_id in (0, p_player);
  return 'ok';
end
$function$;

-- للصوت. day_full: حد هذا اللاعب من الصوت. app_full: حصة الصوت، أو السقف المشترك مع الصور.
-- الصف نفسه يُقفل في الدالتين، فلا يتجاوز طلب صورة وطلب صوت معاً السقف المشترك
CREATE OR REPLACE FUNCTION public.chat_voice_count_read(p_player integer, p_bytes integer, p_limits jsonb)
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
  if v_mine.voice_reads >= public.chat_image_limit(p_limits, 'readsPerDay') then return 'day_full'; end if;
  if v_all.voice_reads >= public.chat_image_limit(p_limits, 'appReadsPerDay')
     or v_all.voice_read_bytes + p_bytes > public.chat_image_limit(p_limits, 'appReadBytesPerDay')
     or v_all.reads + v_all.voice_reads >= public.chat_image_limit(p_limits, 'sharedReadsPerDay')
     or v_all.read_bytes + v_all.voice_read_bytes + p_bytes > public.chat_image_limit(p_limits, 'sharedReadBytesPerDay') then return 'app_full'; end if;
  update public.chat_image_usage u set voice_reads = u.voice_reads + 1, voice_read_bytes = u.voice_read_bytes + p_bytes
   where u.day = v_day and u.player_id in (0, p_player);
  return 'ok';
end
$function$;

-- p_player لا يستقبل صوت p_other. اتجاه واحد، كما في chat_set_images
CREATE OR REPLACE FUNCTION public.chat_set_voice(p_player integer, p_other integer, p_off boolean)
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
  update public.chat_members m set voice_off = p_off where m.conversation_id = v_id and m.player_id = p_player;
  return 'ok';
end
$function$;

-- بعد حفظ البلاغ، للنوعين. ok: انسخ live/<p_image> بنسخته version إلى evidence/<id>. done: نُسخت من قبل. gone: لم يبق ملف يُنسخ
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
    insert into public.chat_images (kind, media, sender_id, source_id, report_kind, report_id, thumb_bytes, full_bytes)
    values ('evidence', i.media, i.sender_id, i.id, p_report_kind, p_report, i.thumb_bytes, i.full_bytes) returning * into strict e;
    update public.chat_images x set hold_until = clock_timestamp() + interval '7 days' where x.id = i.id;
  end if;
  return jsonb_build_object('status', 'ok', 'id', e.id, 'version', i.version_id);
end
$function$;

-- 3) الصلاحيات والمفتاح، ثم التأكد أن كل دالة أخرى في public لم تتغير ---------------------

DO $do$
DECLARE
  f regprocedure;
BEGIN
  FOR f IN SELECT p.oid::regprocedure FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
      AND p.proname = ANY (ARRAY['chat_image_begin', 'chat_image_count_read', 'chat_image_keep', 'chat_media_begin', 'chat_voice_begin', 'chat_voice_count_read', 'chat_set_voice'])
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f);
  END LOOP;
END
$do$;

INSERT INTO public.system_settings (id, version_control)
VALUES (17, '{"chatVoiceVisible":false}'::jsonb)
ON CONFLICT (id) DO NOTHING;

DO $do$
BEGIN
  IF current_setting('matin.before_57') IS DISTINCT FROM (
    SELECT coalesce(md5(string_agg(pg_get_functiondef(p.oid), '|' ORDER BY p.oid::regprocedure::text)), 'none') FROM pg_proc p
     WHERE p.pronamespace = 'public'::regnamespace AND p.prokind IN ('f', 'p')
       AND p.proname <> ALL (ARRAY['chat_image_begin', 'chat_image_count_read', 'chat_image_keep', 'chat_media_begin', 'chat_voice_begin', 'chat_voice_count_read', 'chat_set_voice'])) THEN
    RAISE EXCEPTION 'تغيّرت دالة أخرى: لم يتغير شيء';
  END IF;
END
$do$;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- التحقق (قراءة فقط): صف واحد، والمتوقع في أول تشغيل:
-- new_columns = 5، voice_rows = 0، turned_off = 0، file_check = true، functions = 7، unsafe_functions = 0، rls = true، policies = 0،
-- browser_can_use = false، browser_can_run = false، server_can_run = true، images_visible = كما كان قبل التشغيل، voice_visible = false
WITH f AS (
  SELECT p.oid, p.prosecdef, p.proconfig FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace AND p.proname = ANY (ARRAY['chat_image_begin', 'chat_image_count_read', 'chat_image_keep', 'chat_media_begin', 'chat_voice_begin', 'chat_voice_count_read', 'chat_set_voice'])
), t AS (
  SELECT c.oid, c.relname, c.relrowsecurity FROM pg_class c
   WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relname IN ('chat_images', 'chat_image_usage')
)
SELECT
  (SELECT count(*) FROM information_schema.columns c WHERE c.table_schema = 'public' AND c.is_nullable = 'NO'
      AND (c.table_name, c.column_name) IN (('chat_images', 'media'), ('chat_image_usage', 'voice_sent'), ('chat_image_usage', 'voice_reads'),
                                            ('chat_image_usage', 'voice_read_bytes'), ('chat_members', 'voice_off'))) AS new_columns,
  (SELECT count(*) FROM public.chat_images i WHERE i.media <> 'image') AS voice_rows,
  (SELECT count(*) FROM public.chat_members m WHERE m.voice_off) AS turned_off,
  (SELECT count(*) = 1 AND bool_and(k.convalidated AND pg_get_constraintdef(k.oid) LIKE '%600000%') FROM pg_constraint k
    WHERE k.conrelid = 'public.chat_images'::regclass AND k.conname = 'chat_images_file_check') AS file_check,
  (SELECT count(*) FROM f) AS functions,
  (SELECT count(*) FROM f WHERE prosecdef OR NOT coalesce('search_path=public, pg_temp' = ANY (proconfig), false)) AS unsafe_functions,
  (SELECT bool_and(relrowsecurity) FROM t) AS rls,
  (SELECT count(*) FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename IN (SELECT relname FROM t)) AS policies,
  (SELECT bool_or(has_table_privilege(r, t.oid, 'SELECT, INSERT, UPDATE, DELETE')) FROM t, unnest(ARRAY['anon', 'authenticated']) r) AS browser_can_use,
  (SELECT bool_or(has_function_privilege(r, f.oid, 'EXECUTE')) FROM f, unnest(ARRAY['anon', 'authenticated']) r) AS browser_can_run,
  (SELECT bool_and(has_function_privilege('service_role', oid, 'EXECUTE')) FROM f) AS server_can_run,
  (SELECT version_control ->> 'chatImagesVisible' FROM public.system_settings WHERE id = 16) AS images_visible,
  (SELECT version_control ->> 'chatVoiceVisible' FROM public.system_settings WHERE id = 17) AS voice_visible;
