-- =============================================================================
-- 37-chat-safety.sql
--
-- لا يُشغَّل قبل المراجعة. يُشغَّل بعد 34 و35 و36، على matin-test أولاً، ثم على الإنتاج بموافقة.
-- يحتاج أن يكون 13-reports-blocks.sql قد شُغّل قبله.
--
--   player_reports           4 أعمدة جديدة: رقم الرسالة المبلَّغ عنها، ونسخة منها يأخذها الخادم بنفسه.
--                            البلاغات الموجودة لا تتغير. بلاغ واحد لكل رسالة من كل لاعب.
--   chat_word_warnings       تنبيهات فلتر الكلمات: من، ولمن، ومتى، ونوع المخالفة. بلا نص الرسالة.
--   chat_warning_counts      عدد التنبيهات لكل لاعب، للوحة الإدارة. قراءة فقط.
--   chat_purge_old           يحذف دفعة من الرسائل التي مضى على إرسالها 60 يوماً. المدة مكتوبة داخلها،
--                            فلا يمكن لأي استدعاء أن يحذف رسالة أحدث. لا تعمل إلا من مهمة التنظيف اليومية.
--
-- قبل تشغيله: التبليغ عن رسالة يُرفض برسالة "حاول مرة أخرى"، والتنبيهات لا تُسجَّل، ولا تُحذف رسائل.
-- إرسال الرسائل والبلاغ عن لاعب يعملان كالمعتاد.
--
-- حذف الحساب: تنبيهات المرسل تُحذف معه، وتبقى تنبيهات غيره بلا معرّفه كمستقبل.
-- للخادم فقط (service_role): RLS بلا سياسات، ولا صلاحيات لـ anon أو authenticated.
-- يمكن تشغيله مرتين بلا ضرر. التراجع: 37-rollback.sql
-- =============================================================================

BEGIN;
SET LOCAL lock_timeout = '3s';

-- 1) الرسالة المبلَّغ عنها. بلا مفتاح أجنبي: النسخة تبقى بعد حذف الرسالة نفسها.
ALTER TABLE public.player_reports
  ADD COLUMN IF NOT EXISTS chat_conversation_id bigint,
  ADD COLUMN IF NOT EXISTS chat_seq             bigint,
  ADD COLUMN IF NOT EXISTS chat_body            text,         -- تصبح NULL بعد 6 أشهر من مراجعة البلاغ
  ADD COLUMN IF NOT EXISTS chat_sent_at         timestamptz;

ALTER TABLE public.player_reports DROP CONSTRAINT IF EXISTS player_reports_chat_check;
ALTER TABLE public.player_reports ADD CONSTRAINT player_reports_chat_check CHECK (
  (chat_conversation_id IS NULL AND chat_seq IS NULL AND chat_body IS NULL AND chat_sent_at IS NULL)
  OR (chat_conversation_id IS NOT NULL AND chat_seq IS NOT NULL AND chat_sent_at IS NOT NULL
      AND (chat_body IS NULL OR char_length(chat_body) <= 1000))
);

CREATE UNIQUE INDEX IF NOT EXISTS player_reports_chat_message_key
  ON public.player_reports (reporter_id, chat_conversation_id, chat_seq) WHERE chat_seq IS NOT NULL;

-- 2) تنبيهات الفلتر
CREATE TABLE IF NOT EXISTS public.chat_word_warnings (
  id           bigint      GENERATED ALWAYS AS IDENTITY,
  sender_id    integer     NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
  recipient_id integer     REFERENCES public.players(id) ON DELETE SET NULL,
  kind         text        NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chat_word_warnings_pkey PRIMARY KEY (id),
  CONSTRAINT chat_word_warnings_kind_format CHECK (kind ~ '^[a-z_]{1,30}$')
);
CREATE INDEX IF NOT EXISTS idx_chat_word_warnings_sender ON public.chat_word_warnings (sender_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_chat_word_warnings_recipient ON public.chat_word_warnings (recipient_id);
CREATE INDEX IF NOT EXISTS idx_chat_word_warnings_created ON public.chat_word_warnings (created_at);

ALTER TABLE public.chat_word_warnings ENABLE ROW LEVEL SECURITY;  -- بلا سياسات عن قصد
REVOKE ALL ON public.chat_word_warnings FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.chat_word_warnings TO service_role;

CREATE OR REPLACE FUNCTION public.chat_warning_counts(p_limit integer)
 RETURNS TABLE (sender_id integer, total bigint, kinds jsonb, last_at timestamptz)
 LANGUAGE sql
 STABLE
 SECURITY INVOKER
 SET search_path = public, pg_temp
AS $function$
  select k.sender_id, sum(k.n)::bigint, jsonb_object_agg(k.kind, k.n), max(k.last_at)
    from (
      select w.sender_id, w.kind, count(*) as n, max(w.created_at) as last_at
        from public.chat_word_warnings w
       group by w.sender_id, w.kind
    ) k
   group by k.sender_id
   order by 2 desc, 4 desc
   limit p_limit;
$function$;

-- 3) الحذف الفعلي بعد شهرين
CREATE INDEX IF NOT EXISTS idx_chat_messages_created ON public.chat_messages (created_at);

CREATE OR REPLACE FUNCTION public.chat_purge_old(p_limit integer)
 RETURNS integer
 LANGUAGE sql
 VOLATILE
 SECURITY INVOKER
 SET search_path = public, pg_temp
AS $function$
  with old as (
    select conversation_id, seq
      from public.chat_messages
     where created_at < now() - interval '60 days'
     order by created_at
     limit least(greatest(coalesce(p_limit, 0), 0), 5000)
       for update skip locked
  ), gone as (
    delete from public.chat_messages m
     using old
     where m.conversation_id = old.conversation_id and m.seq = old.seq
    returning 1
  )
  select count(*)::integer from gone;
$function$;

REVOKE ALL ON FUNCTION public.chat_warning_counts(integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.chat_purge_old(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.chat_warning_counts(integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.chat_purge_old(integer) TO service_role;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- التحقق (قراءة فقط): صف واحد، والمتوقع:
-- report_columns = 4، warnings_rls = true، browser_can_use = false، browser_can_run = false، server_can_run = true
SELECT
  (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'player_reports'
      AND column_name IN ('chat_conversation_id', 'chat_seq', 'chat_body', 'chat_sent_at')) AS report_columns,
  (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.chat_word_warnings'::regclass) AS warnings_rls,
  has_table_privilege('anon', 'public.chat_word_warnings', 'SELECT, INSERT, UPDATE, DELETE')
    OR has_table_privilege('authenticated', 'public.chat_word_warnings', 'SELECT, INSERT, UPDATE, DELETE') AS browser_can_use,
  has_function_privilege('anon', 'public.chat_purge_old(integer)', 'EXECUTE')
    OR has_function_privilege('authenticated', 'public.chat_purge_old(integer)', 'EXECUTE')
    OR has_function_privilege('anon', 'public.chat_warning_counts(integer)', 'EXECUTE')
    OR has_function_privilege('authenticated', 'public.chat_warning_counts(integer)', 'EXECUTE') AS browser_can_run,
  has_function_privilege('service_role', 'public.chat_purge_old(integer)', 'EXECUTE')
    AND has_function_privilege('service_role', 'public.chat_warning_counts(integer)', 'EXECUTE') AS server_can_run;
