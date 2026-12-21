-- =============================================================================
-- 23-rollback.sql
--
-- يتراجع عن 23-report-replies.sql.
-- تحذير: يمسح نهائياً ردود الإدارة على بلاغات الأسئلة، وأوقات الردود وقراءتها في الجدولين.
-- لا يحذف player_reports.admin_reply ولا قيد طوله: قد يكونان من 19-report-replies.sql وفيهما
-- ردود قديمة، وبقاؤهما لا يضر.
-- كله داخل معاملة واحدة، و IF EXISTS: يمكن تشغيله مرتين بلا ضرر.
-- =============================================================================

BEGIN;

ALTER TABLE IF EXISTS public.player_reports
  DROP COLUMN IF EXISTS reply_template,
  DROP COLUMN IF EXISTS replied_at,
  DROP COLUMN IF EXISTS replied_by,
  DROP COLUMN IF EXISTS reply_seen_at;

ALTER TABLE IF EXISTS public.question_reports
  DROP COLUMN IF EXISTS admin_reply,
  DROP COLUMN IF EXISTS reply_template,
  DROP COLUMN IF EXISTS replied_at,
  DROP COLUMN IF EXISTS replied_by,
  DROP COLUMN IF EXISTS reply_seen_at;

COMMIT;
