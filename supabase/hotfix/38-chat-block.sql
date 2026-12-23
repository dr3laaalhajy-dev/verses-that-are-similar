-- =============================================================================
-- 38-chat-block.sql
--
-- لا يُشغَّل قبل المراجعة. يُشغَّل بعد 34 و35 (و37)، على matin-test أولاً، ثم على الإنتاج بموافقة.
-- لا يعدّل الملفين 34 و35: يضيف فوقهما.
--
-- الحظر داخل الشات، مثل واتساب:
--   chat_members.chat_blocked     هذا اللاعب حظر الطرف الآخر من الشات فقط. الصداقة وغيرها لا تتأثر.
--   chat_messages.silent_blocked  رسالة كتبها محظور: محفوظة عنده فقط، ولا تصل أبداً، حتى بعد إلغاء الحظر.
--   chat_send       من حظر لا يرسل حتى يلغي الحظر، ورسالة المحظور تُحفظ صامتة ويعود له جواب الإرسال العادي.
--   chat_set_block  يحظر من الشات أو يلغي الحظر.
--
-- كيف لا تصل الرسالة الصامتة: تُحفظ من البداية بعلامة "محذوفة عند المستقبل" (hidden_for_recipient)، وهي
-- علامة تستثنيها كل مسارات القراءة من قبل: القائمة وآخر رسالة وعدد غير المقروء والصفحات والتبليغ.
-- والقيد chat_messages_silent_hidden يمنع قاعدة البيانات من حفظ رسالة صامتة ظاهرة. لهذا لا تحتاج chat_list تغييراً.
--
-- حدود المعدل والطول والحذف بعد 60 يوماً تنطبق على الصامتة كغيرها. الرسائل الموجودة لا تتغير.
-- للخادم فقط (service_role). يمكن تشغيله مرتين بلا ضرر. التراجع: 38-rollback.sql
-- =============================================================================

BEGIN;
SET LOCAL lock_timeout = '3s';

ALTER TABLE public.chat_members  ADD COLUMN IF NOT EXISTS chat_blocked   boolean NOT NULL DEFAULT false;
ALTER TABLE public.chat_messages ADD COLUMN IF NOT EXISTS silent_blocked boolean NOT NULL DEFAULT false;

ALTER TABLE public.chat_messages DROP CONSTRAINT IF EXISTS chat_messages_silent_hidden;
ALTER TABLE public.chat_messages ADD CONSTRAINT chat_messages_silent_hidden
  CHECK (NOT silent_blocked OR hidden_for_recipient);

-- نص chat_send من الملف 35، مع تغيير فحص الحظر والصداقة وحفظ العلامة الصامتة فقط.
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

  -- المستقبل حظره من ملفه (والصداقة حُذفت): صامتة، بشرط أن بينهما محادثة من قبل.
  -- بلا محادثة سابقة يأخذ جواب "ليسا صديقين" كأي غريب، فلا يكشف أحد من حظره بتجربة الإرسال.
  v_silent := exists (select 1 from public.player_blocks where blocker_id = p_recipient and blocked_id = p_sender)
    and exists (
      select 1 from public.chat_conversations
       where player_low = least(p_sender, p_recipient) and player_high = greatest(p_sender, p_recipient)
    );

  if not v_silent then
    if not exists (
      select 1 from public.friendships
       where status = 'ACCEPTED'
         and ((user_id::text = p_sender::text and friend_id::text = p_recipient::text)
           or (user_id::text = p_recipient::text and friend_id::text = p_sender::text))
    ) then
      return jsonb_build_object('status', 'not_friends');
    end if;
    -- صديقان، والمستقبل حظره من الشات فقط: صامتة أيضاً
    v_silent := exists (
      select 1 from public.chat_members other
        join public.chat_conversations k on k.id = other.conversation_id
       where other.player_id = p_recipient and other.chat_blocked
         and k.player_low = least(p_sender, p_recipient) and k.player_high = greatest(p_sender, p_recipient)
    );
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

  insert into public.chat_messages
    (conversation_id, seq, sender_id, client_id, body, created_at, silent_blocked, hidden_for_recipient)
  values (c.id, c.last_seq, p_sender, p_client_id, p_body, c.last_message_at, v_silent, v_silent)
  returning * into strict m;

  -- الجواب نفسه للعادية والصامتة: الخادم نفسه لا يعرف من هنا أنها صامتة
  return jsonb_build_object('status', 'sent', 'conversation_id', m.conversation_id,
                            'seq', m.seq, 'body', m.body, 'created_at', m.created_at);
