-- =============================================================================
-- 59-check.sql
--
-- قراءة فقط: لا يغيّر شيئاً. يُشغَّل بعد 58 وقبل 59-chat-voice-groups.sql، على matin-test ثم على الإنتاج.
--
-- المتوقع صف واحد: ran_57 = true، ran_58 = true، same_function = true، voice_groups = 0، ran_59 = false
-- إن اختلف شيء فلا تشغّل 59. بعد 59 يعطي same_function = false و ran_59 = true، وهذا طبيعي.
-- =============================================================================
WITH f AS (SELECT p.prosrc FROM pg_proc p WHERE p.oid = to_regprocedure('public.group_settings_set(bigint, integer, jsonb, jsonb)'))
SELECT
  to_regprocedure('public.chat_voice_begin(integer, integer, bigint, uuid, jsonb)') IS NOT NULL AS ran_57,
  EXISTS (SELECT 1 FROM pg_constraint c WHERE c.conrelid = to_regclass('public.group_reports') AND c.conname = 'group_reports_reason_check'
             AND pg_get_constraintdef(c.oid) LIKE '%indecent_voice%') AS ran_58,
  coalesce((SELECT md5(regexp_replace(prosrc, '\s', '', 'g')) = 'f45071dc52bbefe34e137ff5a7489d4e' FROM f), false) AS same_function,
  (SELECT count(*) FROM public.groups g WHERE g.settings ? 'voice') AS voice_groups,
  coalesce((SELECT prosrc LIKE '%when ''voice'' then%' FROM f), false) AS ran_59;
