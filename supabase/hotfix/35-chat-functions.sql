-- =============================================================================
-- 35-chat-functions.sql
--
-- لا يُشغَّل قبل المراجعة. يُشغَّل بعد 34-chat-tables.sql، على matin-test أولاً، ثم على الإنتاج بموافقة.
--
--   chat_send  الطريق الوحيد لحفظ رسالة. في عملية واحدة: تكرار، حظر، صداقة، معدل، ثم حفظ.
--              أي عطل في القراءة (مثل غياب جدول الحظر) يوقف الدالة بخطأ، فلا تُحفظ الرسالة.
--   chat_list  قائمة محادثات اللاعب: آخر رسالة يراها، وعدد غير المقروء. قراءة فقط.
--
-- الحدود: 1000 حرف للرسالة، و20 رسالة في الدقيقة، و300 في الساعة لكل لاعب، في كل محادثاته معاً.
--
-- للخادم فقط: صلاحية التشغيل مسحوبة من PUBLIC و anon و authenticated. والدالتان SECURITY INVOKER:
-- لا تعطيان من يشغّلهما أي صلاحية إضافية على الجداول. يمكن تشغيل الملف مرتين بلا ضرر.
-- التراجع: 35-rollback.sql
-- =============================================================================

BEGIN;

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

-- المحادثة التي لا يرى اللاعب فيها أي رسالة (حذفها، أو كل رسائلها أقدم من p_since) لا تظهر.
CREATE OR REPLACE FUNCTION public.chat_list(p_player integer, p_since timestamptz, p_limit integer)
 RETURNS TABLE (
   conversation_id     bigint,
   other_id            integer,
   seq                 bigint,
   sender_id           integer,
   body                text,
   created_at          timestamptz,
   unread              bigint,
   delivered_seq       bigint,
   other_delivered_seq bigint,
   other_read_seq      bigint
 )
 LANGUAGE sql
 STABLE
 SECURITY INVOKER
 SET search_path = public, pg_temp
AS $function$
  select me.conversation_id, other.player_id, last.seq, last.sender_id, last.body, last.created_at,
         (select count(*) from public.chat_messages u
           where u.conversation_id = me.conversation_id
             and u.seq > greatest(me.read_seq, me.cleared_seq)
             and u.sender_id <> p_player
             and not u.hidden_for_recipient
             and u.created_at >= p_since),
         me.delivered_seq, other.delivered_seq, other.read_seq
    from public.chat_members me
    join public.chat_members other
      on other.conversation_id = me.conversation_id and other.player_id <> me.player_id
    join lateral (
      select m.seq, m.sender_id, m.body, m.created_at
        from public.chat_messages m
       where m.conversation_id = me.conversation_id
         and m.seq > me.cleared_seq
         and m.created_at >= p_since
         and not (case when m.sender_id = p_player then m.hidden_for_sender else m.hidden_for_recipient end)
       order by m.seq desc
       limit 1
    ) last on true
   where me.player_id = p_player
   order by last.created_at desc
   limit p_limit;
$function$;

REVOKE ALL ON FUNCTION public.chat_send(integer, integer, uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.chat_list(integer, timestamptz, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.chat_send(integer, integer, uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.chat_list(integer, timestamptz, integer) TO service_role;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- التحقق (قراءة فقط): صفان، وفي كل صف browser_can_run = false و server_can_run = true
SELECT p.proname AS function_name,
       has_function_privilege('anon', p.oid, 'EXECUTE')
         OR has_function_privilege('authenticated', p.oid, 'EXECUTE') AS browser_can_run,
       has_function_privilege('service_role', p.oid, 'EXECUTE') AS server_can_run
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public' AND p.proname IN ('chat_send', 'chat_list')
ORDER BY p.proname;
