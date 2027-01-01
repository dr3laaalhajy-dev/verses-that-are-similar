-- =============================================================================
-- 63-check.sql
--
-- قراءة فقط: لا يغيّر شيئاً. يُشغَّل بعد 62 وقبل 63-child-year.sql، على matin-test ثم على الإنتاج.
--
-- المتوقع صف واحد: ran_62 = true، same_function = true، ran_63 = false
-- إن اختلف شيء فلا تشغّل 63. بعد 63 يعطي same_function = false و ran_63 = true، وهذا طبيعي.
-- =============================================================================
WITH f AS (SELECT p.prosrc FROM pg_proc p WHERE p.oid = to_regprocedure('public.group_purge_reports()'))
SELECT
  to_regclass('public.chat_child_evidence') IS NOT NULL AS ran_62,
  coalesce((SELECT md5(regexp_replace(prosrc, '\s', '', 'g')) = '74f4b337d8556e2a9088e6268c69138f' FROM f), false) AS same_function,
  coalesce((SELECT prosrc LIKE '%child_danger%' FROM f), false) AS ran_63;
