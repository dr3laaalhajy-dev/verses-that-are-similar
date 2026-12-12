-- =============================================================================
-- 11-link-admins.sql
--
-- ⛔ لا يُشغَّل الآن. يُشغَّل على الإنتاج لاحقاً، بعد 11-admin-player-link.sql، وبموافقة.
--
-- يربط المؤسس فقط (admins.id = 5، role = FOUNDER) بحساب لعبه (players.id = 53، username = alaa).
-- لا يربط Omar (id 17) ولا MO (id 18): يُعطَون الصلاحية لاحقاً من لوحة الإدارة.
-- لا يغيّر كلمة المرور (الرمز) ولا token_version: جلسة المؤسس الحالية تبقى كما هي.
--
-- كيف تُغيَّر القيمة (إن احتجت يوماً): رقم حساب اللعب مكتوب مرتين أدناه، في السطر
--   v_player_id constant integer := 53;   وفي SELECT التأكيد الأول (WHERE id = 53).
--   تجد الرقم بـ: SELECT id, username, name FROM public.players WHERE lower(username) = 'alaa';
--
-- يتوقف دون تغيير شيء إذا:
--   - 11-admin-player-link.sql لم يُشغَّل بعد (عمود player_id غير موجود)
--   - players.id = 53 غير موجود، أو اسم مستخدمه ليس alaa
--   - admins.id = 5 غير موجود أو دوره ليس FOUNDER
--   - مشرف آخر مرتبط أصلاً بهذا الحساب
--   - المؤسس مرتبط أصلاً بحساب لعب آخر (لا يُغيَّر ربط موجود بصمت)
-- يمكن تشغيله مرتين بلا ضرر: إذا كان الربط موجوداً فلا يتغير شيء.
-- =============================================================================

-- تأكيد قبل التنفيذ: انظر بعينك. يجب أن يظهر صف واحد بـ username = alaa
SELECT id, username, name FROM public.players WHERE id = 53;

BEGIN;

DO $$
DECLARE
  v_player_id constant integer := 53;        -- رقم حساب لعب المؤسس (players.id)
  v_admin_id  constant integer := 5;         -- المؤسس (admins.id)
  v_username  text;
  v_role      text;
  v_current   integer;
BEGIN
  -- 1) الأعمدة الجديدة موجودة؟
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'admins' AND column_name = 'player_id'
  ) THEN
    RAISE EXCEPTION 'توقف: شغّل 11-admin-player-link.sql أولاً. لم يتغير شيء.';
  END IF;

  -- 2) حساب اللعب موجود واسمه alaa؟
  SELECT username INTO v_username FROM public.players WHERE id = v_player_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'توقف: لا يوجد players.id = %. لم يتغير شيء.', v_player_id;
  END IF;
  IF lower(trim(coalesce(v_username, ''))) <> 'alaa' THEN
    RAISE EXCEPTION 'توقف: players.id = % اسمه "%" وليس alaa. لم يتغير شيء.', v_player_id, v_username;
  END IF;

  -- 3) المؤسس موجود ودوره FOUNDER؟
  SELECT role, player_id INTO v_role, v_current FROM public.admins WHERE id = v_admin_id;
  IF NOT FOUND OR v_role IS DISTINCT FROM 'FOUNDER' THEN
    RAISE EXCEPTION 'توقف: admins.id = % غير موجود أو دوره ليس FOUNDER. لم يتغير شيء.', v_admin_id;
  END IF;

  -- 4) لا مشرف آخر مرتبط بهذا الحساب
  IF EXISTS (SELECT 1 FROM public.admins WHERE player_id = v_player_id AND id <> v_admin_id) THEN
    RAISE EXCEPTION 'توقف: مشرف آخر مرتبط أصلاً بـ players.id = %. لم يتغير شيء.', v_player_id;
  END IF;

  -- 5) لا يُغيَّر ربط موجود بحساب آخر
  IF v_current IS NOT NULL AND v_current <> v_player_id THEN
    RAISE EXCEPTION 'توقف: المؤسس مرتبط أصلاً بـ players.id = %. لم يتغير شيء.', v_current;
  END IF;

  -- 6) الربط (المؤسس فعّال: activated_at إن لم يكن موجوداً)
  UPDATE public.admins
  SET player_id    = v_player_id,
      activated_at = COALESCE(activated_at, now())
  WHERE id = v_admin_id
    AND role = 'FOUNDER';
END $$;

COMMIT;

-- تأكيد بعد التنفيذ: يجب أن يظهر صف واحد: admin_id 5، FOUNDER، player_id 53، player_username alaa
SELECT a.id AS admin_id, a.username AS admin_username, a.role,
       a.player_id, p.username AS player_username, a.activated_at, a.revoked_at, a.token_version
FROM public.admins a
LEFT JOIN public.players p ON p.id = a.player_id
WHERE a.id = 5;

-- وللاطمئنان: Omar (17) وMO (18) بلا ربط (player_id فارغ)
SELECT id, username, role, player_id FROM public.admins WHERE id IN (17, 18) ORDER BY id;
