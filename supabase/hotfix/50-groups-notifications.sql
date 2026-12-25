-- =============================================================================
-- 50-groups-notifications.sql
--
-- لا يُشغَّل قبل المراجعة. يُشغَّل بعد 43، على matin-test أولاً، ثم على الإنتاج بموافقة. (الرقم 49 محجوز للاستطلاعات)
--
-- يضيف عموداً واحداً إلى جدول موجود: group_player_settings.notify، أي "إشعارات المجموعات" في إعدادات الشات.
-- الأصل true: لا يتغير شيء عند أي لاعب. ومن أطفأه لا يصله أي إشعار من المجموعات، لا في الجرس ولا على الهاتف.
-- لماذا هنا: هذا جدول إعدادات اللاعب في المجموعات نفسه (43)، يُحذف مع الحساب ولا يصل إليه المتصفح. أما
-- player_notification_prefs والصف 8 فلا مكان فيهما لهذا الإعداد.
-- لا جدول جديداً ولا دالة ولا صلاحية، ولا يغيّر أي دالة سابقة. والكود يعمل قبله: كل الإشعارات تصل، والمفتاح لا يظهر.
-- يمكن تشغيله مرتين بلا ضرر. التراجع: 50-rollback.sql
-- =============================================================================

BEGIN;
SET LOCAL lock_timeout = '3s';

DO $do$
BEGIN
  IF to_regclass('public.group_player_settings') IS NULL OR to_regprocedure('public.group_claim_notifications(bigint, integer, integer)') IS NULL THEN
    RAISE EXCEPTION 'شغّل 43 أولاً: لم يتغير شيء';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = 'public.group_player_settings'::regclass AND a.attname = 'notify' AND NOT a.attisdropped
              AND a.atttypid <> 'boolean'::regtype) THEN
    RAISE EXCEPTION 'في الجدول عمود notify من نوع آخر: لم يتغير شيء';
  END IF;
  PERFORM set_config('matin.before_50', (
    SELECT coalesce(md5(string_agg(pg_get_functiondef(p.oid), '|' ORDER BY p.oid::regprocedure::text)), 'none') FROM pg_proc p
     WHERE p.pronamespace = 'public'::regnamespace AND (p.proname LIKE 'chat\_%' OR p.proname LIKE 'support\_%' OR p.proname LIKE 'group\_%')), true);
END
$do$;

ALTER TABLE public.group_player_settings ADD COLUMN IF NOT EXISTS notify boolean NOT NULL DEFAULT true;

DO $do$
BEGIN
  IF current_setting('matin.before_50') IS DISTINCT FROM (
    SELECT coalesce(md5(string_agg(pg_get_functiondef(p.oid), '|' ORDER BY p.oid::regprocedure::text)), 'none') FROM pg_proc p
     WHERE p.pronamespace = 'public'::regnamespace AND (p.proname LIKE 'chat\_%' OR p.proname LIKE 'support\_%' OR p.proname LIKE 'group\_%')) THEN
    RAISE EXCEPTION 'تغيّرت دالة من دوال الشات أو الدعم أو المجموعات: لم يتغير شيء';
  END IF;
END
$do$;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- التحقق (قراءة فقط): صف واحد، والمتوقع:
-- column_type = boolean، not_null = true، default_on = true، turned_off = 0 (أول تشغيل)، rls_on = true، policies = 0،
-- browser_can_use = false، server_can_use = true، in_realtime = false
SELECT
  format_type(a.atttypid, a.atttypmod) AS column_type,
  a.attnotnull AS not_null,
  pg_get_expr(d.adbin, d.adrelid) = 'true' AS default_on,
  (SELECT count(*) FROM public.group_player_settings s WHERE NOT s.notify) AS turned_off,
  c.relrowsecurity AS rls_on,
  (SELECT count(*) FROM pg_policy p WHERE p.polrelid = c.oid) AS policies,
  (SELECT bool_or(has_table_privilege(r, c.oid, 'SELECT, INSERT, UPDATE, DELETE')) FROM unnest(ARRAY['anon', 'authenticated']) r) AS browser_can_use,
  has_table_privilege('service_role', c.oid, 'SELECT') AND has_table_privilege('service_role', c.oid, 'INSERT') AND has_table_privilege('service_role', c.oid, 'UPDATE') AS server_can_use,
  EXISTS (SELECT 1 FROM pg_publication_tables t WHERE t.schemaname = 'public' AND t.tablename = 'group_player_settings') AS in_realtime
FROM pg_class c
JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'notify' AND NOT a.attisdropped
LEFT JOIN pg_attrdef d ON d.adrelid = c.oid AND d.adnum = a.attnum
WHERE c.oid = 'public.group_player_settings'::regclass;
