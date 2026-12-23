-- =============================================================================
-- 30-revoke-maintain.sql
--
-- يُشغَّل أولاً على matin-test، ثم على الإنتاج بموافقة. من SQL Editor بالدور postgres.
--
-- يسحب MAINTAIN من anon و authenticated (و PUBLIC إن وُجدت له) على جداول public.
-- هي صلاحية جديدة في Postgres 17 (VACUUM و ANALYZE و REINDEX و CLUSTER و REFRESH و LOCK TABLE)،
-- ولم يسحبها الملف 02. لا يستعملها التطبيق ولا الخادم.
--
-- لا يمس القراءة ولا الكتابة ولا أي صف، ولا صلاحيات service_role.
-- قبل Postgres 17، أو إن لم تكن الصلاحية ممنوحة: لا يفعل شيئاً، برسالة NOTICE فقط.
-- جدول يملكه دور آخر: يُتخطى برسالة NOTICE ويظهر عدده في سطر التحقق.
-- كله داخل معاملة واحدة، ويمكن تشغيله مرتين بلا ضرر.
--
-- التراجع: 30-rollback.sql
-- تنبيه: 02-rollback.sql يعيد كل ما كان قبل الملف 02، ومنه MAINTAIN: شغّل 30 بعده من جديد.
-- =============================================================================

BEGIN;
SET LOCAL lock_timeout = '3s';

-- نسخة احتياطية، في schema غير مكشوفة للتطبيق (نفس مكان نسخة الملف 02)
CREATE SCHEMA IF NOT EXISTS ops_backup;
REVOKE ALL ON SCHEMA ops_backup FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS ops_backup.maintain_before_30 (
  kind         text        NOT NULL CHECK (kind IN ('table', 'default')),
  table_name   text        NOT NULL,
  grantee      text        NOT NULL,
  is_grantable boolean     NOT NULL,
  saved_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (kind, table_name, grantee)
);
REVOKE ALL ON ops_backup.maintain_before_30 FROM PUBLIC, anon, authenticated;

DO $do$
DECLARE
  g          record;
  who        text;
  done_count int := 0;
  left_count int;
BEGIN
  IF current_setting('server_version_num')::int < 170000 THEN
    RAISE NOTICE 'Postgres أقدم من 17: لا توجد صلاحية MAINTAIN، لم يتغير شيء';
    RETURN;
  END IF;
  -- الجداول الجديدة ينشئها postgres، فصلاحياتها الافتراضية هي المقصودة أدناه.
  IF NOT pg_has_role(current_user, 'postgres'::name, 'USAGE') THEN
    RAISE EXCEPTION 'شغّل الملف بالدور postgres (الدور الحالي: %)', current_user;
  END IF;

  -- (1) الجداول الموجودة. grantee = 0 تعني PUBLIC.
  FOR g IN
    SELECT c.relname, a.grantee, bool_or(a.is_grantable) AS is_grantable,
           pg_has_role(current_user, c.relowner, 'USAGE') AS mine
    FROM pg_class c
    CROSS JOIN LATERAL aclexplode(c.relacl) a
    WHERE c.relnamespace = 'public'::regnamespace
      AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
      AND a.privilege_type = 'MAINTAIN'
      AND (a.grantee = 0 OR a.grantee IN (SELECT oid FROM pg_roles WHERE rolname IN ('anon', 'authenticated')))
    GROUP BY c.relname, a.grantee, c.relowner
  LOOP
    IF NOT g.mine THEN
      RAISE NOTICE 'تخطي public.%: يملكه دور آخر', g.relname;
      CONTINUE;
    END IF;
    who := CASE WHEN g.grantee = 0 THEN 'PUBLIC' ELSE g.grantee::regrole::text END;
    INSERT INTO ops_backup.maintain_before_30 (kind, table_name, grantee, is_grantable)
    VALUES ('table', g.relname, who, g.is_grantable)
    ON CONFLICT DO NOTHING;
    EXECUTE format('REVOKE MAINTAIN ON TABLE public.%I FROM %s', g.relname, who);
    done_count := done_count + 1;
  END LOOP;

  -- (2) الجداول التي سينشئها postgres لاحقاً في public
  FOR g IN
    SELECT a.grantee, bool_or(a.is_grantable) AS is_grantable
    FROM pg_default_acl d
    CROSS JOIN LATERAL aclexplode(d.defaclacl) a
    WHERE d.defaclrole = 'postgres'::regrole
      AND d.defaclnamespace = 'public'::regnamespace
      AND d.defaclobjtype = 'r'
      AND a.privilege_type = 'MAINTAIN'
      AND (a.grantee = 0 OR a.grantee IN (SELECT oid FROM pg_roles WHERE rolname IN ('anon', 'authenticated')))
    GROUP BY a.grantee
  LOOP
    who := CASE WHEN g.grantee = 0 THEN 'PUBLIC' ELSE g.grantee::regrole::text END;
    INSERT INTO ops_backup.maintain_before_30 (kind, table_name, grantee, is_grantable)
    VALUES ('default', '*', who, g.is_grantable)
    ON CONFLICT DO NOTHING;
    EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE MAINTAIN ON TABLES FROM %s', who);
    done_count := done_count + 1;
  END LOOP;

  IF done_count = 0 THEN
    RAISE NOTICE 'MAINTAIN غير ممنوحة: لا شيء لسحبه';
  END IF;

  -- (3) لا يجوز أن تبقى على جدول نملكه: إن بقيت يُلغى كل شيء
  SELECT count(*) INTO left_count
  FROM pg_class c
  CROSS JOIN LATERAL aclexplode(c.relacl) a
  WHERE c.relnamespace = 'public'::regnamespace
    AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
    AND a.privilege_type = 'MAINTAIN'
    AND (a.grantee = 0 OR a.grantee IN (SELECT oid FROM pg_roles WHERE rolname IN ('anon', 'authenticated')))
    AND pg_has_role(current_user, c.relowner, 'USAGE');
  IF left_count > 0 THEN
    RAISE EXCEPTION 'بقيت % صلاحية MAINTAIN: أُلغي كل شيء', left_count;
  END IF;
END
$do$;

COMMIT;

-- التحقق (قراءة فقط): سطر واحد، المتوقع on_tables = 0 و on_new_tables = 0
SELECT current_setting('server_version') AS postgres,
  (SELECT count(*)
   FROM pg_class c CROSS JOIN LATERAL aclexplode(c.relacl) a
   WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
     AND a.privilege_type = 'MAINTAIN'
     AND (a.grantee = 0 OR a.grantee IN (SELECT oid FROM pg_roles WHERE rolname IN ('anon', 'authenticated')))) AS on_tables,
  (SELECT count(*)
   FROM pg_default_acl d CROSS JOIN LATERAL aclexplode(d.defaclacl) a
   WHERE d.defaclrole = 'postgres'::regrole AND d.defaclnamespace = 'public'::regnamespace AND d.defaclobjtype = 'r'
     AND a.privilege_type = 'MAINTAIN'
     AND (a.grantee = 0 OR a.grantee IN (SELECT oid FROM pg_roles WHERE rolname IN ('anon', 'authenticated')))) AS on_new_tables,
  (SELECT count(*) FROM ops_backup.maintain_before_30) AS saved_for_rollback;
