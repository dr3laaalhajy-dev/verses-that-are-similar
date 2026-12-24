-- =============================================================================
-- 03-chat-purge-trial.sql
--
-- تجربة حذف رسائل الشات بعد 60 يوماً. على matin-test فقط، ولا يُشغَّل على الإنتاج أبداً.
-- يُشغَّل بعد 37-chat-safety.sql.
--
-- يُدخل 3 رسائل تجريبية من test-player-1 إلى test-player-2 بمعرّفات ثابتة (client_id):
--   ...601  عمرها 61 يوماً   يجب أن تُحذف
--   ...602  عمرها 59 يوماً   يجب أن تبقى
--   ...603  مرسلة الآن       يجب أن تبقى
-- ثم يشغّل chat_purge_old، ويتحقق، ويحذف الباقي من رسائله التجريبية بمعرّفاتها.
--
-- كله خطوة واحدة: إن فشل أي فحص يظهر خطأ أحمر ويرجع كل شيء كما كان.
-- chat_purge_old تحذف كل رسالة أقدم من 60 يوماً، لا التجريبية وحدها. لهذا يتوقف الملف قبل أن يبدأ
-- إن وجد رسالة قديمة ليست منه. ولا يغيّر عدّاد المحادثة ولا علامات القراءة.
-- =============================================================================

DO $trial$
declare
  v_ids     constant uuid[] := array[
    '00000000-0000-4000-8000-000000000601',
    '00000000-0000-4000-8000-000000000602',
    '00000000-0000-4000-8000-000000000603']::uuid[];
  v_conv    bigint;
  v_real    text[];
  v_count   bigint;
begin
  -- 1) الحماية: مشروع التجربة فقط، ومحادثة موجودة، ولا رسائل قديمة حقيقية
  if not exists (select 1 from public.players where id = 1 and username = 'test-player-1')
     or not exists (select 1 from public.players where id = 2 and username = 'test-player-2')
     or not exists (select 1 from public.admins where username = 'test-founder') then
    raise exception 'توقف: هذا ليس مشروع matin-test. لم يتغير شيء.';
  end if;

  select id into v_conv from public.chat_conversations where player_low = 1 and player_high = 2;
  if v_conv is null then
    raise exception 'توقف: لا توجد محادثة بين اللاعبين 1 و2. أرسل رسالة بينهما أولاً. لم يتغير شيء.';
  end if;

  if exists (select 1 from public.chat_messages where created_at < now() - interval '60 days') then
    raise exception 'توقف: توجد رسائل قديمة ليست من هذه التجربة، وكانت ستُحذف معها. لم يتغير شيء.';
  end if;

  -- 2) كل الرسائل الموجودة الآن، لنتأكد بعد الحذف أنها كلها باقية
  select coalesce(array_agg(conversation_id || ':' || seq), '{}') into v_real from public.chat_messages;

  -- 3) الرسائل التجريبية. أرقامها سالبة حتى لا تأخذ رقم رسالة حقيقية
  insert into public.chat_messages (conversation_id, seq, sender_id, client_id, body, created_at)
  values
    (v_conv, -601, 1, v_ids[1], 'رسالة تجريبية عمرها 61 يوماً', now() - interval '61 days'),
    (v_conv, -602, 1, v_ids[2], 'رسالة تجريبية عمرها 59 يوماً', now() - interval '59 days'),
    (v_conv, -603, 1, v_ids[3], 'رسالة تجريبية جديدة', now());

  -- 4) الحذف، بالدالة نفسها التي تستدعيها المهمة اليومية
  v_count := public.chat_purge_old(5000);
  if v_count <> 1 then
    raise exception 'فشل: عدد الرسائل المحذوفة % والمتوقع 1. رجع كل شيء كما كان.', v_count;
  end if;

  -- 5) التحقق
  if exists (select 1 from public.chat_messages where sender_id = 1 and client_id = v_ids[1]) then
    raise exception 'فشل: الرسالة التي عمرها 61 يوماً لم تُحذف. رجع كل شيء كما كان.';
  end if;

  select count(*) into v_count from public.chat_messages
   where sender_id = 1 and client_id in (v_ids[2], v_ids[3]);
  if v_count <> 2 then
    raise exception 'فشل: حُذفت رسالة عمرها أقل من 60 يوماً. رجع كل شيء كما كان.';
  end if;

  select count(*) into v_count from unnest(v_real) as r(k)
   where not exists (select 1 from public.chat_messages m where m.conversation_id || ':' || m.seq = r.k);
  if v_count <> 0 then
    raise exception 'فشل: نقصت % من الرسائل الموجودة قبل التجربة. رجع كل شيء كما كان.', v_count;
  end if;

  -- 6) التنظيف: الرسالتان التجريبيتان الباقيتان فقط
  delete from public.chat_messages
   where conversation_id = v_conv and sender_id = 1 and client_id = any (v_ids);
  get diagnostics v_count = row_count;
  if v_count <> 2 then
    raise exception 'فشل: التنظيف حذف % والمتوقع 2. رجع كل شيء كما كان.', v_count;
  end if;
end $trial$;

-- التحقق (قراءة فقط): لا يظهر هذا الصف إلا إذا نجحت كل الفحوص السابقة. والمتوقع:
-- trial_left = 0، older_than_60_days = 0، your_messages = عدد رسائلك الحقيقية كما كان
SELECT
  (SELECT count(*) FROM public.chat_messages WHERE sender_id = 1 AND client_id IN (
      '00000000-0000-4000-8000-000000000601',
      '00000000-0000-4000-8000-000000000602',
      '00000000-0000-4000-8000-000000000603')) AS trial_left,
  (SELECT count(*) FROM public.chat_messages WHERE created_at < now() - interval '60 days') AS older_than_60_days,
  (SELECT count(*) FROM public.chat_messages) AS your_messages;
