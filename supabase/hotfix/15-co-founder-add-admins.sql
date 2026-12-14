-- =============================================================================
-- 15-co-founder-add-admins.sql
--
-- يضيف عمود "canManageAdmins" إلى جدول admins للسماح للمؤسس باختيار
-- مساعد مؤسس يمكنه إضافة مشرفين جدد فقط (دون صلاحية إضافة مساعد مؤسس).
-- =============================================================================

BEGIN;

ALTER TABLE public.admins ADD COLUMN IF NOT EXISTS "canManageAdmins" boolean NOT NULL DEFAULT false;

COMMIT;

SELECT column_name, data_type, is_nullable, column_default
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name = 'admins'
  AND column_name = 'canManageAdmins';
