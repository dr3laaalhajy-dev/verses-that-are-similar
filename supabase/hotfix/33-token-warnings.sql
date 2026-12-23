-- =============================================================================
-- 33-token-warnings.sql
--
-- يُشغَّل أولاً على matin-test، ثم على الإنتاج بموافقة، وقبل تغيير المفتاح إلى warn.
--
-- عدّاد وضع warn: صف واحد لكل لاعب مختلف في كل يوم (بتوقيت مكة) ونتيجة ومنصة.
-- لا يحفظ توكناً ولا كلمة سر ولا نص طلب ولا رقم لاعب ولا اسمه: player_key بصمة بمفتاح الخادم،
-- أو unknown لكل الطلبات التي لا تحمل اسم لاعب معروف.
-- للخادم فقط: RLS مفعّل بلا أي سياسة، ولا صلاحيات للمتصفح.
-- الحذف بعد 30 يوماً يقوم به الخادم في مهمة التنظيف اليومية الموجودة (cleanup-deleted).
--
-- قبل تشغيله: لا يُسجَّل شيء، والبطاقة تعرض "غير متاح"، ولا يتعطل أي طلب.
-- التراجع: 33-rollback.sql
-- =============================================================================

BEGIN;
SET LOCAL lock_timeout = '3s';

CREATE TABLE IF NOT EXISTS public.player_token_warnings (
  day        date NOT NULL,
  result     text NOT NULL,
  platform   text NOT NULL,
  player_key text NOT NULL,
  CONSTRAINT player_token_warnings_pkey PRIMARY KEY (day, result, platform, player_key),
  CONSTRAINT player_token_warnings_result_check CHECK (result IN ('no_token', 'invalid_token', 'identity_mismatch', 'unlisted_action')),
  CONSTRAINT player_token_warnings_platform_check CHECK (platform IN ('app', 'mobile_web', 'desktop_web', 'unknown')),
  CONSTRAINT player_token_warnings_key_check CHECK (player_key ~ '^([0-9a-f]{64}|unknown)$')
);

ALTER TABLE public.player_token_warnings ENABLE ROW LEVEL SECURITY;  -- بلا أي سياسة عمداً
REVOKE ALL ON public.player_token_warnings FROM PUBLIC;
REVOKE ALL ON public.player_token_warnings FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.player_token_warnings TO service_role;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- التحقق (قراءة فقط): rls = true، و policies = 0، و browser_can_read = false، و server_can_write = true
SELECT c.relrowsecurity AS rls,
       (SELECT count(*) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'player_token_warnings') AS policies,
       has_table_privilege('anon', c.oid, 'SELECT') OR has_table_privilege('authenticated', c.oid, 'SELECT') AS browser_can_read,
       has_table_privilege('service_role', c.oid, 'INSERT') AS server_can_write
FROM pg_class c
WHERE c.oid = 'public.player_token_warnings'::regclass;
