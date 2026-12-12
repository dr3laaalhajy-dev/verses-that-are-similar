-- =============================================================================
-- 11-rollback.sql
--
-- يتراجع عن 11-admin-player-link.sql: يحذف الأعمدة الستة وقيديها، ويعيد NOT NULL على password.
-- ⚠️ يمسح ربط المشرفين بحسابات اللعب وأكواد التفعيل وتواريخها نهائياً.
-- يتوقف دون تغيير شيء إذا وُجد مشرف بلا كلمة مرور (لأن NOT NULL سيفشل عليه):
--   ضع له كلمة مرور أو احذفه أولاً.
-- كله داخل معاملة واحدة. يمكن تشغيله مرتين بلا ضرر.
-- =============================================================================

BEGIN;

-- 0) فحص قبل أي تغيير
DO $$
DECLARE
  v_missing integer;
BEGIN
  SELECT count(*) INTO v_missing FROM public.admins WHERE password IS NULL;
  IF v_missing > 0 THEN
    RAISE EXCEPTION 'توقف: % مشرف بلا كلمة مرور. لا يمكن إعادة NOT NULL. لم يتغير شيء.', v_missing;
  END IF;
END $$;

-- 1) القيدان
ALTER TABLE public.admins DROP CONSTRAINT IF EXISTS admins_player_id_fkey;
ALTER TABLE public.admins DROP CONSTRAINT IF EXISTS admins_player_id_key;

-- 2) الأعمدة
ALTER TABLE public.admins DROP COLUMN IF EXISTS player_id;
ALTER TABLE public.admins DROP COLUMN IF EXISTS activation_code_hash;
ALTER TABLE public.admins DROP COLUMN IF EXISTS activation_expires_at;
ALTER TABLE public.admins DROP COLUMN IF EXISTS activated_at;
ALTER TABLE public.admins DROP COLUMN IF EXISTS revoked_at;
ALTER TABLE public.admins DROP COLUMN IF EXISTS token_version;

-- 3) كلمة المرور مطلوبة كما كانت
ALTER TABLE public.admins ALTER COLUMN password SET NOT NULL;

COMMIT;

-- تأكيد: يجب أن يظهر صف واحد فقط (password بقيمة is_nullable = NO)
SELECT column_name, is_nullable
FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'admins'
  AND column_name IN ('player_id', 'activation_code_hash', 'activation_expires_at',
                      'activated_at', 'revoked_at', 'token_version', 'password');
