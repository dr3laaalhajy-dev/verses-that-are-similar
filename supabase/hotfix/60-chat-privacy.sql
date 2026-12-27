-- =============================================================================
-- 60-chat-privacy.sql
--
-- لا يُشغَّل قبل المراجعة. يُشغَّل بعد 60-check.sql، على matin-test أولاً، ثم على الإنتاج بموافقة، وقبل نشر الكود.
-- التصميم: docs/chat-privacy-design.md
--
-- خصوصية الشات الخاص: متصل الآن وآخر ظهور، ويكتب الآن، وإشعار القراءة. لا شيء منها في المجموعات.
--   player_presence                 جدول جديد: رقم اللاعب ووقت واحد يُكتب فوق سابقه. لا سجل للأوقات
--   chat_settings.hide_typing       إعداد "يكتب الآن". فارغ: لم يختر اللاعب بعد، فيتبع إعداده الحالي لـ"متصل الآن" كما هو اليوم
--   chat_members.read_shown_seq     آخر رسالة مقروءة يراها المرسل. يبقى read_seq لحساب غير المقروء
--   chat_presence(لاعب)             تسجّل وقته إن مضت دقيقتان تقريباً، وترجع حال أصدقائه المسموح بهم. الوقت مقرّب، ولا يخرج الدقيق
--   chat_privacy_set(لاعب، إعداد، ظاهر؟)   تغيّر إعداداً واحداً. وإخفاء "متصل الآن" يحذف الوقت المحفوظ في الأمر نفسه
--   الصف 18 في system_settings      المفتاح chatPrivacy. يبدأ مطفأ
--
-- ما دام المفتاح مطفأ لا يتغير شيء على اللاعبين: لا يُسجَّل وقت أحد، ويعمل "متصل الآن" كما هو اليوم.
-- لا تشغّل المفتاح قبل نشر الكود ونسخة أندرويد الجديدة. الأمر (يحتاج ظهور الشات في الصف 12 أيضاً):
--   تشغيل: UPDATE public.system_settings SET version_control = '{"chatPrivacy":true}'::jsonb,  updated_at = now() WHERE id = 18;
--   إطفاء: UPDATE public.system_settings SET version_control = '{"chatPrivacy":false}'::jsonb, updated_at = now() WHERE id = 18;
--
-- الصف 17 متروك للرسائل الصوتية. لا يغيّر الملف أي دالة سابقة، ويتأكد من ذلك، ولا يغيّر إعداداً اختاره لاعب.
-- الجدول والدالتان للخادم فقط (service_role): RLS بلا سياسات، ولا صلاحيات لـ anon أو authenticated، ولا إضافة إلى Realtime.
-- حذف حساب اللاعب يحذف صفه. يمكن تشغيل الملف مرتين بلا ضرر. التراجع: 60-rollback.sql
-- =============================================================================

BEGIN;
SET LOCAL lock_timeout = '3s';

DO $do$
BEGIN
  IF to_regclass('public.chat_settings') IS NULL OR to_regclass('public.chat_members') IS NULL OR to_regclass('public.player_blocks') IS NULL
     OR to_regclass('public.chat_age_confirmations') IS NULL OR to_regclass('public.player_notification_prefs') IS NULL THEN
    RAISE EXCEPTION 'ملف سابق لم يُشغَّل (13 أو 26 أو 34 أو 55). شغّل 60-check.sql لتعرفه: لم يتغير شيء';
  END IF;
  IF (SELECT count(*) FROM information_schema.columns c WHERE c.table_schema = 'public'
        AND (c.table_name, c.column_name) IN (('chat_members', 'chat_blocked'), ('player_notification_prefs', 'presence_enabled'), ('players', 'scheduledDeleteAt'))) <> 3 THEN
    RAISE EXCEPTION 'عمود من ملف سابق غير موجود (16 أو 26 أو 38). شغّل 60-check.sql لتعرفه: لم يتغير شيء';
  END IF;
  IF to_regclass('public.player_presence') IS NOT NULL
     AND (SELECT count(*) FROM information_schema.columns
           WHERE table_schema = 'public' AND table_name = 'player_presence' AND column_name IN ('player_id', 'seen_at')) <> 2 THEN
    RAISE EXCEPTION 'يوجد جدول باسم player_presence لشيء آخر: لم يتغير شيء';
  END IF;
  IF EXISTS (SELECT 1 FROM public.system_settings WHERE id = 18 AND (version_control IS NULL OR NOT (version_control ? 'chatPrivacy'))) THEN
    RAISE EXCEPTION 'الصف 18 في system_settings مستعمل لشيء آخر: لم يتغير شيء';
  END IF;
  PERFORM set_config('matin.before_60', (
    SELECT coalesce(md5(string_agg(pg_get_functiondef(p.oid), '|' ORDER BY p.oid::regprocedure::text)), 'none') FROM pg_proc p
     WHERE p.pronamespace = 'public'::regnamespace AND p.prokind IN ('f', 'p')
       AND p.proname <> ALL (ARRAY['chat_presence', 'chat_privacy_set'])), true);
