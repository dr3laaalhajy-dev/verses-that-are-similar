-- =============================================================================
-- 64-check.sql
--
-- قراءة فقط: لا يغيّر شيئاً. يُشغَّل قبل 64-groups-second-leader.sql، على matin-test ثم على الإنتاج.
--
-- المتوقع صف واحد: same_functions = 6، ran_64 = false
-- إن اختلف شيء فلا تشغّل 64. بعد 64 يعطي same_functions = 0 و ran_64 = true، وهذا طبيعي.
-- =============================================================================
SELECT
  (SELECT count(*) FROM pg_proc p JOIN (VALUES
    ('group_promote_next', '0c72c5f2bda4642a06aa6530a1b02b95'),
    ('group_end_membership', 'f04e0dc0888ff5100d552db89f5a7135'),
    ('group_change_check', '94777a649dce43a0dcfd05c08798e5d1'),
    ('group_set_role', '4722905e8517111e83d913f5b42e7b45'),
    ('group_member_mute', 'b690c0f1274b1bbf45db874e3a9133f0'),
    ('group_delete_message', 'b2dba946a7c5dcc72aec011c865a941b')) AS v(name, body)
     ON p.proname = v.name AND md5(regexp_replace(p.prosrc, '\s', '', 'g')) = v.body
   WHERE p.pronamespace = 'public'::regnamespace) AS same_functions,
  EXISTS (SELECT 1 FROM information_schema.columns c WHERE c.table_schema = 'public' AND c.table_name = 'group_members' AND c.column_name = 'co_leader') AS ran_64;
