-- =============================================================================
-- 36-rollback.sql
--
-- يتراجع عن 36-chat-switch.sql: يحذف صف المفتاح وحده، فتصبح المحادثات مخفية. الرسائل لا تتأثر.
-- =============================================================================

BEGIN;
DELETE FROM public.system_settings WHERE id = 12 AND version_control ? 'chatVisible';
COMMIT;

-- التحقق (قراءة فقط): المتوقع 0
SELECT count(*) AS rows_left FROM public.system_settings WHERE id = 12;
