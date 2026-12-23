-- =============================================================================
-- 25-report-room.sql
--
-- لا يُشغَّل الآن. يُشغَّل أولاً على matin-test، ثم على الإنتاج لاحقاً وبموافقة.
-- يحتاج أن يكون 13-reports-blocks.sql و 22-question-reports.sql قد شُغّلا قبله.
--
-- يضيف عموداً واحداً لكل من جدولي البلاغات:
--   player_reports.room_id     الغرفة التي أُرسل منها البلاغ عن لاعب
--   question_reports.room_id   الغرفة التي أُرسل منها البلاغ عن سؤال
-- القيمة NULL تعني: بلاغ قديم، أو لم يُرسل من نتائج غرفة (اللعب الفردي، اليومي، صفحة اللاعب).
-- الخادم لا يحفظ الرقم إلا إذا كان المبلّغ من لاعبي تلك الغرفة.
--
-- النوع text مثل room_id في who_am_i_answers و reactions، وبلا مفتاح أجنبي: حذف غرفة لا يمس البلاغ.
-- لا يغيّر أي بلاغ موجود، ولا يغيّر الصلاحيات: الجدولان يبقيان مغلقين إلا للخادم.
-- الكود يعمل قبل تشغيله وبعده: قبله يُحفظ البلاغ كالمعتاد بلا رقم الغرفة.
-- كله داخل معاملة واحدة، و IF NOT EXISTS: يمكن تشغيله مرتين بلا ضرر.
-- التراجع: 25-rollback.sql
-- =============================================================================

BEGIN;

ALTER TABLE public.player_reports
  ADD COLUMN IF NOT EXISTS room_id text
    CONSTRAINT player_reports_room_id_format
    CHECK (room_id IS NULL OR room_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$');

ALTER TABLE public.question_reports
  ADD COLUMN IF NOT EXISTS room_id text
    CONSTRAINT question_reports_room_id_format
    CHECK (room_id IS NULL OR room_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$');

CREATE INDEX IF NOT EXISTS idx_player_reports_room_id
  ON public.player_reports (room_id) WHERE room_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_question_reports_room_id
  ON public.question_reports (room_id) WHERE room_id IS NOT NULL;

COMMIT;

-- كي يظهر العمودان للخادم فوراً
NOTIFY pgrst, 'reload schema';

-- التحقق (قراءة فقط): يجب أن يظهر سطران، النوع text و is_nullable = YES
SELECT table_name, column_name, data_type, is_nullable
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name IN ('player_reports', 'question_reports')
  AND column_name = 'room_id'
ORDER BY table_name;
