-- =============================================================================
-- 39-rollback.sql
--
-- التراجع عن 39-chat-encryption.sql. لا يُشغَّل إلا عند الحاجة، ويحتاج أن يكون 38 قد شُغّل.
--
-- يعيد chat_send كما هي في الملف 38: حد 1000، وتقبل النص الصريح.
-- لا يعيد حد 1000 إلى الجدولين عن قصد: القيد يفشل إن وُجدت رسالة مشفّرة أطول، والحد الأوسع لا يضر.
-- لا يحذف ولا يغيّر أي رسالة. ولا يفك التشفير: الرسائل المشفّرة تحتاج الخادم الجديد ومفتاحه لتُقرأ.
-- يمكن تشغيله مرتين بلا ضرر.
-- =============================================================================

BEGIN;
SET LOCAL lock_timeout = '3s';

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
     or p_body is null or p_body !~ '\S' or char_length(p_body) > 1000 then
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
-- back_to_38 = true، browser_can_run = false، server_can_run = true
SELECT
  (SELECT prosrc LIKE '%char_length(p_body) > 1000%' FROM pg_proc
    WHERE oid = 'public.chat_send(integer,integer,uuid,text)'::regprocedure) AS back_to_38,
  has_function_privilege('anon', 'public.chat_send(integer,integer,uuid,text)', 'EXECUTE')
    OR has_function_privilege('authenticated', 'public.chat_send(integer,integer,uuid,text)', 'EXECUTE') AS browser_can_run,
  has_function_privilege('service_role', 'public.chat_send(integer,integer,uuid,text)', 'EXECUTE') AS server_can_run;
