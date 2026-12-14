-- =============================================================================
-- 21-player-score-reached-at.sql
--
-- عمود مخصص لتسجيل لحظة وصول اللاعب إلى نقاطه أو كؤوسه الحالية ("scoreUpdatedAt")
-- لضمان أن اللاعب الأسبق وصولاً لنفس عدد النقاط والكؤوس يظل متصدراً في لوحة المتصدرين
-- وفي قائمة إدارة المستخدمين حتى يسبقه الآخر بعدد أعلى، دون التأثر بتعديل الاسم أو الصورة.
--
-- ملاحظة: يعمل الكود فوراً بالاعتماد على updatedAt / createdAt كبديل تلقائي حتى قبل تشغيل هذا الملف.
-- =============================================================================

BEGIN;

ALTER TABLE public.players
  ADD COLUMN IF NOT EXISTS "scoreUpdatedAt" timestamptz;

UPDATE public.players
SET "scoreUpdatedAt" = COALESCE("updatedAt", "createdAt", now())
WHERE "scoreUpdatedAt" IS NULL;

CREATE INDEX IF NOT EXISTS idx_players_ranking_tiebreak
  ON public.players (cups DESC, points DESC, "scoreUpdatedAt" ASC, "createdAt" ASC, id ASC);

COMMIT;