END
$do$;

-- 1) المفتاح، مطفأ ------------------------------------------------------------------

INSERT INTO public.system_settings (id, version_control)
VALUES (18, '{"chatPrivacy":false}'::jsonb)
ON CONFLICT (id) DO NOTHING;

-- 2) الجدول والعمودان ----------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.player_presence (
  player_id integer     NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
  seen_at   timestamptz NOT NULL,
  CONSTRAINT player_presence_pkey PRIMARY KEY (player_id)
);
-- للتنظيف اليومي
CREATE INDEX IF NOT EXISTS idx_player_presence_seen_at ON public.player_presence (seen_at);
ALTER TABLE public.player_presence ENABLE ROW LEVEL SECURITY;  -- بلا سياسات عن قصد
REVOKE ALL ON public.player_presence FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.player_presence TO service_role;

ALTER TABLE public.chat_settings ADD COLUMN IF NOT EXISTS hide_typing boolean;
ALTER TABLE public.chat_members  ADD COLUMN IF NOT EXISTS read_shown_seq bigint NOT NULL DEFAULT 0;

-- ما قُرئ حتى الآن يبقى معروضاً، إلا إن أخفى أحد الطرفين القراءة. يُعاد عند كل تشغيل ما دام المفتاح مطفأ:
-- يلحق بما قُرئ بين تشغيل هذا الملف ونشر الكود. وبعد تشغيل المفتاح لا يكشف شيئاً
UPDATE public.chat_members m
   SET read_shown_seq = m.read_seq
 WHERE m.read_shown_seq < m.read_seq
   AND (SELECT s.version_control ->> 'chatPrivacy' FROM public.system_settings s WHERE s.id = 18) = 'false'
   AND NOT EXISTS (
     SELECT 1 FROM public.chat_members x JOIN public.chat_settings s ON s.player_id = x.player_id
      WHERE x.conversation_id = m.conversation_id AND s.hide_read_receipts);

-- 3) الدالتان -----------------------------------------------------------------------

