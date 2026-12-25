-- =============================================================================
-- 48-rollback.sql
--
-- يتراجع عن 48-notifications-lockdown.sql: يعيد السياسة والصلاحيات وRealtime كما كانت في فحص الإنتاج.
-- تنبيه: بعده تعود الثغرة (إشعارات كل اللاعبين مقروءة بالمفتاح العام). لا يُستعمل إلا إن تعطل الجرس ولم يكفِ
-- إصلاح الكود. لا يمس أي صف.
-- =============================================================================

BEGIN;
SET LOCAL lock_timeout = '3s';

DROP POLICY IF EXISTS "Public access policy" ON public.notifications;
CREATE POLICY "Public access policy" ON public.notifications AS PERMISSIVE FOR ALL TO public USING (true) WITH CHECK (true);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.notifications TO anon, authenticated;

DO $do$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'notifications'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;
  END IF;
END
$do$;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- التحقق (قراءة فقط): المتوقع browser_grants = 8، policies = 1، rls_enabled = true، in_realtime = 1
SELECT
  (SELECT count(*) FROM aclexplode(c.relacl) a WHERE a.grantee IN ('anon'::regrole::oid, 'authenticated'::regrole::oid)) AS browser_grants,
  (SELECT count(*) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'notifications') AS policies,
  c.relrowsecurity AS rls_enabled,
  (SELECT count(*) FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'notifications') AS in_realtime
FROM pg_class c
WHERE c.oid = 'public.notifications'::regclass;
