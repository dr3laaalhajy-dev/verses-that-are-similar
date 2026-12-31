-- =============================================================================
-- 61-notification-route.sql
--
-- المشكلة: جدول public.notifications بلا عمود لرابط التوجيه. الرابط الذي يكتبه المشرف عند إرسال إشعار لا يُحفظ، فلا يظهر في سجل
-- التنبيهات، ولا يظهر زر "فتح" عند اللاعب.
--
-- الحل: عمود واحد اسمه target_url. فارغ في الإشعارات القديمة، ولا يغيّر أي صف.
-- الصلاحيات لا تتغير: الجدول للخادم وحده بعد الملف 48.
--
-- يمكن تشغيله أكثر من مرة. الكود يعمل قبله وبعده. الفحص: 61-check.sql. التراجع: 61-rollback.sql
-- =============================================================================

BEGIN;
SET LOCAL lock_timeout = '3s';

ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS target_url text;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- التحقق (قراءة فقط): صف واحد، target_url و text و YES
SELECT column_name, data_type, is_nullable
FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'notifications' AND column_name = 'target_url';
