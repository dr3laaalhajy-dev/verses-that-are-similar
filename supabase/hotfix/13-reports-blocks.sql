-- =============================================================================
-- 13-reports-blocks.sql
--
-- لا يُشغَّل الآن. يُشغَّل أولاً على matin-test، ثم على الإنتاج لاحقاً وبموافقة.
--
-- جدولان جديدان لميزة الإبلاغ والحظر:
--   player_reports  بلاغات اللاعبين عن لاعبين آخرين (تراجعها الإدارة)
--   player_blocks   قائمة الحظر: من حظر من
-- النوع: players.id و admins.id من نوع integer (SERIAL)، مثل player_sessions.player_id
-- و admins.player_id في 11-admin-player-link.sql.
--
-- حذف الحساب (حذف صف players):
--   - البلاغات عن اللاعب المحذوف وكل صفوف الحظر التي هو طرف فيها تُحذف (ON DELETE CASCADE).
--   - البلاغات التي أرسلها هو تبقى للإدارة بلا معرّفه (reporter_id يصبح NULL).
--
-- الوصول من الخادم فقط (مفتاح الخدمة): RLS مفعّل بلا سياسات، ولا صلاحيات لـ anon أو
-- authenticated، مثل login_attempts.
-- كله داخل معاملة واحدة، و IF NOT EXISTS في كل مكان: يمكن تشغيله مرتين بلا ضرر.
-- =============================================================================

BEGIN;

-- 1) البلاغات
CREATE TABLE IF NOT EXISTS public.player_reports (
  id          uuid        NOT NULL DEFAULT gen_random_uuid(),
  reporter_id integer     REFERENCES public.players(id) ON DELETE SET NULL,
  reported_id integer     NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
  reason      text        NOT NULL,
  note        text,
  status      text        NOT NULL DEFAULT 'new',
  created_at  timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz,
  reviewed_by integer     REFERENCES public.admins(id) ON DELETE SET NULL,
  CONSTRAINT player_reports_pkey PRIMARY KEY (id),
  CONSTRAINT player_reports_reason_check
    CHECK (reason IN ('offensive_name', 'offensive_behavior', 'cheating', 'other')),
  CONSTRAINT player_reports_note_length CHECK (note IS NULL OR char_length(note) <= 200),
  CONSTRAINT player_reports_status_check CHECK (status IN ('new', 'reviewed', 'dismissed'))
);

CREATE INDEX IF NOT EXISTS idx_player_reports_status_created
  ON public.player_reports (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_player_reports_reporter_reported
  ON public.player_reports (reporter_id, reported_id, created_at);

-- 2) الحظر
CREATE TABLE IF NOT EXISTS public.player_blocks (
  blocker_id integer     NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
  blocked_id integer     NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT player_blocks_pkey PRIMARY KEY (blocker_id, blocked_id),
  CONSTRAINT player_blocks_not_self CHECK (blocker_id <> blocked_id)
);

CREATE INDEX IF NOT EXISTS idx_player_blocks_blocked_id ON public.player_blocks (blocked_id);

-- 3) الخادم فقط
ALTER TABLE public.player_reports ENABLE ROW LEVEL SECURITY;  -- بلا سياسات عن قصد
ALTER TABLE public.player_blocks  ENABLE ROW LEVEL SECURITY;  -- بلا سياسات عن قصد
REVOKE ALL ON public.player_reports FROM PUBLIC;
REVOKE ALL ON public.player_reports FROM anon, authenticated;
REVOKE ALL ON public.player_blocks  FROM PUBLIC;
REVOKE ALL ON public.player_blocks  FROM anon, authenticated;

COMMIT;

-- تأكيد: يجب أن يظهر الجدولان و rls_enabled = true، ولا صلاحيات لـ anon أو authenticated.
SELECT c.relname AS table_name, c.relrowsecurity AS rls_enabled,
       (SELECT count(*) FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = c.relname) AS policies
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relname IN ('player_reports', 'player_blocks')
ORDER BY c.relname;

SELECT table_name, grantee, privilege_type
FROM information_schema.role_table_grants
WHERE table_schema = 'public'
  AND table_name IN ('player_reports', 'player_blocks')
  AND grantee IN ('anon', 'authenticated', 'PUBLIC')
ORDER BY table_name, grantee;  -- يجب ألا يُرجع أي صف
