-- =============================================================================
-- 18-whats-new-albums.sql
--
-- ينشئ جدول ألبومات التحديثات الجديدة (ما الجديد) المدارة من المؤسس فقط.
-- لا يمكن تفعيل أكثر من ألبوم واحد ("is_active = true") في نفس الوقت.
-- =============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.app_update_albums (
  id text PRIMARY KEY,
  title text NOT NULL DEFAULT '',
  version_label text NOT NULL DEFAULT '',
  is_active boolean NOT NULL DEFAULT false,
  revision integer NOT NULL DEFAULT 1,
  slides jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_app_update_albums_active
  ON public.app_update_albums (is_active)
  WHERE is_active = true;

ALTER TABLE public.app_update_albums ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.app_update_albums FROM PUBLIC;
REVOKE ALL ON public.app_update_albums FROM anon, authenticated;

COMMIT;

SELECT column_name, data_type, is_nullable
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name = 'app_update_albums'
ORDER BY ordinal_position;
