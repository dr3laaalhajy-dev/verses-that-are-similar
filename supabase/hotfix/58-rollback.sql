-- =============================================================================
-- 58-rollback.sql
--
-- يتراجع عن 58-chat-voice-safety.sql: يحذف الدالتين وجدول الإيقاف التلقائي، ويعيد الأسباب الستة.
--
-- انتبه: القيد القديم لا يقبل "صوت غير لائق"، فكل بلاغ محفوظ به يصير سببه "أخرى" نهائياً. يبقى البلاغ ونسخته وملاحظته وصوته كما هي.
-- ويُنسى كل رفع: لاعب رُفع عنه الإيقاف التلقائي وبلاغاته ما زالت مفتوحة يتوقف من جديد حتى تُراجع. راجعها قبل التراجع.
-- ويُرفع كل إيقاف تلقائي باقٍ بعد تأكيد المخالفة: من أردت أن يبقى موقوفاً فأوقفه من لوحة الإدارة ("إيقاف الصور والصوت") قبل التراجع.
--
-- لا يلمس الصوت ولا الصور ولا الرسائل ولا إيقاف الإدارة ولا أي دالة أخرى.
-- يُشغَّل بعد إعادة الكود السابق، وبعد 59-rollback.sql إن شُغّل 59، وقبل 57-rollback.sql. يمكن تشغيله مرتين بلا ضرر.
-- =============================================================================

BEGIN;
SET LOCAL lock_timeout = '3s';

DROP FUNCTION IF EXISTS public.chat_auto_stop(integer, integer);
DROP FUNCTION IF EXISTS public.chat_auto_stop_lift(integer, integer, integer);
DROP TABLE IF EXISTS public.chat_auto_stops;

UPDATE public.player_reports SET reason = 'other' WHERE reason = 'indecent_voice';
UPDATE public.group_reports  SET reason = 'other' WHERE reason = 'indecent_voice';

ALTER TABLE public.player_reports DROP CONSTRAINT IF EXISTS player_reports_reason_check;
ALTER TABLE public.player_reports ADD CONSTRAINT player_reports_reason_check
  CHECK (reason IN ('offensive_name', 'offensive_behavior', 'cheating', 'other', 'indecent_image', 'child_danger'));
ALTER TABLE public.group_reports DROP CONSTRAINT IF EXISTS group_reports_reason_check;
ALTER TABLE public.group_reports ADD CONSTRAINT group_reports_reason_check
  CHECK (reason IN ('offensive_name', 'offensive_behavior', 'cheating', 'other', 'indecent_image', 'child_danger'));

COMMIT;

NOTIFY pgrst, 'reload schema';

-- التحقق (قراءة فقط): المتوقع 0 و 0 و 0
SELECT
  (SELECT count(*) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relname = 'chat_auto_stops') AS left_tables,
  (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('chat_auto_stop', 'chat_auto_stop_lift')) AS left_functions,
  (SELECT count(*) FROM pg_constraint c WHERE c.connamespace = 'public'::regnamespace AND c.conname IN ('player_reports_reason_check', 'group_reports_reason_check')
      AND pg_get_constraintdef(c.oid) LIKE '%indecent_voice%') AS left_reasons;
