-- =============================================================================
-- 14-app-ratings.sql
--
-- جدول تقييمات وملاحظات اللاعبين للتطبيق (تصل للإدارة في لوحة التحكم):
--   app_ratings
-- كل لاعب له تقييم واحد محدَّث (player_id UNIQUE): التقييم الجديد يستبدل السابق.
--
-- حذف الحساب (حذف صف players):
--   - يبقى التقييم والملاحظة للإدارة بلا معرّف اللاعب (player_id يصبح NULL).
--   - يُسمح بعدة صفوف player_id = NULL في PostgreSQL لأن UNIQUE لا يمنع تكرار NULL.
--
-- الوصول من الخادم فقط (مفتاح الخدمة): RLS مفعّل بلا سياسات، ولا صلاحيات لـ anon أو
-- authenticated، مثل player_reports.
-- كله داخل معاملة واحدة، و IF NOT EXISTS في كل مكان: يمكن تشغيله مرتين بلا ضرر.
-- =============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.app_ratings (
  id          uuid        NOT NULL DEFAULT gen_random_uuid(),
  player_id   integer     REFERENCES public.players(id) ON DELETE SET NULL,
  rating      integer     NOT NULL,
  note        text,
  status      text        NOT NULL DEFAULT 'new',
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz,
  reviewed_by integer     REFERENCES public.admins(id) ON DELETE SET NULL,
  CONSTRAINT app_ratings_pkey PRIMARY KEY (id),
  CONSTRAINT app_ratings_player_unique UNIQUE (player_id),
  CONSTRAINT app_ratings_rating_check CHECK (rating >= 1 AND rating <= 5),
  CONSTRAINT app_ratings_note_length CHECK (note IS NULL OR char_length(note) <= 500),
  CONSTRAINT app_ratings_status_check CHECK (status IN ('new', 'reviewed'))
);

CREATE INDEX IF NOT EXISTS idx_app_ratings_updated_at
  ON public.app_ratings (updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_app_ratings_status_updated
  ON public.app_ratings (status, updated_at DESC);

ALTER TABLE public.app_ratings ENABLE ROW LEVEL SECURITY; -- بلا سياسات عن قصد
REVOKE ALL ON public.app_ratings FROM PUBLIC;
REVOKE ALL ON public.app_ratings FROM anon, authenticated;

COMMIT;

SELECT c.relname AS table_name, c.relrowsecurity AS rls_enabled,
       (SELECT count(*) FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = c.relname) AS policies
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relname = 'app_ratings';

SELECT table_name, grantee, privilege_type
FROM information_schema.role_table_grants
WHERE table_schema = 'public'
  AND table_name = 'app_ratings'
  AND grantee IN ('anon', 'authenticated', 'PUBLIC')
ORDER BY table_name, grantee;