-- {"shown": هل يُظهر هذا اللاعب حالته، "online": [أرقام المتصلين]، "seen": {"رقم": ساعات}}
-- الساعات: 0 أقل من ساعة، ثم 1 إلى 23، ثم أيام كاملة (24، 48...) حتى 6 أيام.
-- من لا حالة له لا يُذكر، ولا يقول الجواب لماذا: أخفاها، أو حظر أو حُظر، أو غاب 7 أيام، أو لم يجب عن سؤال العمر، أو حسابه موقوف أو في مهلة الحذف
CREATE OR REPLACE FUNCTION public.chat_presence(p_player integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY INVOKER
 SET search_path = public, pg_temp
AS $function$
declare
  v_shown boolean;
  v_may   boolean;
  v_out   jsonb;
begin
  -- لا يُسجَّل وقت لاعب في اللحظة التي يخفي فيها حالته
  perform pg_advisory_xact_lock(60, p_player);

  select coalesce(n.presence_enabled, true),
         p."scheduledDeleteAt" is null and p."isBlocked" is not true
           and exists (select 1 from public.chat_age_confirmations a where a.player_id = p.id and a.confirmed_at is not null)
    into v_shown, v_may
    from public.players p left join public.player_notification_prefs n on n.player_id = p.id
   where p.id = p_player;
  if not found then return jsonb_build_object('shown', false, 'online', '[]'::jsonb, 'seen', '{}'::jsonb); end if;
  if not (v_shown and v_may) then
    delete from public.player_presence where player_id = p_player;
    return jsonb_build_object('shown', v_shown, 'online', '[]'::jsonb, 'seen', '{}'::jsonb);
  end if;

  -- التطبيق يسأل كل دقيقة: الكتابة في كل طلب ثانٍ تقريباً
  insert into public.player_presence as w (player_id, seen_at) values (p_player, now())
  on conflict (player_id) do update set seen_at = excluded.seen_at where w.seen_at < now() - interval '110 seconds';

  with friends as (
    select distinct case when f.user_id::text = p_player::text then f.friend_id::text else f.user_id::text end as id
      from public.friendships f
     where f.status = 'ACCEPTED' and (f.user_id::text = p_player::text or f.friend_id::text = p_player::text)
  ), seen as (
    select p.id, extract(epoch from now() - w.seen_at) as age
      from friends f
      join public.players p on p.id = case when f.id ~ '^[0-9]{1,9}$' then f.id::integer end and p.id <> p_player
      join public.player_presence w on w.player_id = p.id and w.seen_at > now() - interval '7 days'
      join public.chat_age_confirmations a on a.player_id = p.id and a.confirmed_at is not null
     where p."scheduledDeleteAt" is null and p."isBlocked" is not true
       and not exists (select 1 from public.player_notification_prefs n where n.player_id = p.id and not n.presence_enabled)
       and not exists (select 1 from public.player_blocks b
                        where (b.blocker_id = p_player and b.blocked_id = p.id) or (b.blocker_id = p.id and b.blocked_id = p_player))
       and not exists (select 1 from public.chat_conversations c join public.chat_members m on m.conversation_id = c.id and m.chat_blocked
                        where c.player_low = least(p_player, p.id) and c.player_high = greatest(p_player, p.id))
  )
  select jsonb_build_object(
           'shown', true,
           'online', coalesce(jsonb_agg(s.id order by s.id) filter (where s.age < 180), '[]'::jsonb),
           'seen', coalesce(jsonb_object_agg(s.id::text,
                     case when s.age < 86400 then floor(s.age / 3600) else floor(s.age / 86400) * 24 end::integer)
                     filter (where s.age >= 180), '{}'::jsonb))
    into v_out from seen s;
  return v_out;
end
$function$;

-- p_setting: presence أو typing أو read. ترجع ok أو invalid أو not_found
CREATE OR REPLACE FUNCTION public.chat_privacy_set(p_player integer, p_setting text, p_shown boolean)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY INVOKER
 SET search_path = public, pg_temp
AS $function$
begin
  if p_shown is null or p_setting is null or p_setting not in ('presence', 'typing', 'read') then return 'invalid'; end if;
  if not exists (select 1 from public.players p where p.id = p_player) then return 'not_found'; end if;
  perform pg_advisory_xact_lock(60, p_player);

  if p_setting = 'presence' then
    -- من هنا يستقل إعداد الكتابة: يثبت على ما كان عليه قبل هذا التغيير
    insert into public.chat_settings as s (player_id, hide_typing, updated_at)
    values (p_player, exists (select 1 from public.player_notification_prefs n where n.player_id = p_player and not n.presence_enabled), now())
    on conflict (player_id) do update set hide_typing = excluded.hide_typing, updated_at = now() where s.hide_typing is null;
    insert into public.player_notification_prefs (player_id, presence_enabled, updated_at) values (p_player, p_shown, now())
    on conflict (player_id) do update set presence_enabled = excluded.presence_enabled, updated_at = now();
    if not p_shown then delete from public.player_presence where player_id = p_player; end if;
  elsif p_setting = 'typing' then
    insert into public.chat_settings (player_id, hide_typing, updated_at) values (p_player, not p_shown, now())
    on conflict (player_id) do update set hide_typing = excluded.hide_typing, updated_at = now();
  else
    insert into public.chat_settings (player_id, hide_read_receipts, updated_at) values (p_player, not p_shown, now())
    on conflict (player_id) do update set hide_read_receipts = excluded.hide_read_receipts, updated_at = now();
  end if;
  return 'ok';
end
$function$;

DO $do$
DECLARE
  f regprocedure;
BEGIN
  FOR f IN SELECT p.oid::regprocedure FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = ANY (ARRAY['chat_presence', 'chat_privacy_set'])
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f);
  END LOOP;
  IF current_setting('matin.before_60') IS DISTINCT FROM (
    SELECT coalesce(md5(string_agg(pg_get_functiondef(p.oid), '|' ORDER BY p.oid::regprocedure::text)), 'none') FROM pg_proc p
     WHERE p.pronamespace = 'public'::regnamespace AND p.prokind IN ('f', 'p')
       AND p.proname <> ALL (ARRAY['chat_presence', 'chat_privacy_set'])) THEN
    RAISE EXCEPTION 'تغيّرت دالة سابقة: لم يتغير شيء';
  END IF;
