-- =============================================================================
-- 28-admin-permissions.sql
--
-- يُشغَّل أولاً على matin-test، ثم على الإنتاج بموافقة.
--
-- يضيف عموداً واحداً إلى admins: ما خصّصه المؤسس لكل مشرف، قسماً قسماً.
--   {"stats": ["rooms"], "users": ["points"]}   يظهر أو يُسمح له بهذه فقط من القسمين
--   قسم غير مذكور، أو NULL                       كل القسم كما هو الآن
--
-- لا يغيّر صلاحية أي مشرف موجود: القيمة NULL للجميع. الكود يعمل قبله وبعده: قبله لا يظهر التخصيص.
-- كله داخل معاملة واحدة، و IF NOT EXISTS: يمكن تشغيله مرتين بلا ضرر.
-- التراجع: 28-rollback.sql
-- =============================================================================

BEGIN;

ALTER TABLE public.admins
  ADD COLUMN IF NOT EXISTS permissions jsonb
    CONSTRAINT admins_permissions_object
    CHECK (permissions IS NULL OR jsonb_typeof(permissions) = 'object');

COMMIT;

-- كي يظهر العمود للخادم فوراً
NOTIFY pgrst, 'reload schema';

-- التحقق (قراءة فقط): سطر واحد، النوع jsonb و is_nullable = YES
SELECT column_name, data_type, is_nullable
FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'admins' AND column_name = 'permissions';
