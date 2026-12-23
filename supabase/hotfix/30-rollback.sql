-- =============================================================================
-- 30-rollback.sql
--
-- يتراجع عن 30-revoke-maintain.sql: يعيد MAINTAIN بالضبط لمن كانت له، من النسخة الاحتياطية.
-- من SQL Editor بالدور postgres. إن لم يُشغَّل 30، أو لم يسحب شيئاً: لا يفعل شيئاً، برسالة NOTICE.
-- جدول حُذف بعد 30 يُتخطى. النسخة الاحتياطية تبقى، ويمكن تشغيله مرتين بلا ضرر.
-- =============================================================================

BEGIN;
SET LOCAL lock_timeout = '3s';

DO $do$
DECLARE
  g   record;
  opt text;
BEGIN
  IF current_setting('server_version_num')::int < 170000 THEN
    RAISE NOTICE 'Postgres أقدم من 17: لا توجد صلاحية MAINTAIN، لم يتغير شيء';
    RETURN;
  END IF;
  IF to_regclass('ops_backup.maintain_before_30') IS NULL THEN
    RAISE NOTICE 'لا توجد نسخة احتياطية: لم يُشغَّل الملف 30، لم يتغير شيء';
    RETURN;
  END IF;

  FOR g IN SELECT kind, table_name, grantee, is_grantable FROM ops_backup.maintain_before_30 LOOP
    -- grantee محفوظ جاهزاً للاستعمال (PUBLIC أو اسم الدور كما يكتبه regrole)
    opt := CASE WHEN g.is_grantable THEN ' WITH GRANT OPTION' ELSE '' END;
    IF g.kind = 'default' THEN
      EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT MAINTAIN ON TABLES TO %s%s', g.grantee, opt);
    ELSIF to_regclass(format('public.%I', g.table_name)) IS NULL THEN
      RAISE NOTICE 'تخطي public.%: لم يعد موجوداً', g.table_name;
    ELSE
      EXECUTE format('GRANT MAINTAIN ON TABLE public.%I TO %s%s', g.table_name, g.grantee, opt);
    END IF;
  END LOOP;
END
$do$;

COMMIT;

-- التحقق (قراءة فقط): عدد ما عاد على الجداول
SELECT count(*) AS on_tables
FROM pg_class c CROSS JOIN LATERAL aclexplode(c.relacl) a
WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
  AND a.privilege_type = 'MAINTAIN'
  AND (a.grantee = 0 OR a.grantee IN (SELECT oid FROM pg_roles WHERE rolname IN ('anon', 'authenticated')));
