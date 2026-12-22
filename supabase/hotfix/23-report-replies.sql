-- =============================================================================
-- 23-report-replies.sql
--
-- لا يُشغَّل الآن. يُشغَّل أولاً على matin-test، ثم على الإنتاج لاحقاً وبموافقة.
-- قبله: 13-reports-blocks.sql و 22-question-reports.sql (إن غاب أحد الجدولين يتوقف الملف
-- بخطأ ولا يتغيّر شيء).
--
-- ردود الإدارة على البلاغات، في player_reports و question_reports:
--   admin_reply     نص الرد (حتى 500 حرف)
--   reply_template  القالب المستعمل، و NULL إن كان الرد نصاً حراً أو قالباً معدّلاً
--   replied_at      وقت الرد
--   replied_by      المشرف الذي رد (يصبح NULL إن حُذف المشرف)
--   reply_seen_at   متى قرأ اللاعب الرد، و NULL إن لم يقرأه
--
-- player_reports.admin_reply قد يكون موجوداً من 19-report-replies.sql: يبقى كما هو بما فيه،
-- وكذلك admin_replied_at (يقرؤه الخادم للردود القديمة).
-- إضافات فقط: لا حذف ولا تعديل لأي عمود أو صف موجود. RLS والصلاحيات لا تتغيّر (الخادم فقط).
-- كله داخل معاملة واحدة، ويمكن تشغيله مرتين بلا ضرر.
-- =============================================================================

BEGIN;

-- 1) بلاغات الأشخاص
ALTER TABLE public.player_reports
  ADD COLUMN IF NOT EXISTS admin_reply    text,
  ADD COLUMN IF NOT EXISTS reply_template text
    CONSTRAINT player_reports_reply_template_check
    CHECK (reply_template IS NULL OR reply_template IN ('reviewed', 'no_action')),
  ADD COLUMN IF NOT EXISTS replied_at     timestamptz,
  ADD COLUMN IF NOT EXISTS replied_by     integer REFERENCES public.admins(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS reply_seen_at  timestamptz;

-- نفس اسم القيد في 19-report-replies.sql، فلا يتكرر إن كان موجوداً.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'player_reports_admin_reply_length'
      AND conrelid = 'public.player_reports'::regclass
  ) THEN
    ALTER TABLE public.player_reports
      ADD CONSTRAINT player_reports_admin_reply_length
      CHECK (admin_reply IS NULL OR char_length(admin_reply) <= 500);
  END IF;
END $$;

-- 2) بلاغات الأسئلة
ALTER TABLE public.question_reports
  ADD COLUMN IF NOT EXISTS admin_reply    text
    CONSTRAINT question_reports_admin_reply_length
    CHECK (admin_reply IS NULL OR char_length(admin_reply) <= 500),
  ADD COLUMN IF NOT EXISTS reply_template text
    CONSTRAINT question_reports_reply_template_check
    CHECK (reply_template IS NULL OR reply_template IN ('fixed', 'no_error', 'in_review')),
  ADD COLUMN IF NOT EXISTS replied_at     timestamptz,
  ADD COLUMN IF NOT EXISTS replied_by     integer REFERENCES public.admins(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS reply_seen_at  timestamptz;

COMMIT;

-- تأكيد: يجب أن تظهر 10 صفوف (5 أعمدة لكل جدول).
SELECT table_name, column_name, data_type
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name IN ('player_reports', 'question_reports')
  AND column_name IN ('admin_reply', 'reply_template', 'replied_at', 'replied_by', 'reply_seen_at')
ORDER BY table_name, column_name;