end $function$;

-- p_player يحظر p_other من الشات أو يلغي حظره. الجواب: ok أو not_allowed.
-- الحظر لصديق، أو لمن بينهما محادثة. إلغاء الحظر مسموح دائماً.
CREATE OR REPLACE FUNCTION public.chat_set_block(p_player integer, p_other integer, p_blocked boolean)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY INVOKER
 SET search_path = public, pg_temp
AS $function$
declare
  v_id bigint;
begin
  if p_player is null or p_other is null or p_player = p_other or p_blocked is null then
    return 'not_allowed';
  end if;

  select id into v_id from public.chat_conversations
   where player_low = least(p_player, p_other) and player_high = greatest(p_player, p_other);

  if v_id is null then
    if not p_blocked then
      return 'ok';
    end if;
    if not exists (
      select 1 from public.friendships
       where status = 'ACCEPTED'
         and ((user_id::text = p_player::text and friend_id::text = p_other::text)
           or (user_id::text = p_other::text and friend_id::text = p_player::text))
    ) then
      return 'not_allowed';
    end if;
    -- صديقان لم يتراسلا بعد: محادثة فارغة، لا تظهر في قائمة أي منهما
    insert into public.chat_conversations (player_low, player_high)
    values (least(p_player, p_other), greatest(p_player, p_other))
    on conflict (player_low, player_high) do nothing;
    select id into strict v_id from public.chat_conversations
     where player_low = least(p_player, p_other) and player_high = greatest(p_player, p_other);
    insert into public.chat_members (conversation_id, player_id)
    values (v_id, p_player), (v_id, p_other)
    on conflict (conversation_id, player_id) do nothing;
  end if;

  update public.chat_members set chat_blocked = p_blocked
   where conversation_id = v_id and player_id = p_player;
  return 'ok';
end $function$;

REVOKE ALL ON FUNCTION public.chat_send(integer, integer, uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.chat_set_block(integer, integer, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.chat_send(integer, integer, uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.chat_set_block(integer, integer, boolean) TO service_role;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- التحقق (قراءة فقط): صف واحد، والمتوقع:
-- new_columns = 2، silent_rule = true، safe_functions = 2، browser_can_run = false، server_can_run = true
SELECT
  (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public'
      AND (table_name, column_name) IN (('chat_members', 'chat_blocked'), ('chat_messages', 'silent_blocked'))) AS new_columns,
  EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chat_messages_silent_hidden'
      AND conrelid = 'public.chat_messages'::regclass AND convalidated) AS silent_rule,
  (SELECT count(*) FROM pg_proc WHERE oid IN ('public.chat_send(integer,integer,uuid,text)'::regprocedure, 'public.chat_set_block(integer,integer,boolean)'::regprocedure)
      AND NOT prosecdef AND 'search_path=public, pg_temp' = ANY (proconfig)) AS safe_functions,
  has_function_privilege('anon', 'public.chat_send(integer,integer,uuid,text)', 'EXECUTE')
    OR has_function_privilege('authenticated', 'public.chat_send(integer,integer,uuid,text)', 'EXECUTE')
    OR has_function_privilege('anon', 'public.chat_set_block(integer,integer,boolean)', 'EXECUTE')
    OR has_function_privilege('authenticated', 'public.chat_set_block(integer,integer,boolean)', 'EXECUTE') AS browser_can_run,
  has_function_privilege('service_role', 'public.chat_send(integer,integer,uuid,text)', 'EXECUTE')
    AND has_function_privilege('service_role', 'public.chat_set_block(integer,integer,boolean)', 'EXECUTE') AS server_can_run;
