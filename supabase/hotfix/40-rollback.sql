-- =============================================================================
-- 40-rollback.sql
--
-- يتراجع عن 40-chat-features.sql: يحذف الأعمدة الخمسة، ومعها الردود (الاقتباس فقط) والتفاعلات والكتم والتثبيت.
-- الرسائل نفسها تبقى. ما حُذف عند الطرفين لا يعود: نصه لم يعد محفوظاً.
-- بعده يعمل الشات بلا هذه الميزات، وتختفي أزرارها.
-- =============================================================================

BEGIN;
SET LOCAL lock_timeout = '3s';

ALTER TABLE public.chat_messages DROP CONSTRAINT IF EXISTS chat_messages_extras_check;
ALTER TABLE public.chat_messages
  DROP COLUMN IF EXISTS reply_seq,
  DROP COLUMN IF EXISTS sender_reaction,
  DROP COLUMN IF EXISTS recipient_reaction;
ALTER TABLE public.chat_members
  DROP COLUMN IF EXISTS muted,
  DROP COLUMN IF EXISTS pinned;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- التحقق (قراءة فقط): المتوقع 0
SELECT count(*) AS left_columns FROM information_schema.columns WHERE table_schema = 'public'
  AND (table_name, column_name) IN (('chat_messages', 'reply_seq'), ('chat_messages', 'sender_reaction'),
    ('chat_messages', 'recipient_reaction'), ('chat_members', 'muted'), ('chat_members', 'pinned'));
