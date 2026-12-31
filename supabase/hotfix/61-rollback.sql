-- =============================================================================
-- 61-rollback.sql
--
-- يتراجع عن 61-notification-route.sql. تنبيه: يمحو روابط التوجيه المحفوظة في الإشعارات. نصوص الإشعارات تبقى، والكود يعمل من دونه.
-- لا يُشغَّل إن كان العمود موجوداً قبل 61 (has_target_url = true في 61-check.sql قبل التشغيل).
-- =============================================================================

BEGIN;
SET LOCAL lock_timeout = '3s';

ALTER TABLE public.notifications DROP COLUMN IF EXISTS target_url;

COMMIT;

NOTIFY pgrst, 'reload schema';
