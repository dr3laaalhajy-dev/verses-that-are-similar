-- =============================================================================
-- 08-streak-last-day-rollback.sql — التراجع عن 08-streak-last-day.sql
--
-- يسحب صلاحية القراءة ثم يحذف العمودين "lastStreakDay" و "bestStreak".
-- تحذير: يضيع تاريخ آخر يوم وأطول ستريك لكل لاعب (لا يمكن استرجاعهما).
-- الكود يعمل بعد التراجع بسلوك آمن: يعرض الستريك المخزّن كما هو، ولا يزيده.
-- =============================================================================

BEGIN;

REVOKE SELECT ("lastStreakDay", "bestStreak") ON public.players FROM anon;
ALTER TABLE public.players DROP COLUMN IF EXISTS "lastStreakDay";
ALTER TABLE public.players DROP COLUMN IF EXISTS "bestStreak";

COMMIT;

-- تحقّق (قراءة فقط): المتوقع 0 صفوف
SELECT column_name
FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'players'
  AND column_name IN ('lastStreakDay', 'bestStreak');
