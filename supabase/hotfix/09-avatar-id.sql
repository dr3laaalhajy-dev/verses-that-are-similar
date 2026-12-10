-- =============================================================================
-- 09-avatar-id.sql
--
-- ⚠️ يُشغَّل على matin-test أولاً فقط. لا تشغّله على الإنتاج قبل التجربة والموافقة.
-- الكود يعمل بدونه: اللاعب يرى الحرف الأول كما الآن، واختيار الصورة لا يُحفظ حتى يُشغَّل.
--
-- الهدف: صورة البروفايل الجاهزة (public/avatars/avatar-01.webp ... avatar-24.webp).
--   1) عمود "avatarId" (نص قصير، فارغ افتراضياً = الحرف الأول).
--   2) قيد يقبل فقط الصيغة avatar-NN أو الفراغ. القائمة الدقيقة (01 إلى 24) يفرضها الخادم
--      (api/_lib/avatars.ts)، فإضافة صور لاحقاً لا تحتاج SQL جديداً.
--   3) المتصفح (anon) يقرأ العمود فقط. الكتابة من الخادم وحده
--      (/api/player-register action=set-avatar بـ service_role).
--
-- ملاحظة على الكتابة: منع anon من كتابة العمود يعتمد على 07-players-lockdown.sql.
-- قبل تشغيل 07 يملك anon صلاحية UPDATE على الجدول كله، وهذه تشمل أي عمود جديد
-- (والقيد أعلاه يحصر القيمة في avatar-NN على كل حال).
--
-- القائمة مثبّتة باختبار: tests/players-browser-columns.test.ts (BROWSER_AVATAR_COLUMNS).
-- كله داخل معاملة واحدة: أي خطأ يلغي كل شيء. يمكن تشغيله مرتين بلا ضرر.
-- التراجع: 09-avatar-id-rollback.sql
-- =============================================================================

BEGIN;

-- 1) العمود
ALTER TABLE public.players ADD COLUMN IF NOT EXISTS "avatarId" text DEFAULT NULL;

-- 2) القيد: avatar-NN أو فارغ
ALTER TABLE public.players DROP CONSTRAINT IF EXISTS players_avatar_id_format;
ALTER TABLE public.players ADD CONSTRAINT players_avatar_id_format
  CHECK ("avatarId" IS NULL OR "avatarId" ~ '^avatar-[0-9]{2}$');

-- 3) القراءة فقط للمتصفح (لا UPDATE ولا INSERT)
GRANT SELECT ("avatarId") ON public.players TO anon;

COMMIT;

-- =============================================================================
-- تحقّق بعد التشغيل (قراءة فقط): المتوقع
--   anon: SELECT = yes و UPDATE = no (UPDATE = yes إذا لم يُشغَّل 07 بعد)
--   العمود موجود من نوع text، والقيد موجود
-- =============================================================================
SELECT 'privilege' AS section, 'avatarId' AS item,
       'SELECT=' || CASE WHEN has_column_privilege('anon', 'public.players', 'avatarId', 'SELECT') THEN 'yes' ELSE 'no' END
       || ' | UPDATE=' || CASE WHEN has_column_privilege('anon', 'public.players', 'avatarId', 'UPDATE') THEN 'yes' ELSE 'no' END AS found
UNION ALL
SELECT 'column', column_name, data_type
FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'players' AND column_name = 'avatarId'
UNION ALL
SELECT 'constraint', conname, pg_get_constraintdef(oid)
FROM pg_constraint
WHERE conrelid = 'public.players'::regclass AND conname = 'players_avatar_id_format';
