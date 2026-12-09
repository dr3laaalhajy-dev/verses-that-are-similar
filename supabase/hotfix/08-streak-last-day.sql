-- =============================================================================
-- 08-streak-last-day.sql
--
-- ⚠️ يُشغَّل على matin-test أولاً فقط. لا تشغّله على الإنتاج قبل التجربة والموافقة.
-- ⚠️ يُشغَّل قبل نشر كود فرع streak-server (الكود يعمل بدونه، لكن الستريك لا يزيد حتى يُشغَّل).
--
-- الهدف: الستريك يملكه الخادم، بالأيام التقويمية بتوقيت ثابت +3 (دمشق).
--   1) عمود "lastStreakDay" (date): آخر يوم أُنجز فيه التحدي اليومي. فارغ = منقطع (يظهر 0).
--   2) عمود "bestStreak" (int): أطول ستريك وصله اللاعب. لا ينقص أبداً.
--      شارة daily_streak_30 تُحسب منه، فلا تُسحب شارة حصل عليها لاعب عندما ينقطع الستريك.
--   3) المتصفح (anon) يقرأ العمودين فقط. الكتابة عليهما من الخادم وحده (/api بـ service_role).
--   4) تعبئة لمرة واحدة للصفوف الحالية:
--        streak > 0  ->  "lastStreakDay" = تاريخ ("updatedAt" + 3 ساعات)
--        "bestStreak" = streak الحالي
--      والباقي يبقى فارغاً = 0.
--
-- ملاحظة على الكتابة: منع anon من كتابة العمودين يعتمد على 07-players-lockdown.sql.
-- قبل تشغيل 07 يملك anon صلاحية UPDATE على الجدول كله، وهذه تشمل أي عمود جديد.
--
-- القائمة مثبّتة باختبار: tests/players-browser-columns.test.ts (BROWSER_STREAK_COLUMNS).
-- كله داخل معاملة واحدة: أي خطأ يلغي كل شيء. يمكن تشغيله مرتين بلا ضرر.
-- التراجع: 08-streak-last-day-rollback.sql
-- =============================================================================

BEGIN;

-- 1) العمودان
ALTER TABLE public.players ADD COLUMN IF NOT EXISTS "lastStreakDay" date;
ALTER TABLE public.players ADD COLUMN IF NOT EXISTS "bestStreak" integer NOT NULL DEFAULT 0;

-- 2) القراءة فقط للمتصفح (لا UPDATE ولا INSERT)
GRANT SELECT ("lastStreakDay", "bestStreak") ON public.players TO anon;

-- 3) التعبئة لمرة واحدة (اليوم بتوقيت +3 ثابت، مستقل عن منطقة الجلسة الزمنية)
UPDATE public.players
SET "lastStreakDay" = (("updatedAt" AT TIME ZONE 'UTC') + interval '3 hours')::date
WHERE COALESCE(streak, 0) > 0
  AND "lastStreakDay" IS NULL
  AND "updatedAt" IS NOT NULL;

UPDATE public.players
SET "bestStreak" = streak
WHERE COALESCE(streak, 0) > COALESCE("bestStreak", 0);

COMMIT;

-- =============================================================================
-- تحقّق بعد التشغيل (قراءة فقط): المتوقع
--   anon: SELECT = yes و UPDATE = no على العمودين (UPDATE = yes إذا لم يُشغَّل 07 بعد)
--   الأعداد: كل صف streak > 0 له lastStreakDay، و bestStreak >= streak دائماً
-- =============================================================================
SELECT 'privilege' AS section, c AS item,
       'SELECT=' || CASE WHEN has_column_privilege('anon', 'public.players', c, 'SELECT') THEN 'yes' ELSE 'no' END
       || ' | UPDATE=' || CASE WHEN has_column_privilege('anon', 'public.players', c, 'UPDATE') THEN 'yes' ELSE 'no' END AS found
FROM unnest(ARRAY['lastStreakDay', 'bestStreak']) AS c
UNION ALL
SELECT 'count', 'streak > 0', count(*)::text FROM public.players WHERE COALESCE(streak, 0) > 0
UNION ALL
SELECT 'count', 'streak > 0 بلا lastStreakDay', count(*)::text
FROM public.players WHERE COALESCE(streak, 0) > 0 AND "lastStreakDay" IS NULL
UNION ALL
SELECT 'count', 'bestStreak < streak (يجب 0)', count(*)::text
FROM public.players WHERE COALESCE("bestStreak", 0) < COALESCE(streak, 0)
UNION ALL
SELECT 'count', 'bestStreak >= 30', count(*)::text FROM public.players WHERE "bestStreak" >= 30;
