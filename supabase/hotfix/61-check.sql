-- =============================================================================
-- 61-check.sql
--
-- قراءة فقط: لا يغيّر شيئاً ولا يقرأ نص أي إشعار. يُشغَّل قبل 61-notification-route.sql وبعده.
--
-- المتوقع صف واحد. قبل التشغيل: notifications_table = true، has_target_url = false.
-- إن ظهر has_target_url = true من قبل فالعمود موجود، ولا حاجة لتشغيل 61.
-- بعد التشغيل: has_target_url = true، target_url_type = text، browser_can_use = false.
-- =============================================================================
SELECT
  to_regclass('public.notifications') IS NOT NULL AS notifications_table,
  EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'notifications' AND column_name = 'target_url') AS has_target_url,
  (SELECT data_type FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'notifications' AND column_name = 'target_url') AS target_url_type,
  (SELECT bool_or(has_any_column_privilege(r, 'public.notifications', 'SELECT, INSERT, UPDATE')) FROM unnest(ARRAY['anon', 'authenticated']) r) AS browser_can_use;
