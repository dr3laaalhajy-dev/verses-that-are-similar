-- =============================================================================
-- 12-retire-old-admins.sql
--
-- لا يُشغَّل الآن. يُشغَّل على الإنتاج لاحقاً، وبموافقة، وبهذا الترتيب فقط:
--   1) بعد تطبيق 11-admin-player-link.sql (أعمدة player_id و revoked_at و token_version).
--   2) بعد نشر المرحلة 6 (لا دخول قديم بالاسم وكلمة المرور بعد الآن).
--   3) بعد أن يمنح المؤسس Omar و MO الصلاحية الجديدة من لوحة الإدارة (مرتبطة بحساب لعبهما)،
--      وبعد التأكد أن كلاً منهما فعّل حسابه ودخل لوحة الإدارة من الإعدادات فعلاً.
--
-- ماذا يفعل: يسحب كل صف في admins ليس مرتبطاً بحساب لعب (player_id فارغ) وليس FOUNDER:
--   revoked_at = now()، token_version + 1 (أي توكن قديم يُرفض فوراً)، password = NULL،
--   ويمسح أي رمز تفعيل (activation_code_hash و activation_expires_at).
-- لا يحذف أي صف، ولا يلمس المؤسس، ولا أي مشرف مرتبط بحساب لعب.
-- يمكن تشغيله مرتين بلا ضرر (المرة الثانية تزيد token_version فقط للصفوف نفسها).
-- =============================================================================

-- قبل: كل المشرفين. الصفوف التي ستُسحب هي التي player_id فيها فارغ ودورها ليس FOUNDER.
SELECT id, username, role, player_id, revoked_at, token_version,
       (password IS NOT NULL) AS has_password,
       (player_id IS NULL AND role IS DISTINCT FROM 'FOUNDER') AS will_be_retired
FROM public.admins
ORDER BY id;

BEGIN;

UPDATE public.admins
SET revoked_at            = now(),
    token_version         = COALESCE(token_version, 0) + 1,
    password              = NULL,
    activation_code_hash  = NULL,
    activation_expires_at = NULL
WHERE player_id IS NULL
  AND role IS DISTINCT FROM 'FOUNDER';

COMMIT;

-- بعد: يجب أن يكون revoked_at مملوءاً و has_password = false لكل صف غير مرتبط وليس FOUNDER،
-- وأن يبقى المؤسس والمشرفون المرتبطون كما كانوا.
SELECT id, username, role, player_id, revoked_at, token_version,
       (password IS NOT NULL) AS has_password
FROM public.admins
ORDER BY id;
