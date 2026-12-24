-- =============================================================================
-- 39-chat-encryption.sql
--
-- لا يُشغَّل قبل المراجعة. يُشغَّل بعد 38، على matin-test أولاً، ثم على الإنتاج بموافقة.
-- لا يُشغَّل قبل أن يعمل الخادم الجديد ومعه CHAT_ENCRYPTION_KEY: الخادم القديم يرسل نصاً صريحاً، وسيُرفض.
--
-- الخادم يشفّر نص الرسالة قبل حفظه، والنص المشفّر أطول من الأصل: رسالة من 1000 حرف تصل إلى 5377.
--   chat_messages.body         الحد 5500 بدل 1000
--   player_reports.chat_body   الحد 5500 بدل 1000 (نسخة البلاغ مشفّرة أيضاً)
--   chat_send                  الحد 5500، ويقبل النص المشفّر فقط: القاعدة نفسها ترفض حفظ نص صريح.
-- حد 1000 حرف للاعب لم يتغير: يفحصه الخادم قبل التشفير.
--
-- قبل تشغيله: الرسائل القصيرة تعمل مشفّرة، والطويلة (نحو 350 حرفاً عربياً فأكثر) تُرفض ولا تُحفظ.
-- لا يغيّر أي رسالة موجودة: القديمة غير المشفّرة تبقى مقروءة حتى تُحذف بعد 60 يوماً.
-- لا يوجد فيه مفتاح، ولا دالة تقرأ معنى النص. يمكن تشغيله مرتين بلا ضرر.
-- لا تُعِد تشغيل 35 أو 37 أو 38 بعده: 35 و38 يعيدان chat_send القديمة، و37 يعيد حد 1000 لنسخة البلاغ.
-- التراجع: 39-rollback.sql
-- =============================================================================

BEGIN;
SET LOCAL lock_timeout = '3s';

DO $check$
begin
  if to_regprocedure('public.chat_set_block(integer,integer,boolean)') is null then
    raise exception 'توقف: شغّل 38-chat-block.sql أولاً. لم يتغير شيء.';
  end if;
end $check$;

ALTER TABLE public.chat_messages DROP CONSTRAINT IF EXISTS chat_messages_body_length;
ALTER TABLE public.chat_messages ADD CONSTRAINT chat_messages_body_length
  CHECK (char_length(body) BETWEEN 1 AND 5500);

ALTER TABLE public.player_reports DROP CONSTRAINT IF EXISTS player_reports_chat_check;
ALTER TABLE public.player_reports ADD CONSTRAINT player_reports_chat_check CHECK (
  (chat_conversation_id IS NULL AND chat_seq IS NULL AND chat_body IS NULL AND chat_sent_at IS NULL)
  OR (chat_conversation_id IS NOT NULL AND chat_seq IS NOT NULL AND chat_sent_at IS NOT NULL
      AND (chat_body IS NULL OR char_length(chat_body) <= 5500))
);

-- نص chat_send من الملف 38، مع تغيير فحص النص في أولها فقط.
CREATE OR REPLACE FUNCTION public.chat_send(
  p_sender integer, p_recipient integer, p_client_id uuid, p_body text
)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY INVOKER
 SET search_path = public, pg_temp
AS $function$
declare
  c     public.chat_conversations;
  m     public.chat_messages;
  v_now timestamptz;
  v_silent boolean;
