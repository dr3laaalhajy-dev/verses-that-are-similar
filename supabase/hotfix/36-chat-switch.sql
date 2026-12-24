-- =============================================================================
-- 36-chat-switch.sql
--
-- لا يُشغَّل قبل المراجعة. يُشغَّل بعد 34 و 35، على matin-test أولاً، ثم على الإنتاج بموافقة.
--
-- مفتاح إظهار المحادثات أو إخفائها. صف واحد جديد (id = 12) في system_settings داخل عمود JSON
-- الموجود version_control، مثل الصف 11 (playerTokenMode). لا عمود جديد ولا تعديل على أي صف آخر.
--
-- يبدأ مخفياً. وقبل تشغيله، أو إن تعذرت قراءته، يعمل الخادم كأنه مخفي: كل مسارات الشات تُرفض.
-- إن كان الصف 12 موجوداً لشيء آخر يتوقف الملف ولا يغيّر شيئاً. تشغيله مرتين لا يعيد المفتاح إلى مخفي.
-- التراجع: 36-rollback.sql
--
-- للتغيير لاحقاً (يسري على الطلب التالي مباشرة)، شغّل سطراً واحداً:
--   إظهار: UPDATE public.system_settings SET version_control = '{"chatVisible":true}'::jsonb,  updated_at = now() WHERE id = 12;
--   إخفاء: UPDATE public.system_settings SET version_control = '{"chatVisible":false}'::jsonb, updated_at = now() WHERE id = 12;
-- =============================================================================

BEGIN;
SET LOCAL lock_timeout = '3s';

DO $do$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.system_settings
    WHERE id = 12 AND (version_control IS NULL OR NOT (version_control ? 'chatVisible'))
  ) THEN
    RAISE EXCEPTION 'الصف 12 في system_settings مستعمل لشيء آخر: لم يتغير شيء';
  END IF;
END
$do$;

INSERT INTO public.system_settings (id, version_control)
VALUES (12, '{"chatVisible":false}'::jsonb)
ON CONFLICT (id) DO NOTHING;

COMMIT;

-- التحقق (قراءة فقط): chat_visible = false
SELECT version_control ->> 'chatVisible' AS chat_visible
FROM public.system_settings
WHERE id = 12;
