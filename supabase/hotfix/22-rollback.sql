-- =============================================================================
-- 22-rollback.sql
--
-- يتراجع عن 22-question-reports.sql: يحذف جدول question_reports.
-- تحذير: يمسح كل بلاغات الأسئلة نهائياً. لا رجوع عنه إلا من نسخة احتياطية.
-- بعده: إرسال بلاغ عن سؤال وتبويب «بلاغات الأسئلة» يرجعان رسالة عامة، وبقية التطبيق لا تتأثر.
-- كله داخل معاملة واحدة، و IF EXISTS: يمكن تشغيله مرتين بلا ضرر.
-- =============================================================================

-- قبل: الاسم يظهر إن كان الجدول موجوداً، و NULL إن لم يكن.
SELECT to_regclass('public.question_reports') AS question_reports;

BEGIN;

DROP TABLE IF EXISTS public.question_reports;

COMMIT;

-- بعد: يجب أن تكون القيمة NULL.
SELECT to_regclass('public.question_reports') AS question_reports;
