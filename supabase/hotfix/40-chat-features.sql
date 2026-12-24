-- =============================================================================
-- 40-chat-features.sql
--
-- لا يُشغَّل قبل المراجعة. يُشغَّل بعد 39، على matin-test أولاً، ثم على الإنتاج بموافقة.
--
-- أعمدة جديدة فقط، فارغة عند كل الرسائل والمحادثات الموجودة. لا دالة تتغير، ولا رسالة، ولا صلاحية.
--   chat_messages.reply_seq           رقم الرسالة التي يرد عليها، في المحادثة نفسها
--   chat_messages.sender_reaction     تفاعل المرسل على الرسالة (0 = لا شيء، ومن 1 إلى 6 أيقونة)
--   chat_messages.recipient_reaction  تفاعل المستقبل عليها
--   chat_members.muted                كتم إشعارات هذه المحادثة عند هذا اللاعب
--   chat_members.pinned               تثبيتها أعلى قائمته
--
-- الحذف عند الطرفين لا يحتاج عموداً: يضع الخادم علامة v0:deleted مكان النص المشفّر، فلا يبقى النص.
-- قبل تشغيله يعمل الشات كما كان، وتبقى أزرار هذه الميزات مخفية.
-- الصلاحيات للخادم فقط كما في 34. يمكن تشغيله مرتين بلا ضرر. التراجع: 40-rollback.sql
-- =============================================================================

BEGIN;
SET LOCAL lock_timeout = '3s';

ALTER TABLE public.chat_messages
  ADD COLUMN IF NOT EXISTS reply_seq          bigint,
  ADD COLUMN IF NOT EXISTS sender_reaction    smallint NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS recipient_reaction smallint NOT NULL DEFAULT 0;

ALTER TABLE public.chat_messages DROP CONSTRAINT IF EXISTS chat_messages_extras_check;
ALTER TABLE public.chat_messages ADD CONSTRAINT chat_messages_extras_check CHECK (
  sender_reaction BETWEEN 0 AND 6 AND recipient_reaction BETWEEN 0 AND 6
  AND (reply_seq IS NULL OR (reply_seq > 0 AND reply_seq < seq))
);

ALTER TABLE public.chat_members
  ADD COLUMN IF NOT EXISTS muted  boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS pinned boolean NOT NULL DEFAULT false;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- التحقق (قراءة فقط): صف واحد، والمتوقع:
-- new_columns = 5، limits = true، browser_can_use = false، server_can_write = true
SELECT
  (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public'
      AND (table_name, column_name) IN (('chat_messages', 'reply_seq'), ('chat_messages', 'sender_reaction'),
        ('chat_messages', 'recipient_reaction'), ('chat_members', 'muted'), ('chat_members', 'pinned'))) AS new_columns,
  EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chat_messages_extras_check'
      AND conrelid = 'public.chat_messages'::regclass AND convalidated) AS limits,
  has_table_privilege('anon', 'public.chat_messages', 'SELECT, INSERT, UPDATE, DELETE')
    OR has_table_privilege('authenticated', 'public.chat_messages', 'SELECT, INSERT, UPDATE, DELETE')
    OR has_table_privilege('anon', 'public.chat_members', 'SELECT, INSERT, UPDATE, DELETE')
    OR has_table_privilege('authenticated', 'public.chat_members', 'SELECT, INSERT, UPDATE, DELETE') AS browser_can_use,
  has_table_privilege('service_role', 'public.chat_messages', 'UPDATE')
    AND has_table_privilege('service_role', 'public.chat_members', 'UPDATE') AS server_can_write;
