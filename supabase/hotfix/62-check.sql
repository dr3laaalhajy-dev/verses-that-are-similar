-- =============================================================================
-- 62-check.sql
--
-- قراءة فقط: لا يغيّر شيئاً. يُشغَّل بعد 58 وقبل 62-child-evidence.sql، على matin-test ثم على الإنتاج.
--
-- المتوقع صف واحد:
-- ran_57 = true، ran_58 = true، hold_respected = true، names_free = true، child_reports = رقم تحتفظ به، ran_62 = false
-- إن اختلف شيء فلا تشغّل 62. child_reports: بلاغات "خطر على طفل" في آخر سنة، ويجب أن يظهر الرقم نفسه في noted_reports بعد 62.
-- بعد 62 يعطي names_free = false و ran_62 = true، وهذا طبيعي.
-- =============================================================================
SELECT
  to_regprocedure('public.chat_voice_begin(integer, integer, bigint, uuid, jsonb)') IS NOT NULL AS ran_57,
  to_regclass('public.chat_auto_stops') IS NOT NULL AS ran_58,
  coalesce(pg_get_functiondef(to_regprocedure('public.chat_images_take(integer)')) LIKE '%i.hold_until is null or i.hold_until < now()%', false) AS hold_respected,
  to_regclass('public.chat_child_evidence') IS NULL
    AND NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('chat_child_note', 'chat_child_keep', 'chat_child_decide'))
    AND NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgname IN ('chat_child_note', 'chat_child_keep')) AS names_free,
  (SELECT count(*) FROM public.player_reports r WHERE r.reason = 'child_danger' AND r.created_at > now() - interval '1 year')
    + (SELECT count(*) FROM public.group_reports r WHERE r.reason = 'child_danger' AND r.reported_id IS NOT NULL AND r.created_at > now() - interval '1 year') AS child_reports,
  to_regclass('public.chat_child_evidence') IS NOT NULL AS ran_62;
