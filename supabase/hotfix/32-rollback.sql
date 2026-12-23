-- =============================================================================
-- 32-rollback.sql
--
-- يتراجع عن 32-player-token-mode.sql: يحذف صف المفتاح وحده، فيعود الخادم إلى off
-- خلال 30 ثانية تقريباً. لإيقاف المفتاح فقط يكفي تغييره إلى off (السطر في الملف 32).
-- =============================================================================

BEGIN;
DELETE FROM public.system_settings WHERE id = 11 AND version_control ? 'playerTokenMode';
COMMIT;

-- التحقق (قراءة فقط): المتوقع 0
SELECT count(*) AS rows_left FROM public.system_settings WHERE id = 11;
