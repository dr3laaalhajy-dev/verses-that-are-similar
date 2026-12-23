-- =============================================================================
-- 25-rollback.sql
--
-- يتراجع عن 25-report-room.sql: يحذف العمود room_id من الجدولين.
-- تحذير: يمسح نهائياً أرقام الغرف المحفوظة مع البلاغات. البلاغات نفسها تبقى كما هي.
-- بعده: لوحة الإحصائيات ترجع إلى الربط التقريبي، وإرسال البلاغات يستمر كالمعتاد.
-- كله داخل معاملة واحدة، و IF EXISTS: يمكن تشغيله مرتين بلا ضرر.
-- =============================================================================

BEGIN;

ALTER TABLE IF EXISTS public.player_reports   DROP COLUMN IF EXISTS room_id;
ALTER TABLE IF EXISTS public.question_reports DROP COLUMN IF EXISTS room_id;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- بعد: يجب ألا يظهر أي سطر.
SELECT table_name, column_name
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name IN ('player_reports', 'question_reports')
  AND column_name = 'room_id';
