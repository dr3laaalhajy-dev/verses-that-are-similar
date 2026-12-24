-- =============================================================================
-- 34-chat-tables.sql
--
-- لا يُشغَّل قبل المراجعة. يُشغَّل أولاً على matin-test، ثم على الإنتاج بموافقة.
--
-- أربعة جداول جديدة فارغة للمحادثات بين الأصدقاء. لا يلمس أي جدول أو بيانات موجودة.
--   chat_conversations  محادثة واحدة لكل لاعبَين (الأصغر رقماً ثم الأكبر)، وآخر رقم رسالة فيها
--   chat_members        لكل لاعب في المحادثة: آخر ما وصله، وآخر ما قرأه، و"محذوفة عنده حتى رقم"
--   chat_messages       الرسائل برقم متسلسل داخل كل محادثة (1، 2، 3...)
--   chat_settings       إعدادات اللاعب: إخفاء "قُرئت" (لا مسار يغيّرها بعد)
--
-- النص محفوظ كما هو، بلا تشفير (التشفير مؤجل للمرحلة 3).
-- حذف الحساب (حذف صف players) يحذف محادثاته ورسائلها عند الطرفين (ON DELETE CASCADE).
--
-- الوصول من الخادم فقط (service_role): RLS مفعّل بلا سياسات، ولا صلاحيات لـ anon أو authenticated،
-- ولا تُضاف الجداول إلى Realtime. يمكن تشغيله مرتين بلا ضرر.
-- التراجع: 34-rollback.sql (يحذف كل الرسائل). بعده يُشغَّل 35 ثم 36.
-- =============================================================================

BEGIN;
SET LOCAL lock_timeout = '3s';

CREATE TABLE IF NOT EXISTS public.chat_conversations (
  id              bigint      GENERATED ALWAYS AS IDENTITY,
  player_low      integer     NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
  player_high     integer     NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
  last_seq        bigint      NOT NULL DEFAULT 0,
  last_message_at timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chat_conversations_pkey PRIMARY KEY (id),
  CONSTRAINT chat_conversations_pair_key UNIQUE (player_low, player_high),
  CONSTRAINT chat_conversations_pair_order CHECK (player_low < player_high)
);
CREATE INDEX IF NOT EXISTS idx_chat_conversations_player_high ON public.chat_conversations (player_high);

CREATE TABLE IF NOT EXISTS public.chat_members (
  conversation_id bigint  NOT NULL REFERENCES public.chat_conversations(id) ON DELETE CASCADE,
  player_id       integer NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
  delivered_seq   bigint  NOT NULL DEFAULT 0,   -- آخر رسالة وصلت إلى جهازه
  read_seq        bigint  NOT NULL DEFAULT 0,   -- آخر رسالة قرأها
  cleared_seq     bigint  NOT NULL DEFAULT 0,   -- حذف المحادثة من عنده: لا يرى هذا الرقم وما قبله
  CONSTRAINT chat_members_pkey PRIMARY KEY (conversation_id, player_id)
);
CREATE INDEX IF NOT EXISTS idx_chat_members_player_id ON public.chat_members (player_id);

CREATE TABLE IF NOT EXISTS public.chat_messages (
  conversation_id      bigint      NOT NULL REFERENCES public.chat_conversations(id) ON DELETE CASCADE,
  seq                  bigint      NOT NULL,
  sender_id            integer     NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
  client_id            uuid        NOT NULL,                 -- رقم من الجهاز: إعادة الإرسال لا تكرّر الرسالة
  body                 text        NOT NULL,
  hidden_for_sender    boolean     NOT NULL DEFAULT false,   -- "حذف لي" عند المرسل
  hidden_for_recipient boolean     NOT NULL DEFAULT false,   -- "حذف لي" عند المستقبل
  created_at           timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chat_messages_pkey PRIMARY KEY (conversation_id, seq),
  CONSTRAINT chat_messages_client_key UNIQUE (sender_id, client_id),
  CONSTRAINT chat_messages_body_length CHECK (char_length(body) BETWEEN 1 AND 1000)
);
-- لحساب معدل الإرسال
CREATE INDEX IF NOT EXISTS idx_chat_messages_sender_created ON public.chat_messages (sender_id, created_at);

CREATE TABLE IF NOT EXISTS public.chat_settings (
  player_id          integer     NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
  hide_read_receipts boolean     NOT NULL DEFAULT false,
  updated_at         timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chat_settings_pkey PRIMARY KEY (player_id)
);

ALTER TABLE public.chat_conversations ENABLE ROW LEVEL SECURITY;  -- بلا سياسات عن قصد
ALTER TABLE public.chat_members       ENABLE ROW LEVEL SECURITY;  -- بلا سياسات عن قصد
ALTER TABLE public.chat_messages      ENABLE ROW LEVEL SECURITY;  -- بلا سياسات عن قصد
ALTER TABLE public.chat_settings      ENABLE ROW LEVEL SECURITY;  -- بلا سياسات عن قصد

REVOKE ALL ON public.chat_conversations, public.chat_members, public.chat_messages, public.chat_settings
  FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE
  ON public.chat_conversations, public.chat_members, public.chat_messages, public.chat_settings
  TO service_role;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- التحقق (قراءة فقط): 4 صفوف، وفي كل صف rls = true و policies = 0 و browser_can_use = false
-- و server_can_write = true و in_realtime = false
SELECT c.relname AS table_name,
       c.relrowsecurity AS rls,
       (SELECT count(*) FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = c.relname) AS policies,
       has_table_privilege('anon', c.oid, 'SELECT, INSERT, UPDATE, DELETE')
         OR has_table_privilege('authenticated', c.oid, 'SELECT, INSERT, UPDATE, DELETE') AS browser_can_use,
       has_table_privilege('service_role', c.oid, 'INSERT') AS server_can_write,
       EXISTS (SELECT 1 FROM pg_publication_tables t WHERE t.pubname = 'supabase_realtime'
                AND t.schemaname = 'public' AND t.tablename = c.relname) AS in_realtime
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relname IN ('chat_conversations', 'chat_members', 'chat_messages', 'chat_settings')
ORDER BY c.relname;
