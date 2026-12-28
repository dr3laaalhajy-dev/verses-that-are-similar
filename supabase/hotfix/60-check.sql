-- =============================================================================
-- 60-check.sql
--
-- قراءة فقط: لا يغيّر شيئاً. يُشغَّل قبل 60-chat-privacy.sql ليتأكد أن ما يحتاجه موجود. لا يقرأ أي رسالة ولا اسم لاعب.
--
-- المتوقع صف واحد:
-- ran_13 = true، ran_16 = true، ran_26 = true، ran_34 = true، ran_38 = true، ran_55 = true، row_18_free = true، ran_60 = false
-- إن ظهر false في أحد الستة الأولى أو في row_18_free فلا تشغّل 60. الرقم في الاسم هو رقم الملف الناقص (ran_26: الملف 26).
-- بعد 60 يعطي row_18_free = false و ran_60 = true، وهذا طبيعي.
-- =============================================================================
WITH c AS (
  SELECT table_name::text AS t, column_name::text AS n FROM information_schema.columns WHERE table_schema = 'public'
)
SELECT
  to_regclass('public.player_blocks') IS NOT NULL AS ran_13,
  EXISTS (SELECT 1 FROM c WHERE t = 'players' AND n = 'scheduledDeleteAt') AS ran_16,
  EXISTS (SELECT 1 FROM c WHERE t = 'player_notification_prefs' AND n = 'presence_enabled') AS ran_26,
  EXISTS (SELECT 1 FROM c WHERE t = 'chat_settings' AND n = 'hide_read_receipts') AS ran_34,
  EXISTS (SELECT 1 FROM c WHERE t = 'chat_members' AND n = 'chat_blocked') AS ran_38,
  to_regclass('public.chat_age_confirmations') IS NOT NULL AS ran_55,
  NOT EXISTS (SELECT 1 FROM public.system_settings WHERE id = 18) AS row_18_free,
  to_regclass('public.player_presence') IS NOT NULL AS ran_60;
