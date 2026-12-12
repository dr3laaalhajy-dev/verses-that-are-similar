-- =============================================================================
-- 11-admin-player-link.sql
--
-- ⚠️ يُشغَّل على matin-test أولاً فقط. لا تشغّله على الإنتاج قبل التجربة والموافقة.
-- الكود الحالي يعمل بدونه وبعده: لا يقرأ أي عمود من هذه الأعمدة بعد.
--
-- الهدف: ربط حساب المشرف بحساب لعب (المرحلة الأولى من تصميم الإدارة الجديد).
--   1) admins.player_id            حساب اللعب المرتبط (فريد، يصبح فارغاً إذا حُذف اللاعب)
--   2) admins.activation_code_hash  بصمة كود التفعيل لمرة واحدة (لا يُخزَّن الكود نفسه)
--   3) admins.activation_expires_at انتهاء صلاحية كود التفعيل
--   4) admins.activated_at          وقت التفعيل
--   5) admins.revoked_at            وقت سحب الصلاحية (فارغ = فعّال)
--   6) admins.token_version         يزيد عند السحب أو الطوارئ لإبطال الجلسات القديمة
--   7) admins.password يقبل الفراغ  (مشرف جديد لم يضع رمزه بعد)
--
-- لا يستعمل أعمدة غير موجودة في الإنتاج (admins.createdAt/updatedAt، admin_codes.createdBy/usedAt).
-- كله داخل معاملة واحدة: أي خطأ يلغي كل شيء. يمكن تشغيله مرتين بلا ضرر.
-- التراجع: 11-rollback.sql
-- =============================================================================

BEGIN;

-- 1) الأعمدة
ALTER TABLE public.admins ADD COLUMN IF NOT EXISTS player_id             integer;
ALTER TABLE public.admins ADD COLUMN IF NOT EXISTS activation_code_hash  text;
ALTER TABLE public.admins ADD COLUMN IF NOT EXISTS activation_expires_at timestamptz;
ALTER TABLE public.admins ADD COLUMN IF NOT EXISTS activated_at          timestamptz;
ALTER TABLE public.admins ADD COLUMN IF NOT EXISTS revoked_at            timestamptz;
ALTER TABLE public.admins ADD COLUMN IF NOT EXISTS token_version         integer NOT NULL DEFAULT 0;

-- 2) player_id: فريد، ويشير إلى players(id)، ويصبح فارغاً إذا حُذف اللاعب
--    (قيدان بأسماء ثابتة، يُضافان فقط إن لم يكونا موجودين)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'admins_player_id_key' AND conrelid = 'public.admins'::regclass
  ) THEN
    ALTER TABLE public.admins ADD CONSTRAINT admins_player_id_key UNIQUE (player_id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'admins_player_id_fkey' AND conrelid = 'public.admins'::regclass
  ) THEN
    ALTER TABLE public.admins ADD CONSTRAINT admins_player_id_fkey
      FOREIGN KEY (player_id) REFERENCES public.players(id) ON DELETE SET NULL;
  END IF;
END $$;

-- 3) كلمة المرور (الرمز) تقبل الفراغ
ALTER TABLE public.admins ALTER COLUMN password DROP NOT NULL;

COMMIT;

-- تأكيد: يجب أن تظهر 7 صفوف (6 أعمدة جديدة + password بقيمة is_nullable = YES)
SELECT column_name, data_type, is_nullable, column_default
FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'admins'
  AND column_name IN ('player_id', 'activation_code_hash', 'activation_expires_at',
                      'activated_at', 'revoked_at', 'token_version', 'password')
ORDER BY column_name;

-- تأكيد: يجب أن يظهر القيدان
SELECT conname, pg_get_constraintdef(oid) AS definition
FROM pg_constraint
WHERE conrelid = 'public.admins'::regclass
  AND conname IN ('admins_player_id_key', 'admins_player_id_fkey');
