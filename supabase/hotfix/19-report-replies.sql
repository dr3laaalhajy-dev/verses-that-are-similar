-- =============================================================================
-- 19-report-replies.sql
--
-- إضافة حقلي رد الإدارة على البلاغات في جدول player_reports:
--   admin_reply      نص رد الإدارة على البلاغ (حتى 500 حرف)
--   admin_replied_at وقت كتابة أو تحديث رد الإدارة
-- ملاحظة: الكود يملك آلية بديلة تلقائية عبر system_settings (id = 6) إن لم
-- يتم تشغيل هذا الملف بعد، وبعد تشغيله تُحفظ الردود مباشرة داخل player_reports.
-- =============================================================================

BEGIN;

ALTER TABLE public.player_reports
  ADD COLUMN IF NOT EXISTS admin_reply text,
  ADD COLUMN IF NOT EXISTS admin_replied_at timestamptz;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'player_reports_admin_reply_length'
      AND conrelid = 'public.player_reports'::regclass
  ) THEN
    ALTER TABLE public.player_reports
      ADD CONSTRAINT player_reports_admin_reply_length
      CHECK (admin_reply IS NULL OR char_length(admin_reply) <= 500);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_player_reports_reporter_created
  ON public.player_reports (reporter_id, created_at DESC);

COMMIT;
