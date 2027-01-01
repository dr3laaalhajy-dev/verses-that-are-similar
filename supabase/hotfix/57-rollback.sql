-- =============================================================================
-- 57-rollback.sql
--
-- يتراجع عن 57-chat-voice.sql: يعيد الدوال الثلاث وقيد الملف كما هي في 52، ويحذف دوال الصوت الأربع، والأعمدة الخمسة، والصف 17.
--
-- انتبه: يحذف نهائياً سجل كل تسجيل صوتي، ومنه نسخ الدليل للبلاغات. لا تُفتح بعده أي رسالة صوتية سابقة، ولو شُغّل 57 ثانية.
-- ويُنسى من أوقف صوت صديق. راجع البلاغات الصوتية المفتوحة قبله. لإخفاء الصوت فقط يكفي المفتاح في الصف 17.
-- لا يحذف ملفاً من B2: تحذفه قاعدة Lifecycle، ‏live/ بعد نحو 62 يوماً، و evidence/ بعد نحو 401.
--
-- الصور وأدلتها وعدّادها والرسائل والبلاغات تبقى كما هي.
-- يُشغَّل بعد إعادة الكود السابق، وبعد 59 و58 إن شُغّلا، وقبل 56-rollback.sql وما قبله. يمكن تشغيله مرتين بلا ضرر.
-- =============================================================================

BEGIN;
SET LOCAL lock_timeout = '3s';

DO $do$
BEGIN
  IF to_regclass('public.chat_images') IS NULL OR to_regclass('public.chat_image_usage') IS NULL THEN
    RAISE EXCEPTION 'جداول 52 غير موجودة، فلا شيء هنا للتراجع: لم يتغير شيء';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'chat_images' AND column_name = 'media') THEN
    EXECUTE $q$DELETE FROM public.chat_images WHERE media = 'voice'$q$;
  END IF;
END
$do$;

DROP FUNCTION IF EXISTS public.chat_voice_begin(integer, integer, bigint, uuid, jsonb);
DROP FUNCTION IF EXISTS public.chat_voice_count_read(integer, integer, jsonb);
DROP FUNCTION IF EXISTS public.chat_set_voice(integer, integer, boolean);

-- الدوال الثلاث من 52، حرفياً. الصلاحيات تبقى معها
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

DROP FUNCTION IF EXISTS public.chat_media_begin(text, integer, integer, bigint, uuid, jsonb);

-- القيد من 52، حرفياً. قبل حذف العمود، فالقيد الجديد يذكره
ALTER TABLE public.chat_images DROP CONSTRAINT IF EXISTS chat_images_file_check;
ALTER TABLE public.chat_images ADD CONSTRAINT chat_images_file_check CHECK (
    (version_id IS NULL OR (char_length(version_id) BETWEEN 1 AND 200 AND thumb_bytes IS NOT NULL AND full_bytes IS NOT NULL))
    AND (thumb_bytes IS NULL OR thumb_bytes BETWEEN 1 AND 100000) AND (full_bytes IS NULL OR full_bytes BETWEEN 1 AND 1000000)
);
ALTER TABLE public.chat_images DROP CONSTRAINT IF EXISTS chat_images_media_check, DROP COLUMN IF EXISTS media;
ALTER TABLE public.chat_image_usage DROP CONSTRAINT IF EXISTS chat_image_usage_voice_check,
  DROP COLUMN IF EXISTS voice_sent, DROP COLUMN IF EXISTS voice_reads, DROP COLUMN IF EXISTS voice_read_bytes;
ALTER TABLE IF EXISTS public.chat_members DROP COLUMN IF EXISTS voice_off;
DELETE FROM public.system_settings WHERE id = 17 AND version_control ? 'chatVoiceVisible';

COMMIT;

NOTIFY pgrst, 'reload schema';

-- التحقق (قراءة فقط): المتوقع left_functions = 0، left_columns = 0، left_settings = 0، same_functions = 3، browser_can_run = false
SELECT
  (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
      AND p.proname IN ('chat_media_begin', 'chat_voice_begin', 'chat_voice_count_read', 'chat_set_voice')) AS left_functions,
  (SELECT count(*) FROM information_schema.columns c WHERE c.table_schema = 'public'
      AND (c.table_name, c.column_name) IN (('chat_images', 'media'), ('chat_image_usage', 'voice_sent'), ('chat_image_usage', 'voice_reads'),
                                            ('chat_image_usage', 'voice_read_bytes'), ('chat_members', 'voice_off'))) AS left_columns,
  (SELECT count(*) FROM public.system_settings WHERE id = 17) AS left_settings,
  (SELECT count(*) FROM (VALUES
    ('chat_image_begin', '8ceb45375b540d4b02e8ef6c41e45858'),
    ('chat_image_count_read', '868cdf92acf8a47adcc2377f423c80f1'),
    ('chat_image_keep', 'ae16bc82da880e235f3b72ab1e1cdbc5')
  ) w(name, body) JOIN pg_proc p ON p.pronamespace = 'public'::regnamespace AND p.proname = w.name
   WHERE md5(regexp_replace(p.prosrc, '\s', '', 'g')) = w.body) AS same_functions,
  (SELECT bool_or(has_function_privilege(r, p.oid, 'EXECUTE')) FROM pg_proc p, unnest(ARRAY['anon', 'authenticated']) r
    WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('chat_image_begin', 'chat_image_count_read', 'chat_image_keep')) AS browser_can_run;
