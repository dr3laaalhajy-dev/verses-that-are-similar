-- =============================================================================
-- 48-notifications-lockdown.sql
--
-- لا يُشغَّل قبل المراجعة، ولا قبل نشر كود الفرع notifications-auth على القاعدة نفسها (الإنتاج أو matin-test).
--
-- المشكلة: جدول public.notifications عليه سياسة "Public access policy" لكل الأوامر، وصلاحيات القراءة والكتابة
-- والحذف لـ anon وauthenticated. أي شخص يملك المفتاح العام (وهو داخل التطبيق) يقرأ إشعارات كل اللاعبين ويعدّلها
-- ويحذفها، ويستقبل كل صف جديد عبر Realtime.
--
-- الحل: الجدول للخادم وحده (service_role). RLS يبقى مفعّلاً بلا سياسات، ولا صلاحيات للمتصفح، ويخرج الجدول من
-- Realtime. الجرس يقرأ من /api/notifications بتوكن اللاعب، وتصله إشارة فارغة حين يتغير شيء.
--
-- لا يمس أي صف. يمكن تشغيله أكثر من مرة. التراجع: 48-rollback.sql
-- =============================================================================

BEGIN;
SET LOCAL lock_timeout = '3s';

ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public access policy" ON public.notifications;

REVOKE ALL ON public.notifications FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.notifications TO service_role;

DO $do$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'notifications'
  ) THEN
    ALTER PUBLICATION supabase_realtime DROP TABLE public.notifications;
  END IF;
END
$do$;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- التحقق (قراءة فقط): صف واحد، والمتوقع:
-- browser_grants = 0، browser_can_use = false، rls_enabled = true، policies = 0، server_can_use = true، in_realtime = 0
-- إن ظهر policies أكبر من 0 فهناك سياسة باسم آخر: لا تكمل، وأرسل النتيجة.
SELECT
  (SELECT count(*) FROM aclexplode(c.relacl) a
    WHERE a.grantee IN (0::oid, 'anon'::regrole::oid, 'authenticated'::regrole::oid)) AS browser_grants,
  (SELECT bool_or(has_any_column_privilege(r, c.oid, 'SELECT, INSERT, UPDATE') OR has_table_privilege(r, c.oid, 'DELETE'))
     FROM unnest(ARRAY['anon', 'authenticated']) r) AS browser_can_use,
  c.relrowsecurity AS rls_enabled,
  (SELECT count(*) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'notifications') AS policies,
  (SELECT bool_and(has_table_privilege('service_role', c.oid, p)) FROM unnest(ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE']) p) AS server_can_use,
  (SELECT count(*) FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'notifications') AS in_realtime
FROM pg_class c
WHERE c.oid = 'public.notifications'::regclass;