END
$do$;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- التحقق (قراءة فقط): صف واحد، والمتوقع:
-- presence_table = 1، rls = true، policies = 0، in_realtime = 0، saved_times = 0، new_columns = 2، not_shown_yet = 0 (إن لم يخفِ أحد القراءة)،
-- functions = 2، unsafe_functions = 0، browser_can_use = false، browser_can_run = false، server_can_use = true، privacy_on = false
WITH f AS (
  SELECT p.oid, p.prosecdef, p.proconfig FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace AND p.proname = ANY (ARRAY['chat_presence', 'chat_privacy_set'])
)
SELECT
  (SELECT count(*) FROM pg_class c WHERE c.oid = 'public.player_presence'::regclass AND c.relkind = 'r') AS presence_table,
  (SELECT c.relrowsecurity FROM pg_class c WHERE c.oid = 'public.player_presence'::regclass) AS rls,
  (SELECT count(*) FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = 'player_presence') AS policies,
  (SELECT count(*) FROM pg_publication_tables p WHERE p.pubname = 'supabase_realtime' AND p.schemaname = 'public' AND p.tablename = 'player_presence') AS in_realtime,
  (SELECT count(*) FROM public.player_presence) AS saved_times,
  (SELECT count(*) FROM information_schema.columns c WHERE c.table_schema = 'public'
     AND (c.table_name, c.column_name) IN (('chat_settings', 'hide_typing'), ('chat_members', 'read_shown_seq'))) AS new_columns,
  (SELECT count(*) FROM public.chat_members m WHERE m.read_shown_seq < m.read_seq) AS not_shown_yet,
  (SELECT count(*) FROM f) AS functions,
  (SELECT count(*) FROM f WHERE prosecdef OR NOT coalesce('search_path=public, pg_temp' = ANY (proconfig), false)) AS unsafe_functions,
  (SELECT bool_or(has_table_privilege(r, 'public.player_presence', 'SELECT, INSERT, UPDATE, DELETE')) FROM unnest(ARRAY['anon', 'authenticated']) r) AS browser_can_use,
  (SELECT bool_or(has_function_privilege(r, f.oid, 'EXECUTE')) FROM f, unnest(ARRAY['anon', 'authenticated']) r) AS browser_can_run,
  has_table_privilege('service_role', 'public.player_presence', 'INSERT') AND has_table_privilege('service_role', 'public.player_presence', 'DELETE')
    AND (SELECT bool_and(has_function_privilege('service_role', oid, 'EXECUTE')) FROM f) AS server_can_use,
  (SELECT (s.version_control ->> 'chatPrivacy')::boolean FROM public.system_settings s WHERE s.id = 18) AS privacy_on;
