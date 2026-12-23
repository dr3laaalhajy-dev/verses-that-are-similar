-- =============================================================================
-- 31-players-password-default.sql
--
-- يُشغَّل أولاً على matin-test، ثم على الإنتاج بموافقة.
--
-- يحذف القيمة الافتراضية '1234' من عمود players.password، كي لا يُنشأ أي حساب جديد بكلمة سر معروفة.
-- بعده: صف جديد بلا كلمة سر يبقى NULL، ولا يمكن الدخول إليه بأي كلمة.
--
-- لا يغيّر أي صف موجود: الحسابات التي كلمة سرها 1234 الآن تبقى كما هي، ويطلب منها الخادم كلمة جديدة عند الدخول.
-- الكود يعمل قبله وبعده. يمكن تشغيله مرتين بلا ضرر.
-- التراجع: 31-rollback.sql
-- =============================================================================

BEGIN;
SET LOCAL lock_timeout = '3s';

ALTER TABLE public.players ALTER COLUMN password DROP DEFAULT;

COMMIT;

-- التحقق (قراءة فقط): سطر واحد، column_default فارغ و is_nullable = YES
SELECT column_name, column_default, is_nullable
FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'players' AND column_name = 'password';
