-- =============================================================================
-- 65-check.sql
--
-- قراءة فقط: لا يغيّر شيئاً. يُشغَّل قبل 65-player-learning.sql، على matin-test ثم على الإنتاج.
--
-- المتوقع صف واحد: players_table = true، id_type = integer، ran_65 = false
-- إن اختلف شيء فلا تشغّل 65. بعد 65 يعطي ran_65 = true، وهذا طبيعي.
-- =============================================================================
SELECT
  to_regclass('public.players') IS NOT NULL AS players_table,
  (SELECT c.data_type FROM information_schema.columns c WHERE c.table_schema = 'public' AND c.table_name = 'players' AND c.column_name = 'id') AS id_type,
  to_regclass('public.player_learning') IS NOT NULL AS ran_65;