begin
  if p_sender is null or p_recipient is null or p_sender = p_recipient or p_client_id is null
     or p_body is null or char_length(p_body) > 5500
     or p_body !~ '^v[0-9]{1,3}:[A-Za-z0-9_-]{16}:[A-Za-z0-9_-]{22}:[A-Za-z0-9_-]+$' then
    return jsonb_build_object('status', 'invalid');
  end if;

  -- طلبات المرسل نفسه واحداً بعد الآخر: لا يتجاوز المعدل ولا يكرّر رسالة بطلبين في اللحظة نفسها
  perform pg_advisory_xact_lock(34, p_sender);

  -- الرسالة نفسها من جهازه مرة ثانية: تُعاد كما حُفظت، حتى لو انتهت الصداقة بعدها
  select * into m from public.chat_messages where sender_id = p_sender and client_id = p_client_id;
  if found then
    if not exists (
      select 1 from public.chat_conversations
       where id = m.conversation_id
         and player_low = least(p_sender, p_recipient) and player_high = greatest(p_sender, p_recipient)
    ) then
      return jsonb_build_object('status', 'invalid');
    end if;
    return jsonb_build_object('status', 'duplicate', 'conversation_id', m.conversation_id,
                              'seq', m.seq, 'body', m.body, 'created_at', m.created_at);
  end if;

  -- المرسل نفسه حظر هذا اللاعب (من ملفه أو من الشات): لا يرسل حتى يلغي الحظر. هذا حظره هو، فيُقال له
  if exists (select 1 from public.player_blocks where blocker_id = p_sender and blocked_id = p_recipient)
     or exists (
       select 1 from public.chat_members me
         join public.chat_conversations k on k.id = me.conversation_id
        where me.player_id = p_sender and me.chat_blocked
          and k.player_low = least(p_sender, p_recipient) and k.player_high = greatest(p_sender, p_recipient)
     ) then
    return jsonb_build_object('status', 'blocked_by_me');
  end if;

  -- ليسا صديقين. ومن حظره المستقبل من ملفه (والحظر يحذف الصداقة) يأخذ الجواب نفسه، كأي غير صديق
  if exists (select 1 from public.player_blocks where blocker_id = p_recipient and blocked_id = p_sender)
     or not exists (
       select 1 from public.friendships
        where status = 'ACCEPTED'
          and ((user_id::text = p_sender::text and friend_id::text = p_recipient::text)
            or (user_id::text = p_recipient::text and friend_id::text = p_sender::text))
     ) then
    return jsonb_build_object('status', 'not_friends');
  end if;

  -- صديقان، والمستقبل حظره من الشات فقط: تُحفظ صامتة
  v_silent := exists (
    select 1 from public.chat_members other
      join public.chat_conversations k on k.id = other.conversation_id
     where other.player_id = p_recipient and other.chat_blocked
       and k.player_low = least(p_sender, p_recipient) and k.player_high = greatest(p_sender, p_recipient)
  );

  v_now := clock_timestamp();
  if (select count(*) from public.chat_messages
       where sender_id = p_sender and created_at > v_now - interval '1 minute') >= 20
     or (select count(*) from public.chat_messages
       where sender_id = p_sender and created_at > v_now - interval '1 hour') >= 300 then
    return jsonb_build_object('status', 'rate_limited');
  end if;

  insert into public.chat_conversations (player_low, player_high)
  values (least(p_sender, p_recipient), greatest(p_sender, p_recipient))
  on conflict (player_low, player_high) do nothing;

  -- قفل صف المحادثة: الأرقام متتابعة حتى لو أرسل الطرفان في اللحظة نفسها
  update public.chat_conversations
     set last_seq = last_seq + 1, last_message_at = clock_timestamp()
   where player_low = least(p_sender, p_recipient) and player_high = greatest(p_sender, p_recipient)
  returning * into strict c;

  insert into public.chat_members (conversation_id, player_id)
  values (c.id, p_sender), (c.id, p_recipient)
  on conflict (conversation_id, player_id) do nothing;

  insert into public.chat_messages
    (conversation_id, seq, sender_id, client_id, body, created_at, silent_blocked, hidden_for_recipient)
  values (c.id, c.last_seq, p_sender, p_client_id, p_body, c.last_message_at, v_silent, v_silent)
  returning * into strict m;

  -- الجواب نفسه للعادية والصامتة: الخادم نفسه لا يعرف من هنا أنها صامتة
  return jsonb_build_object('status', 'sent', 'conversation_id', m.conversation_id,
                            'seq', m.seq, 'body', m.body, 'created_at', m.created_at);
end $function$;

REVOKE ALL ON FUNCTION public.chat_send(integer, integer, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.chat_send(integer, integer, uuid, text) TO service_role;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- التحقق (قراءة فقط): صف واحد، والمتوقع:
-- wide_limits = 2، encrypted_only = true، browser_can_run = false، server_can_run = true
SELECT
  (SELECT count(*) FROM pg_constraint
    WHERE ((conname = 'chat_messages_body_length' AND conrelid = 'public.chat_messages'::regclass)
        OR (conname = 'player_reports_chat_check' AND conrelid = 'public.player_reports'::regclass))
      AND convalidated AND pg_get_constraintdef(oid) LIKE '%5500%') AS wide_limits,
  (SELECT prosrc LIKE '%^v[0-9]{1,3}:%' FROM pg_proc
    WHERE oid = 'public.chat_send(integer,integer,uuid,text)'::regprocedure) AS encrypted_only,
  has_function_privilege('anon', 'public.chat_send(integer,integer,uuid,text)', 'EXECUTE')
    OR has_function_privilege('authenticated', 'public.chat_send(integer,integer,uuid,text)', 'EXECUTE') AS browser_can_run,
  has_function_privilege('service_role', 'public.chat_send(integer,integer,uuid,text)', 'EXECUTE') AS server_can_run;
