-- =============================================================================
-- 37-rollback.sql
--
-- يتراجع عن 37-chat-safety.sql. يحذف نهائياً: نسخ الرسائل المبلَّغ عنها، وسجل تنبيهات الفلتر.
-- البلاغات نفسها تبقى (السبب والملاحظة والحالة)، لكنها تظهر كبلاغات عادية عن اللاعب.
-- بعده: التبليغ عن رسالة يتوقف، ولا تُحذف الرسائل القديمة فعلياً (تبقى مخفية بعد 60 يوماً).
-- =============================================================================

BEGIN;
SET LOCAL lock_timeout = '3s';

DROP FUNCTION IF EXISTS public.chat_purge_old(integer);
DROP FUNCTION IF EXISTS public.chat_warning_counts(integer);
DROP INDEX IF EXISTS public.idx_chat_messages_created;
DROP TABLE IF EXISTS public.chat_word_warnings;

DROP INDEX IF EXISTS public.player_reports_chat_message_key;
ALTER TABLE public.player_reports DROP CONSTRAINT IF EXISTS player_reports_chat_check;
ALTER TABLE public.player_reports
  DROP COLUMN IF EXISTS chat_conversation_id,
  DROP COLUMN IF EXISTS chat_seq,
  DROP COLUMN IF EXISTS chat_body,
  DROP COLUMN IF EXISTS chat_sent_at;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- التحقق (قراءة فقط): المتوقع true
SELECT to_regclass('public.chat_word_warnings') IS NULL
   AND NOT EXISTS (SELECT 1 FROM information_schema.columns
                    WHERE table_schema = 'public' AND table_name = 'player_reports' AND column_name LIKE 'chat\_%') AS removed;
