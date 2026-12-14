-- =============================================================================
-- 20-player-device-tokens.sql
--
-- ربط رموز إشعارات الأجهزة (FCM Tokens) بمعرّف اللاعب الفعلي (players.id integer)
-- بدلاً من الاعتماد على device_tokens.user_id ذي النوع uuid المرتبط بـ auth.users،
-- وذلك لضمان وصول الإشعارات الموجهة («مستخدمون محددون») خارج التطبيق بدقة.
--
-- ملاحظة: التطبيق يملك آلية بديلة تلقائية عبر system_settings (id = 7) إذا لم
-- يُشغَّل هذا الملف بعد، وبعد تشغيله تُخزَّن الروابط مباشرة هنا.
-- =============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.player_device_tokens (
  id         uuid        NOT NULL DEFAULT gen_random_uuid(),
  player_id  integer     NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
  token      text        NOT NULL,
  platform   text        NOT NULL DEFAULT 'web',
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT player_device_tokens_pkey PRIMARY KEY (id),
  CONSTRAINT player_device_tokens_token_key UNIQUE (token)
);

CREATE INDEX IF NOT EXISTS idx_player_device_tokens_player_id
  ON public.player_device_tokens (player_id, updated_at DESC);

ALTER TABLE public.player_device_tokens ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.player_device_tokens FROM PUBLIC;
REVOKE ALL ON public.player_device_tokens FROM anon, authenticated;

COMMIT;
