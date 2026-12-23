-- =============================================================================
-- 29-question-reports-upgrade.sql
--
-- يُشغَّل على الإنتاج بموافقة. يحتاج أن يكون جدول question_reports موجوداً (22).
--
-- السبب: الملف 22 له نسختان. من شغّل الأولى ينقص جدوله العمود question_answer والمصدر static،
-- والملف 22 نفسه لا يغيّر جدولاً موجوداً، فيفشل حفظ كل بلاغ عن سؤال («تعذر تنفيذ الطلب»).
-- هذا الملف يوصل الجدول إلى النسخة الثانية بلا حذف أي بلاغ. إن كان الجدول محدّثاً فلا يتغيّر شيء.
-- القيود الجديدة أوسع من القديمة، فكل بلاغ محفوظ يبقى صالحاً. يمكن تشغيله مرتين بلا ضرر.
-- =============================================================================

BEGIN;

ALTER TABLE public.question_reports
  ADD COLUMN IF NOT EXISTS question_answer text;

ALTER TABLE public.question_reports
  DROP CONSTRAINT IF EXISTS question_reports_source_check,
  DROP CONSTRAINT IF EXISTS question_reports_question_id_format,
  DROP CONSTRAINT IF EXISTS question_reports_answer_check;

ALTER TABLE public.question_reports
  ADD CONSTRAINT question_reports_source_check
    CHECK (question_source IN ('challenges', 'who_am_i_questions', 'static')),
  ADD CONSTRAINT question_reports_question_id_format CHECK (
    (question_source = 'challenges' AND question_id ~ '^[1-9][0-9]{0,9}$')
    OR (question_source = 'who_am_i_questions'
        AND question_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
    OR (question_source = 'static' AND (
        question_id ~ '^ayah:[1-9][0-9]{0,2}:[1-9][0-9]{0,2}(:surah)?$'
        OR question_id ~ '^[a-z]{1,20}/[A-Za-z0-9_-]{1,60}/[a-z0-9]{1,10}#[0-9]{1,5}$'
        OR question_id ~ '^default:[1-9][0-9]{0,4}$'))
  ),
  ADD CONSTRAINT question_reports_answer_check
    CHECK (question_answer IS NULL OR (question_source = 'static' AND char_length(question_answer) <= 500));

COMMIT;

-- كي يظهر العمود للخادم فوراً
NOTIFY pgrst, 'reload schema';

-- التحقق (قراءة فقط): يجب أن تكون القيمتان true
SELECT
  EXISTS (SELECT 1 FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'question_reports'
            AND column_name = 'question_answer') AS has_answer,
  EXISTS (SELECT 1 FROM pg_constraint
          WHERE conrelid = 'public.question_reports'::regclass
            AND conname = 'question_reports_source_check'
            AND pg_get_constraintdef(oid) LIKE '%static%') AS has_static;
