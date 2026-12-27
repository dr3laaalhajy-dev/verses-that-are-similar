-- =============================================================================
-- 57-check.sql
--
-- قراءة فقط: لا يغيّر شيئاً. يُشغَّل قبل 57-chat-voice.sql، على matin-test ثم على الإنتاج.
--
-- 57 يستبدل ثلاث دوال من 52 وقيد حجم الملف في chat_images. هذا الفحص يتأكد أنها كما تركها 52، فلا يضيع تعديل لا نعرفه.
--
-- المتوقع صف واحد:
-- ran_52 = true، ran_53 = true، ran_55 = true، same_functions = 3، file_check = true، constraints = 4، row_17 = free، ran_57 = false
-- إن اختلف شيء فلا تشغّل 57. وإن ظهر خطأ أحمر بأن chat_images غير موجود فالملف 52 لم يُشغَّل هنا.
-- بعد 57 يعطي same_functions = 0 و file_check = false و constraints = 5 و row_17 = voice و ran_57 = true، وهذا طبيعي.
-- =============================================================================
WITH k AS (
  SELECT c.conname, c.contype, c.convalidated, regexp_replace(pg_get_constraintdef(c.oid), '[\s()]', '', 'g') AS def FROM pg_constraint c WHERE c.conrelid = 'public.chat_images'::regclass
)
SELECT
  to_regprocedure('public.chat_images_take(integer)') IS NOT NULL AND to_regclass('public.chat_image_usage') IS NOT NULL AS ran_52,
  to_regclass('public.chat_image_stops') IS NOT NULL AS ran_53,
  to_regclass('public.chat_age_confirmations') IS NOT NULL AS ran_55,
  (SELECT count(*) FROM (VALUES
    ('chat_image_begin', '8ceb45375b540d4b02e8ef6c41e45858'),
    ('chat_image_count_read', '868cdf92acf8a47adcc2377f423c80f1'),
    ('chat_image_keep', 'ae16bc82da880e235f3b72ab1e1cdbc5')
  ) w(name, body) JOIN pg_proc p ON p.pronamespace = 'public'::regnamespace AND p.proname = w.name
   WHERE md5(regexp_replace(p.prosrc, '\s', '', 'g')) = w.body) AS same_functions,
  (SELECT count(*) = 1 AND bool_and(convalidated AND def = 'CHECKversion_idISNULLORchar_lengthversion_id>=1ANDchar_lengthversion_id<=200ANDthumb_bytesISNOTNULLANDfull_bytesISNOTNULLANDthumb_bytesISNULLORthumb_bytes>=1ANDthumb_bytes<=100000ANDfull_bytesISNULLORfull_bytes>=1ANDfull_bytes<=1000000') FROM k WHERE conname = 'chat_images_file_check') AS file_check,
  (SELECT count(*) FROM k WHERE contype IN ('c', 'p', 'u', 'f')) AS constraints,
  coalesce((SELECT CASE WHEN s.version_control ? 'chatVoiceVisible' THEN 'voice' ELSE 'taken' END FROM public.system_settings s WHERE s.id = 17), 'free') AS row_17,
  to_regprocedure('public.chat_voice_begin(integer, integer, bigint, uuid, jsonb)') IS NOT NULL AS ran_57;
