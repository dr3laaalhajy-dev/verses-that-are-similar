-- =============================================================================
-- 17-admin-activity-logs.sql
--
-- ينشئ جدول سجل نشاط المشرفين ومساعدي المؤسس (خاص بالمؤسس فقط)
-- لتسجيل كافة الإضافات والتعديلات والحذف والحظر وتغييرات النقاط والكؤوس.
-- =============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.admin_activity_logs (
  id bigserial PRIMARY KEY,
  actor_admin_id integer,
  actor_player_id integer,
  actor_name text NOT NULL DEFAULT '',
  actor_username text NOT NULL DEFAULT '',
  actor_role text NOT NULL DEFAULT 'ADMIN',
  action text NOT NULL,
  summary text NOT NULL,
  target_type text,
  target_id text,
  target_name text,
  details jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_admin_activity_logs_created_at
  ON public.admin_activity_logs (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_admin_activity_logs_actor_role
  ON public.admin_activity_logs (actor_role, created_at DESC);

ALTER TABLE public.admin_activity_logs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.admin_activity_logs FROM PUBLIC;
REVOKE ALL ON public.admin_activity_logs FROM anon, authenticated;

COMMIT;

SELECT column_name, data_type, is_nullable
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name = 'admin_activity_logs'
ORDER BY ordinal_position;
