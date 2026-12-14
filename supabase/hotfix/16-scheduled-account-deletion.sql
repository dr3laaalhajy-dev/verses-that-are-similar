-- =============================================================================
-- 16-scheduled-account-deletion.sql
--
-- يضيف عمودي "deletedAt" و "scheduledDeleteAt" إلى جدول players
-- لدعم فترة السماح (3 أيام) قبل الحذف النهائي الدائم للحساب.
-- =============================================================================

BEGIN;

ALTER TABLE public.players ADD COLUMN IF NOT EXISTS "deletedAt" timestamptz;
ALTER TABLE public.players ADD COLUMN IF NOT EXISTS "scheduledDeleteAt" timestamptz;

CREATE INDEX IF NOT EXISTS idx_players_scheduled_delete_at
  ON public.players ("scheduledDeleteAt")
  WHERE "scheduledDeleteAt" IS NOT NULL;

COMMIT;

SELECT column_name, data_type, is_nullable
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name = 'players'
  AND column_name IN ('deletedAt', 'scheduledDeleteAt')
ORDER BY column_name;
