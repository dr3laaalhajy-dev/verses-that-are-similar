-- =============================================================================
-- 38-rollback.sql
--
-- يتراجع عن 38-chat-block.sql، ويعيد chat_send كما هي في الملف 35 حرفياً.
-- يُلغى كل حظر من الشات: من كان محظوراً منه فقط تعود رسائله الجديدة تصل. حظر اللاعب من ملفه لا يتأثر،
-- ويعود المحظور منه يتلقى رفضاً بدل الإرسال الصامت.
-- الرسائل الصامتة المحفوظة لا تظهر لمن حظر حتى بعد التراجع (تبقى hidden_for_recipient = true)، لكن قد
-- تظهر عند مرسلها "وصلت" أو "قُرئت"، لأن العلامة التي تميّزها حُذفت.
-- =============================================================================

BEGIN;
SET LOCAL lock_timeout = '3s';

DROP FUNCTION IF EXISTS public.chat_set_block(integer, integer, boolean);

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

  if exists (
    select 1 from public.player_blocks
     where (blocker_id = p_sender and blocked_id = p_recipient)
        or (blocker_id = p_recipient and blocked_id = p_sender)
  ) then
    return jsonb_build_object('status', 'blocked');
  end if;

  if not exists (
    select 1 from public.friendships
     where status = 'ACCEPTED'
       and ((user_id::text = p_sender::text and friend_id::text = p_recipient::text)
         or (user_id::text = p_recipient::text and friend_id::text = p_sender::text))
  ) then
    return jsonb_build_object('status', 'not_friends');
  end if;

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

  insert into public.chat_messages (conversation_id, seq, sender_id, client_id, body, created_at)
  values (c.id, c.last_seq, p_sender, p_client_id, p_body, c.last_message_at)
  returning * into strict m;

  return jsonb_build_object('status', 'sent', 'conversation_id', m.conversation_id,
                            'seq', m.seq, 'body', m.body, 'created_at', m.created_at);
end $function$;

REVOKE ALL ON FUNCTION public.chat_send(integer, integer, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.chat_send(integer, integer, uuid, text) TO service_role;

ALTER TABLE public.chat_messages DROP CONSTRAINT IF EXISTS chat_messages_silent_hidden;
ALTER TABLE public.chat_messages DROP COLUMN IF EXISTS silent_blocked;
ALTER TABLE public.chat_members  DROP COLUMN IF EXISTS chat_blocked;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- التحقق (قراءة فقط): المتوقع true
SELECT to_regprocedure('public.chat_set_block(integer,integer,boolean)') IS NULL
   AND to_regprocedure('public.chat_send(integer,integer,uuid,text)') IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public'
                    AND (table_name, column_name) IN (('chat_members', 'chat_blocked'), ('chat_messages', 'silent_blocked'))) AS removed;
