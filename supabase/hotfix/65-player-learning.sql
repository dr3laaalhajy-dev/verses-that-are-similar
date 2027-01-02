-- =============================================================================
-- 65-player-learning.sql
--
-- "مستواي في الحفظ" و"ملخص أسبوعي": آخر 20 نتيجة للاعب في كل سورة، وعدد أسئلته وصفحاته في آخر 15 يوماً.
-- ينشئ جدولاً جديداً فارغاً ودالة واحدة. لا يلمس أي بيانات موجودة. يمكن تشغيله مرتين بلا ضرر.
-- قبله: 65-check.sql. التراجع: 65-rollback.sql
--
-- الخادم وحده يقرأ ويكتب. المتصفح لا يصل إلى الجدول ولا إلى الدالة.
-- =============================================================================

BEGIN;
SET LOCAL lock_timeout = '3s';

CREATE TABLE IF NOT EXISTS public.player_learning (
  player_id  integer     NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
  surahs     jsonb       NOT NULL DEFAULT '{}',  -- رقم السورة: نتائجها، 1 صحيحة و0 خاطئة، والأحدث في الآخر
  days       jsonb       NOT NULL DEFAULT '{}',  -- اليوم بتوقيت مكة: answered و right و pages
  batches    text[]      NOT NULL DEFAULT '{}',  -- آخر ما وصل، حتى لا يُحسب مرتين
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT player_learning_pkey PRIMARY KEY (player_id)
);
ALTER TABLE public.player_learning ENABLE ROW LEVEL SECURITY;  -- بلا سياسات عن قصد
REVOKE ALL ON public.player_learning FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.player_learning TO service_role;

-- الخادم يفحص القيم قبلها (api/_lib/learningRules.ts). القفل على صف اللاعب: جهازان معاً لا يضيع منهما شيء
CREATE OR REPLACE FUNCTION public.learning_add(p_player integer, p_batch text, p_surahs jsonb, p_days jsonb, p_today date)
 RETURNS TABLE (surahs jsonb, days jsonb)
 LANGUAGE plpgsql
 SECURITY INVOKER
 SET search_path = public, pg_temp
AS $function$
#variable_conflict use_column
declare
  r public.player_learning;
  k text;
  v jsonb;
  was jsonb;
begin
  insert into public.player_learning (player_id) values (p_player) on conflict (player_id) do nothing;
  select l.* into r from public.player_learning l where l.player_id = p_player for update;

  if not (p_batch = any (r.batches)) then
    for k, v in select e.key, e.value from jsonb_each(coalesce(p_surahs, '{}')) e loop
      r.surahs := r.surahs || jsonb_build_object(k, right(coalesce(r.surahs ->> k, '') || (v #>> '{}'), 20));
    end loop;

    for k, v in select e.key, e.value from jsonb_each(coalesce(p_days, '{}')) e loop
      was := coalesce(r.days -> k, '{}');
      r.days := r.days || jsonb_build_object(k, jsonb_build_object(
        'answered', least(2000, coalesce((was ->> 'answered')::integer, 0) + coalesce((v ->> 'answered')::integer, 0)),
        'right',    least(2000, coalesce((was ->> 'right')::integer, 0) + coalesce((v ->> 'right')::integer, 0)),
        'pages',    least(604, coalesce((was ->> 'pages')::integer, 0) + coalesce((v ->> 'pages')::integer, 0))));
    end loop;
    select coalesce(jsonb_object_agg(e.key, e.value), '{}') into r.days
      from jsonb_each(r.days) e where e.key >= (p_today - 14)::text;

    update public.player_learning l
       set surahs = r.surahs, days = r.days, batches = (array_prepend(p_batch, r.batches))[1:20], updated_at = now()
     where l.player_id = p_player;
  end if;

  return query select r.surahs, r.days;
end $function$;
REVOKE ALL ON FUNCTION public.learning_add(integer, text, jsonb, jsonb, date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.learning_add(integer, text, jsonb, jsonb, date) TO service_role;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- التحقق (قراءة فقط): صف واحد، والمتوقع:
-- rls = true، policies = 0، saved_players = 0 (أول مرة)، browser_can_use = false، browser_can_run = false، server_can_use = true
SELECT
  (SELECT c.relrowsecurity FROM pg_class c WHERE c.oid = 'public.player_learning'::regclass) AS rls,
  (SELECT count(*) FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = 'player_learning') AS policies,
  (SELECT count(*) FROM public.player_learning) AS saved_players,
  (SELECT bool_or(has_table_privilege(r, 'public.player_learning', 'SELECT, INSERT, UPDATE, DELETE')) FROM unnest(ARRAY['anon', 'authenticated']) r) AS browser_can_use,
  (SELECT bool_or(has_function_privilege(r, 'public.learning_add(integer, text, jsonb, jsonb, date)', 'EXECUTE')) FROM unnest(ARRAY['anon', 'authenticated']) r) AS browser_can_run,
  has_table_privilege('service_role', 'public.player_learning', 'INSERT')
    AND has_function_privilege('service_role', 'public.learning_add(integer, text, jsonb, jsonb, date)', 'EXECUTE') AS server_can_use;
