-- =============================================================================
-- 58-check.sql
--
-- قراءة فقط: لا يغيّر شيئاً. يُشغَّل بعد 57 وقبل 58-chat-voice-safety.sql، على matin-test ثم على الإنتاج.
--
-- 58 يستبدل قيد أسباب البلاغ في player_reports و group_reports. هذا الفحص يتأكد أنها الأسباب الستة المعروفة تماماً،
-- فلا يُسقط 58 سبباً لا نعرفه ولا يرفضه بلاغ قديم.
--
-- المتوقع صف واحد:
-- constraints = 2، same_reasons = true، other_checks = 0، unknown_reports = 0، ran_53 = true، ran_57 = true، names_free = true، ran_58 = false
-- إن اختلف شيء فلا تشغّل 58. وإن ظهر خطأ أحمر بأن جدولاً غير موجود فالملف 13 أو 47 لم يُشغَّل هنا.
-- بعد 58 يعطي same_reasons = false و names_free = false و ran_58 = true، وهذا طبيعي.
-- =============================================================================
WITH c AS (
  SELECT k.conname, k.conrelid, pg_get_constraintdef(k.oid) AS def FROM pg_constraint k
   WHERE k.contype = 'c' AND k.conrelid IN ('public.player_reports'::regclass, 'public.group_reports'::regclass)
), named AS (
  SELECT c.*, (SELECT array_agg(m[1] ORDER BY m[1]) FROM regexp_matches(c.def, '''([^'']+)''', 'g') m) AS reasons
    FROM c WHERE c.conname IN ('player_reports_reason_check', 'group_reports_reason_check')
)
SELECT
  (SELECT count(*) FROM named) AS constraints,
  (SELECT count(*) = 2 AND bool_and(reasons = ARRAY['cheating', 'child_danger', 'indecent_image', 'offensive_behavior', 'offensive_name', 'other']) FROM named) AS same_reasons,
  (SELECT count(*) FROM c WHERE c.def ~ '\mreason\M' AND c.conname NOT IN (SELECT conname FROM named)) AS other_checks,
  (SELECT count(*) FROM public.player_reports r WHERE r.reason NOT IN ('offensive_name', 'offensive_behavior', 'cheating', 'other', 'indecent_image', 'child_danger'))
    + (SELECT count(*) FROM public.group_reports r WHERE r.reason NOT IN ('offensive_name', 'offensive_behavior', 'cheating', 'other', 'indecent_image', 'child_danger')) AS unknown_reports,
  to_regclass('public.chat_image_stops') IS NOT NULL AS ran_53,
  to_regprocedure('public.chat_voice_begin(integer, integer, bigint, uuid, jsonb)') IS NOT NULL AS ran_57,
  to_regclass('public.chat_auto_stops') IS NULL
    AND NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('chat_auto_stop', 'chat_auto_stop_lift')) AS names_free,
  to_regclass('public.chat_auto_stops') IS NOT NULL AS ran_58;
