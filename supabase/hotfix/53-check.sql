-- =============================================================================
-- 53-check.sql
--
-- قراءة فقط: لا يغيّر شيئاً. يُشغَّل على الإنتاج بعد 52 وقبل 53-chat-images-safety.sql.
--
-- 53 يستبدل قيد أسباب البلاغ في player_reports و group_reports. يتأكد هو من اسم القيد، ولا يقارن الأسباب التي فيه.
-- هذا الفحص يتأكد أنها الأسباب الأربعة المعروفة تماماً، فلا يُسقط 53 سبباً أُضيف على الإنتاج ولا يرفضه بلاغ قديم.
--
-- المتوقع صف واحد:
-- constraints = 2، same_reasons = true، other_checks = 0، unknown_reports = 0، ran_52 = true، ran_53 = false
-- إن اختلف شيء فلا تشغّل 53. وإن ظهر خطأ أحمر بأن جدولاً غير موجود فالملف 13 أو 47 لم يُشغَّل هنا.
-- بعد 53 يعطي same_reasons = false و ran_53 = true، وهذا طبيعي.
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
  (SELECT count(*) = 2 AND bool_and(reasons = ARRAY['cheating', 'offensive_behavior', 'offensive_name', 'other']) FROM named) AS same_reasons,
  (SELECT count(*) FROM c WHERE c.def ~ '\mreason\M' AND c.conname NOT IN (SELECT conname FROM named)) AS other_checks,
  (SELECT count(*) FROM public.player_reports r WHERE r.reason NOT IN ('offensive_name', 'offensive_behavior', 'cheating', 'other'))
    + (SELECT count(*) FROM public.group_reports r WHERE r.reason NOT IN ('offensive_name', 'offensive_behavior', 'cheating', 'other')) AS unknown_reports,
  to_regclass('public.chat_images') IS NOT NULL AND to_regprocedure('public.chat_images_take(integer)') IS NOT NULL AS ran_52,
  to_regclass('public.chat_image_stops') IS NOT NULL AS ran_53;
