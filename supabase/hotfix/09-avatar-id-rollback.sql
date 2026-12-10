-- =============================================================================
-- 09-avatar-id-rollback.sql — التراجع عن 09-avatar-id.sql
--
-- يسحب صلاحية القراءة ثم يحذف القيد والعمود "avatarId".
-- تحذير: تضيع الصورة التي اختارها كل لاعب (لا يمكن استرجاعها).
-- الكود يعمل بعد التراجع بسلوك آمن: يعرض الحرف الأول، واختيار الصورة لا يُحفظ.
-- =============================================================================

BEGIN;

REVOKE SELECT ("avatarId") ON public.players FROM anon;
ALTER TABLE public.players DROP CONSTRAINT IF EXISTS players_avatar_id_format;
ALTER TABLE public.players DROP COLUMN IF EXISTS "avatarId";

COMMIT;

-- تحقّق (قراءة فقط): المتوقع 0 صفوف
SELECT column_name
FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'players'
  AND column_name = 'avatarId';
