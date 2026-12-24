-- =============================================================================
-- 41-chat-deleted-evidence.sql
--
-- لا يُشغَّل قبل المراجعة. يُشغَّل بعد 40، على matin-test أولاً، ثم على الإنتاج بموافقة.
--
-- "حذف عند الطرفين" يُخفي الرسالة فوراً عند الاثنين، ويبقى نصها المشفّر هنا 72 ساعة دليلاً إن بُلّغ عنها.
--   chat_deleted_texts   النص المشفّر كما كان، ووقت حذفه. صف واحد لكل رسالة محذوفة عند الطرفين.
--
-- جدول منفصل عن قصد: كل ما يقرأ chat_messages (القائمة، المحادثة، البحث، الردود) يجد علامة v0:deleted فقط.
-- يقرؤه مسار واحد في الخادم: بلاغ مستقبل الرسالة. ينسخ النص مشفّراً إلى البلاغ، ولا يعيده لأحد من اللاعبين.
-- بعد 72 ساعة يرفض الخادم قراءته، وتحذفه مهمة cleanup-deleted اليومية (أي خلال 72 إلى 96 ساعة فعلياً).
-- النسخة التي في بلاغ لا تتأثر بذلك: مدتها مدة البلاغ.
--
-- قبل تشغيله: "حذف عند الطرفين" يُرفض برسالة "حاول مرة أخرى"، فلا يُحذف نص بلا دليل. باقي الشات يعمل.
-- لا يغيّر جدولاً موجوداً ولا رسالة ولا دالة. ما حُذف قبل تشغيله لا نسخة له.
-- للخادم فقط (service_role): RLS بلا سياسات، ولا صلاحيات لـ anon أو authenticated.
-- يمكن تشغيله مرتين بلا ضرر. التراجع: 41-rollback.sql
-- =============================================================================

BEGIN;
SET LOCAL lock_timeout = '3s';

-- تُحذف النسخة أيضاً مع الرسالة نفسها (بعد 60 يوماً، أو عند حذف الحساب)
CREATE TABLE IF NOT EXISTS public.chat_deleted_texts (
  conversation_id bigint      NOT NULL,
  seq             bigint      NOT NULL,
  body            text        NOT NULL,
  deleted_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chat_deleted_texts_pkey PRIMARY KEY (conversation_id, seq),
  CONSTRAINT chat_deleted_texts_message_fkey FOREIGN KEY (conversation_id, seq)
    REFERENCES public.chat_messages (conversation_id, seq) ON DELETE CASCADE,
  CONSTRAINT chat_deleted_texts_body_length CHECK (char_length(body) BETWEEN 1 AND 5500)
);
CREATE INDEX IF NOT EXISTS idx_chat_deleted_texts_deleted ON public.chat_deleted_texts (deleted_at);

ALTER TABLE public.chat_deleted_texts ENABLE ROW LEVEL SECURITY;  -- بلا سياسات عن قصد
REVOKE ALL ON public.chat_deleted_texts FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.chat_deleted_texts TO service_role;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- التحقق (قراءة فقط): صف واحد، والمتوقع:
-- new_columns = 4، rls = true، policies = 0، in_realtime = 0، browser_can_use = false، server_can_use = true
SELECT
  (SELECT count(*) FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'chat_deleted_texts') AS new_columns,
  (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.chat_deleted_texts'::regclass) AS rls,
  (SELECT count(*) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'chat_deleted_texts') AS policies,
  (SELECT count(*) FROM pg_publication_tables WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public' AND tablename = 'chat_deleted_texts') AS in_realtime,
  has_table_privilege('anon', 'public.chat_deleted_texts', 'SELECT, INSERT, UPDATE, DELETE')
    OR has_table_privilege('authenticated', 'public.chat_deleted_texts', 'SELECT, INSERT, UPDATE, DELETE') AS browser_can_use,
  has_table_privilege('service_role', 'public.chat_deleted_texts', 'SELECT')
    AND has_table_privilege('service_role', 'public.chat_deleted_texts', 'INSERT')
    AND has_table_privilege('service_role', 'public.chat_deleted_texts', 'UPDATE')
    AND has_table_privilege('service_role', 'public.chat_deleted_texts', 'DELETE') AS server_can_use;
