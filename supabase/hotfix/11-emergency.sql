-- =============================================================================
-- 11-emergency.sql
--
-- ⛔ طوارئ فقط. لا يُشغَّل إلا يدوياً عندما يفقد المؤسس الدخول للوحة الإدارة.
-- يتطلب أن يكون 11-admin-player-link.sql قد شُغِّل.
--
-- ماذا يفعل (للمؤسس فقط: admins.id = 5، role = FOUNDER):
--   1) يعيد ربطه بحساب لعبه players.id = 53 (username = alaa)، حتى لو كان مرتبطاً بحساب آخر
--   2) يضع رمزاً مؤقتاً (PIN) مشفّراً بـ bcrypt: crypt(..., gen_salt('bf', 10))
--   3) يرفع token_version بواحد: كل جلسات الإدارة القديمة تُبطَل (حين يدعم الكود ذلك)
--   4) يلغي أي سحب (revoked_at = فارغ) ويمسح أي كود تفعيل معلّق
--   5) يمسح جدول login_attempts كله (عدّادات المحاولات الخاطئة).
--      المفاتيح فيه بصمات HMAC بسر الخادم، فلا يمكن من SQL تحديد صفوف المؤسس وحده.
--      الأثر: يُفتح قفل المحاولات لكل الحسابات (لاعبين ومشرفين) ويبدأ العد من جديد.
--
-- قبل التشغيل: ضع رمزاً مؤقتاً (6 خانات على الأقل) مكان ضع_الرمز_المؤقت_هنا في السطر
--   v_pin constant text := '...';
-- ⚠️ الرمز يبقى مكتوباً في سجل محرر SQL: غيّره من التطبيق فور الدخول، ولا تحفظ هذا الملف به.
--
-- يتوقف دون تغيير شيء إذا: لم يُوضَع رمز، أو players.id = 53 ليس alaa، أو admins.id = 5
--   ليس FOUNDER، أو مشرف آخر مرتبط بالحساب 53، أو الأعمدة الجديدة غير موجودة.
-- =============================================================================

-- تأكيد قبل التنفيذ: انظر بعينك. يجب أن يظهر صف واحد بـ username = alaa
SELECT id, username, name FROM public.players WHERE id = 53;

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

DO $$
DECLARE
  v_pin       constant text    := 'ضع_الرمز_المؤقت_هنا';  -- الرمز المؤقت (6 خانات على الأقل)
  v_player_id constant integer := 53;                     -- حساب لعب المؤسس (players.id)
  v_admin_id  constant integer := 5;                      -- المؤسس (admins.id)
  v_username  text;
  v_role      text;
  v_rows      integer;
BEGIN
  -- 1) الرمز وُضع فعلاً؟
  IF v_pin = 'ضع_الرمز_المؤقت_هنا' OR length(v_pin) < 6 THEN
    RAISE EXCEPTION 'توقف: ضع رمزاً مؤقتاً من 6 خانات على الأقل في v_pin. لم يتغير شيء.';
  END IF;

  -- 2) الأعمدة الجديدة موجودة؟
  IF (SELECT count(*) FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'admins'
        AND column_name IN ('player_id', 'token_version', 'revoked_at',
                            'activation_code_hash', 'activation_expires_at', 'activated_at')) <> 6 THEN
    RAISE EXCEPTION 'توقف: شغّل 11-admin-player-link.sql أولاً. لم يتغير شيء.';
  END IF;

  -- 3) حساب اللعب موجود واسمه alaa؟
  SELECT username INTO v_username FROM public.players WHERE id = v_player_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'توقف: لا يوجد players.id = %. لم يتغير شيء.', v_player_id;
  END IF;
  IF lower(trim(coalesce(v_username, ''))) <> 'alaa' THEN
    RAISE EXCEPTION 'توقف: players.id = % اسمه "%" وليس alaa. لم يتغير شيء.', v_player_id, v_username;
  END IF;

  -- 4) المؤسس موجود ودوره FOUNDER؟
  SELECT role INTO v_role FROM public.admins WHERE id = v_admin_id;
  IF NOT FOUND OR v_role IS DISTINCT FROM 'FOUNDER' THEN
    RAISE EXCEPTION 'توقف: admins.id = % غير موجود أو دوره ليس FOUNDER. لم يتغير شيء.', v_admin_id;
  END IF;

  -- 5) لا مشرف آخر مرتبط بهذا الحساب
  IF EXISTS (SELECT 1 FROM public.admins WHERE player_id = v_player_id AND id <> v_admin_id) THEN
    RAISE EXCEPTION 'توقف: مشرف آخر مرتبط بـ players.id = %. افحصه يدوياً. لم يتغير شيء.', v_player_id;
  END IF;

  -- 6) الربط والرمز والجلسات
  UPDATE public.admins
  SET player_id             = v_player_id,
      password              = extensions.crypt(v_pin, extensions.gen_salt('bf', 10)),
      token_version         = token_version + 1,
      revoked_at            = NULL,
      activated_at          = COALESCE(activated_at, now()),
      activation_code_hash  = NULL,
      activation_expires_at = NULL
  WHERE id = v_admin_id
    AND role = 'FOUNDER';
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows <> 1 THEN
    RAISE EXCEPTION 'توقف: لم يُحدَّث المؤسس (عدد الصفوف %). لم يتغير شيء.', v_rows;
  END IF;

  -- 7) عدّادات المحاولات الخاطئة (إن كان الجدول موجوداً)
  IF to_regclass('public.login_attempts') IS NOT NULL THEN
    DELETE FROM public.login_attempts;
  END IF;
END $$;

COMMIT;

-- تأكيد بعد التنفيذ: صف واحد: 5، FOUNDER، player_id 53، alaa، pin_is_bcrypt = true، revoked_at فارغ
SELECT a.id AS admin_id, a.username AS admin_username, a.role,
       a.player_id, p.username AS player_username,
       a.password LIKE '$2a$10$%' AS pin_is_bcrypt,
       a.token_version, a.revoked_at, a.activated_at
FROM public.admins a
LEFT JOIN public.players p ON p.id = a.player_id
WHERE a.id = 5;
