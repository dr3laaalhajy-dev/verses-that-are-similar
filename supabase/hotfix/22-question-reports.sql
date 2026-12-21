-- =============================================================================
-- 22-question-reports.sql
--
-- لا يُشغَّل الآن. يُشغَّل أولاً على matin-test، ثم على الإنتاج لاحقاً وبموافقة.
--
-- جدول جديد لميزة «بلّغ عن خطأ بالسؤال»:
--   question_reports  بلاغات اللاعبين عن أخطاء في الأسئلة (تراجعها الإدارة)
--
-- question_id من نوع text لأن مصادر الأسئلة مختلفة المفتاح (question_source):
--   challenges          integer (SERIAL)
--   who_am_i_questions  uuid
--   static              سؤال من كود التطبيق لا من القاعدة، ومعرّفه مفتاح نصي:
--                         ayah:2:42            أكمل الآية (السورة 2، الآية 42)
--                         ayah:2:42:surah      ما اسم السورة، لنفس الآية
--                         figh/tahara/1#4      سؤال إسلامي (القسم/الموضوع/المستوى#الترتيب)
--                         default:3            القائمة الاحتياطية بلا اتصال
-- القيد question_reports_question_id_format يضمن أن شكل المعرّف يطابق مصدره. لا مفتاح أجنبي
-- (أكثر من مصدر). سؤال القاعدة: الخادم يتحقق من وجوده ويحفظ نصه منها. سؤال static: نصه
-- (question_text) وإجابته الصحيحة (question_answer) يأتيان من جهاز اللاعب، ويُنظّفان ويُقصّان.
-- النص المحفوظ يبقى حتى لو حُذف السؤال أو تغيّر لاحقاً.
-- players.id و admins.id من نوع integer (SERIAL)، كما في 13-reports-blocks.sql.
--
-- حذف الحساب: بلاغات اللاعب المحذوف تبقى للإدارة بلا معرّفه (reporter_id يصبح NULL).
--
-- الوصول من الخادم فقط (مفتاح الخدمة): RLS مفعّل بلا سياسات، ولا صلاحيات لـ anon أو
-- authenticated.
-- إن سبق تشغيل نسخة أقدم من هذا الملف فالجدول القديم لا يتغيّر: شغّل 22-rollback.sql أولاً.
-- كله داخل معاملة واحدة، و IF NOT EXISTS في كل مكان: يمكن تشغيله مرتين بلا ضرر.
-- =============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.question_reports (
  id              uuid        NOT NULL DEFAULT gen_random_uuid(),
  reporter_id     integer     REFERENCES public.players(id) ON DELETE SET NULL,
  question_id     text        NOT NULL,
  question_source text        NOT NULL,
  question_text   text        NOT NULL DEFAULT '',
  question_answer text,
  reason          text        NOT NULL,
  note            text,
  status          text        NOT NULL DEFAULT 'new',
  created_at      timestamptz NOT NULL DEFAULT now(),
  reviewed_at     timestamptz,
  reviewed_by     integer     REFERENCES public.admins(id) ON DELETE SET NULL,
  CONSTRAINT question_reports_pkey PRIMARY KEY (id),
  CONSTRAINT question_reports_source_check
    CHECK (question_source IN ('challenges', 'who_am_i_questions', 'static')),
  CONSTRAINT question_reports_question_id_format CHECK (
    (question_source = 'challenges' AND question_id ~ '^[1-9][0-9]{0,9}$')
    OR (question_source = 'who_am_i_questions'
        AND question_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
    OR (question_source = 'static' AND (
        question_id ~ '^ayah:[1-9][0-9]{0,2}:[1-9][0-9]{0,2}(:surah)?$'
        OR question_id ~ '^[a-z]{1,20}/[A-Za-z0-9_-]{1,60}/[a-z0-9]{1,10}#[0-9]{1,5}$'
        OR question_id ~ '^default:[1-9][0-9]{0,4}$'))
  ),
  CONSTRAINT question_reports_text_length CHECK (char_length(question_text) <= 500),
  CONSTRAINT question_reports_answer_check
    CHECK (question_answer IS NULL OR (question_source = 'static' AND char_length(question_answer) <= 500)),
  CONSTRAINT question_reports_reason_check
    CHECK (reason IN ('wrong_question', 'wrong_answer', 'spelling', 'unclear')),
  CONSTRAINT question_reports_note_length CHECK (note IS NULL OR char_length(note) <= 300),
  CONSTRAINT question_reports_status_check CHECK (status IN ('new', 'reviewed', 'dismissed'))
);

-- قائمة الإدارة: حسب الحالة ثم الأحدث
CREATE INDEX IF NOT EXISTS idx_question_reports_status_created
  ON public.question_reports (status, created_at DESC);
-- حد 24 ساعة لنفس السؤال، والحد اليومي للاعب
CREATE INDEX IF NOT EXISTS idx_question_reports_reporter_question
  ON public.question_reports (reporter_id, question_source, question_id, created_at);
CREATE INDEX IF NOT EXISTS idx_question_reports_reporter_created
  ON public.question_reports (reporter_id, created_at);

-- الخادم فقط
ALTER TABLE public.question_reports ENABLE ROW LEVEL SECURITY;  -- بلا سياسات عن قصد
REVOKE ALL ON public.question_reports FROM PUBLIC;
REVOKE ALL ON public.question_reports FROM anon, authenticated;

COMMIT;

-- تأكيد: يجب أن يظهر الجدول و rls_enabled = true و policies = 0.
SELECT c.relname AS table_name, c.relrowsecurity AS rls_enabled,
       (SELECT count(*) FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = c.relname) AS policies
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relname = 'question_reports';

SELECT table_name, grantee, privilege_type
FROM information_schema.role_table_grants
WHERE table_schema = 'public'
  AND table_name = 'question_reports'
  AND grantee IN ('anon', 'authenticated', 'PUBLIC')
ORDER BY grantee;  -- يجب ألا يُرجع أي صف
