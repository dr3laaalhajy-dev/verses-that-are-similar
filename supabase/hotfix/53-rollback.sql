-- =============================================================================
-- 53-rollback.sql
--
-- يتراجع عن 53-chat-images-safety.sql: يحذف جدول الموقوفين، فيُرفع الإيقاف عن الجميع، ويحذف الفهرس، ويعيد الأسباب الأربعة.
--
-- انتبه: القيد القديم لا يقبل السببين الجديدين، فكل بلاغ محفوظ بأحدهما يصير سببه "أخرى" نهائياً. يبقى البلاغ ونسخته
-- وملاحظته وصورته كما هي. راجع بلاغات "خطر على طفل" قبل التراجع. لإخفاء الصور فقط يكفي المفتاح في الصف 16.
--
-- لا يلمس الصور ولا الرسائل ولا أي دالة. يُشغَّل بعد إعادة الكود السابق، وقبل 52-rollback.sql. يمكن تشغيله مرتين بلا ضرر.
-- =============================================================================

BEGIN;
SET LOCAL lock_timeout = '3s';

DROP TABLE IF EXISTS public.chat_image_stops;
DROP INDEX IF EXISTS public.idx_player_reports_child;

UPDATE public.player_reports SET reason = 'other' WHERE reason IN ('indecent_image', 'child_danger');
UPDATE public.group_reports  SET reason = 'other' WHERE reason IN ('indecent_image', 'child_danger');

ALTER TABLE public.player_reports DROP CONSTRAINT IF EXISTS player_reports_reason_check;
ALTER TABLE public.player_reports ADD CONSTRAINT player_reports_reason_check
  CHECK (reason IN ('offensive_name', 'offensive_behavior', 'cheating', 'other'));
ALTER TABLE public.group_reports DROP CONSTRAINT IF EXISTS group_reports_reason_check;
ALTER TABLE public.group_reports ADD CONSTRAINT group_reports_reason_check
  CHECK (reason IN ('offensive_name', 'offensive_behavior', 'cheating', 'other'));

COMMIT;

NOTIFY pgrst, 'reload schema';

-- التحقق (قراءة فقط): المتوقع 0 و 0 و 0
SELECT
  (SELECT count(*) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relname = 'chat_image_stops') AS left_tables,
  (SELECT count(*) FROM pg_indexes i WHERE i.schemaname = 'public' AND i.indexname = 'idx_player_reports_child') AS left_indexes,
  (SELECT count(*) FROM pg_constraint c WHERE c.connamespace = 'public'::regnamespace AND c.conname IN ('player_reports_reason_check', 'group_reports_reason_check')
      AND pg_get_constraintdef(c.oid) LIKE '%child_danger%') AS left_reasons;
