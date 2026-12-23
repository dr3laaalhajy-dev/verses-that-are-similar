-- =============================================================================
-- 32-player-token-mode.sql
--
-- يُشغَّل أولاً على matin-test، ثم على الإنتاج بموافقة.
--
-- المفتاح العام لتوكن اللاعب، بثلاث حالات: off | warn | enforce.
-- صف واحد جديد (id = 11) في system_settings داخل عمود JSON الموجود version_control.
-- لا عمود جديد ولا تعديل على أي صف آخر. الصفوف 2 إلى 10 تستعملها ميزات أخرى بالطريقة نفسها.
--
-- يبدأ بـ off: لا يتغير أي سلوك بعد تشغيله. قبل تشغيله يعمل الخادم كأنه off.
-- إن كان الصف 11 موجوداً لشيء آخر يتوقف الملف ولا يغيّر شيئاً. تشغيله مرتين لا يعيد المفتاح إلى off.
--
-- التراجع: 32-rollback.sql
--
-- لتغيير الحالة لاحقاً (يصل إلى كل الخوادم خلال 30 ثانية تقريباً)، شغّل سطراً واحداً:
--   UPDATE public.system_settings SET version_control = '{"playerTokenMode":"warn"}'::jsonb,    updated_at = now() WHERE id = 11;
--   UPDATE public.system_settings SET version_control = '{"playerTokenMode":"enforce"}'::jsonb, updated_at = now() WHERE id = 11;
--   UPDATE public.system_settings SET version_control = '{"playerTokenMode":"off"}'::jsonb,     updated_at = now() WHERE id = 11;
-- أي قيمة أخرى تُعامل كأنها off، وتظهر في بطاقة الإحصائيات "غير متاح".
-- =============================================================================

BEGIN;
SET LOCAL lock_timeout = '3s';

DO $do$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.system_settings
    WHERE id = 11 AND (version_control IS NULL OR NOT (version_control ? 'playerTokenMode'))
  ) THEN
    RAISE EXCEPTION 'الصف 11 في system_settings مستعمل لشيء آخر: لم يتغير شيء';
  END IF;
END
$do$;

INSERT INTO public.system_settings (id, version_control)
VALUES (11, '{"playerTokenMode":"off"}'::jsonb)
ON CONFLICT (id) DO NOTHING;

COMMIT;

-- التحقق (قراءة فقط): mode = off، و browser_can_change = false.
-- إن ظهر browser_can_change = true فأي شخص يستطيع تغيير المفتاح بمفتاح anon العام:
-- لا تنتقل إلى enforce قبل تشغيل 02-revoke-destructive-anon.sql.
SELECT version_control ->> 'playerTokenMode' AS mode,
       has_table_privilege('anon', 'public.system_settings', 'INSERT')
         OR has_table_privilege('anon', 'public.system_settings', 'UPDATE')
         OR has_table_privilege('anon', 'public.system_settings', 'DELETE')
         OR has_table_privilege('authenticated', 'public.system_settings', 'INSERT')
         OR has_table_privilege('authenticated', 'public.system_settings', 'UPDATE')
         OR has_table_privilege('authenticated', 'public.system_settings', 'DELETE') AS browser_can_change
FROM public.system_settings
WHERE id = 11;
