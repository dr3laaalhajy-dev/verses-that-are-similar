-- 10-login-attempts.sql
-- Counters for repeated wrong logins (api/_lib/loginThrottle.ts).
-- Holds only keyed hashes: never a username, an IP address or a device id.
-- Only the server (service role) uses it: RLS on with no policy, no grants to anon/authenticated.

CREATE TABLE IF NOT EXISTS public.login_attempts (
  key_hash        text        NOT NULL,
  scope           text        NOT NULL,
  fail_count      integer     NOT NULL DEFAULT 0,
  first_failed_at timestamptz NOT NULL DEFAULT now(),
  locked_until    timestamptz,
  expires_at      timestamptz NOT NULL,
  updated_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT login_attempts_pkey PRIMARY KEY (key_hash),
  CONSTRAINT login_attempts_key_hash_format CHECK (key_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT login_attempts_scope_check CHECK (scope IN ('device', 'network', 'account', 'ip', 'known')),
  CONSTRAINT login_attempts_fail_count_check CHECK (fail_count >= 0)
);

CREATE INDEX IF NOT EXISTS idx_login_attempts_expires_at ON public.login_attempts (expires_at);

ALTER TABLE public.login_attempts ENABLE ROW LEVEL SECURITY;  -- no policy on purpose
REVOKE ALL ON public.login_attempts FROM PUBLIC;
REVOKE ALL ON public.login_attempts FROM anon, authenticated;
