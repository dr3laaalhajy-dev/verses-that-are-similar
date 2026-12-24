-- =============================================================================
-- 40-chat-features.sql
--
-- لا يُشغَّل قبل المراجعة. يُشغَّل بعد 39، على matin-test أولاً، ثم على الإنتاج بموافقة.
-- من شغّل النسخة الأولى من هذا الملف (فيها عمود muted) يشغّل هذه فوقها: تنقل الكتم وتحذف العمود القديم.
--
-- أعمدة جديدة فقط. لا جدول جديد، ولا دالة جديدة أو معدّلة، ولا يتغير نص أي رسالة، ولا صلاحية.
--   chat_conversations.live_key       اسم سري عشوائي (64 خانة) لقناة التحديث الفوري لكل محادثة.
--                                     يعطيه الخادم لعضوي المحادثة فقط. الإشارة التي تمر فيها فارغة.
--   chat_members.muted_until          كتم إشعارات المحادثة عند هذا اللاعب حتى هذا الوقت. فارغ = بلا كتم.
--                                     "دائماً" تُحفظ بسنة 9999. العدّاد والرسائل لا تتأثر.
--   chat_members.open_until           المحادثة مفتوحة أمامه الآن: لا إشعار حتى هذا الوقت (دقيقة وربع، تتجدد)
--   chat_members.pinned               تثبيت المحادثة أعلى قائمته
--   chat_messages.reply_seq           رقم الرسالة التي يرد عليها، في المحادثة نفسها
--   chat_messages.sender_reaction     تفاعل المرسل على الرسالة (0 = لا شيء، ومن 1 إلى 6 أيقونة)
--   chat_messages.recipient_reaction  تفاعل المستقبل عليها
--
-- الحذف عند الطرفين لا يحتاج عموداً: يضع الخادم علامة v0:deleted مكان النص المشفّر، فلا يبقى النص.
-- جداول الشات لا تُضاف إلى Realtime، والوصول إليها للخادم فقط كما في 34.
-- قبل تشغيله يعمل الشات بالتحديث كل 10 ثوانٍ، وتبقى أزرار هذه الميزات مخفية.
-- يمكن تشغيله مرتين بلا ضرر. التراجع: 40-rollback.sql
-- =============================================================================

BEGIN;
SET LOCAL lock_timeout = '3s';

-- لكل محادثة موجودة أو جديدة اسم مختلف، تولّده القاعدة نفسها
ALTER TABLE public.chat_conversations
  ADD COLUMN IF NOT EXISTS live_key text NOT NULL
    DEFAULT replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');

ALTER TABLE public.chat_members
  ADD COLUMN IF NOT EXISTS muted_until timestamptz,
  ADD COLUMN IF NOT EXISTS open_until  timestamptz,
  ADD COLUMN IF NOT EXISTS pinned      boolean NOT NULL DEFAULT false;

ALTER TABLE public.chat_messages
  ADD COLUMN IF NOT EXISTS reply_seq          bigint,
  ADD COLUMN IF NOT EXISTS sender_reaction    smallint NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS recipient_reaction smallint NOT NULL DEFAULT 0;

ALTER TABLE public.chat_messages DROP CONSTRAINT IF EXISTS chat_messages_extras_check;
ALTER TABLE public.chat_messages ADD CONSTRAINT chat_messages_extras_check CHECK (
  sender_reaction BETWEEN 0 AND 6 AND recipient_reaction BETWEEN 0 AND 6
  AND (reply_seq IS NULL OR (reply_seq > 0 AND reply_seq < seq))
);

-- النسخة الأولى من هذا الملف فقط: من كتم محادثة تبقى مكتومة عنده دائماً
DO $move$
begin
  if exists (select 1 from information_schema.columns
              where table_schema = 'public' and table_name = 'chat_members' and column_name = 'muted') then
    execute $q$update public.chat_members set muted_until = '9999-12-31T00:00:00Z' where muted and muted_until is null$q$;
    execute 'alter table public.chat_members drop column muted';
  end if;
end $move$;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- التحقق (قراءة فقط): صف واحد، والمتوقع:
-- new_columns = 7، old_column = 0، same_keys = 0، limits = true، unsafe_functions = 0، in_realtime = 0،
-- browser_can_use = false، server_can_write = true
SELECT
  (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public'
      AND (table_name, column_name) IN (('chat_conversations', 'live_key'), ('chat_members', 'muted_until'), ('chat_members', 'open_until'), ('chat_members', 'pinned'),
        ('chat_messages', 'reply_seq'), ('chat_messages', 'sender_reaction'), ('chat_messages', 'recipient_reaction'))) AS new_columns,
  (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public'
      AND table_name = 'chat_members' AND column_name = 'muted') AS old_column,
  (SELECT count(*) - count(DISTINCT live_key) FROM public.chat_conversations) AS same_keys,
  EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chat_messages_extras_check'
      AND conrelid = 'public.chat_messages'::regclass AND convalidated) AS limits,
  (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname IN ('chat_send', 'chat_list', 'chat_set_block')
      AND (p.prosecdef OR NOT coalesce('search_path=public, pg_temp' = ANY (p.proconfig), false))) AS unsafe_functions,
  (SELECT count(*) FROM pg_publication_tables WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public' AND tablename LIKE 'chat\_%') AS in_realtime,
  (SELECT bool_or(has_table_privilege(r, t, 'SELECT, INSERT, UPDATE, DELETE'))
     FROM unnest(ARRAY['anon', 'authenticated']) r,
          unnest(ARRAY['public.chat_conversations', 'public.chat_members', 'public.chat_messages', 'public.chat_settings']) t) AS browser_can_use,
  (SELECT bool_and(has_table_privilege('service_role', t, 'UPDATE'))
     FROM unnest(ARRAY['public.chat_conversations', 'public.chat_members', 'public.chat_messages']) t) AS server_can_write;
