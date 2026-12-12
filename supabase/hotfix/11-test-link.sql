-- =============================================================================
-- 11-test-link.sql
--
-- ⛔ لقاعدة matin-test فقط. لا يُشغَّل على الإنتاج أبداً.
--    (حماية: يتوقف إن لم يجد الأدمن test-founder، الموجود في matin-test فقط من
--     supabase/test-project/01-fake-data.sql)
--
-- يتطلب أن يكون 11-admin-player-link.sql قد شُغِّل على matin-test.
--
-- يربط الأدمن test-founder بحساب اللعب test-player-1، ليُجرَّب مسار المرحلة 1:
--   GET  /api/admin?action=status        بجلسة test-player-1
--   POST /api/admin?action=player-login  بجلسة test-player-1 و pin = كلمة مرور test-founder
-- يضع activated_at = now()، ويترك كلمة المرور الحالية كما هي (تعمل كـ PIN).
--
-- يتوقف دون تغيير شيء إذا:
--   - عمود admins.player_id غير موجود (SQL 11 الأساسي لم يُشغَّل)
--   - لا يوجد بالضبط صف واحد في admins بـ username = test-founder
--   - لا يوجد بالضبط صف واحد في players بـ username = test-player-1
--   - مشرف آخر مرتبط أصلاً بـ test-player-1
-- كله داخل معاملة واحدة. يمكن تشغيله مرتين بلا ضرر.
-- =============================================================================

BEGIN;

DO $$
DECLARE
  v_admin_id  integer;
  v_player_id integer;
  v_count     integer;
BEGIN
  -- 1) SQL 11 الأساسي شُغِّل؟
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'admins' AND column_name = 'player_id'
  ) THEN
    RAISE EXCEPTION 'توقف: شغّل 11-admin-player-link.sql أولاً. لم يتغير شيء.';
  END IF;

  -- 2) الأدمن test-founder موجود (مرة واحدة)؟
  SELECT count(*), min(id) INTO v_count, v_admin_id FROM public.admins WHERE username = 'test-founder';
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'توقف: هذا الملف لقاعدة matin-test فقط (عدد صفوف test-founder = %). لم يتغير شيء.', v_count;
  END IF;

  -- 3) حساب اللعب test-player-1 موجود (مرة واحدة)؟
  SELECT count(*), min(id) INTO v_count, v_player_id FROM public.players WHERE username = 'test-player-1';
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'توقف: عدد صفوف test-player-1 في players = %. لم يتغير شيء.', v_count;
  END IF;

  -- 4) لا مشرف آخر مرتبط بهذا الحساب
  IF EXISTS (SELECT 1 FROM public.admins WHERE player_id = v_player_id AND id <> v_admin_id) THEN
    RAISE EXCEPTION 'توقف: مشرف آخر مرتبط أصلاً بـ test-player-1. لم يتغير شيء.';
  END IF;

  -- 5) الربط والتفعيل (كلمة المرور لا تُلمس)
  UPDATE public.admins
  SET player_id    = v_player_id,
      activated_at = now()
  WHERE id = v_admin_id;
END $$;

COMMIT;

-- تأكيد: صف واحد: test-founder مرتبط بـ test-player-1، activated_at غير فارغ، revoked_at فارغ
SELECT a.id AS admin_id, a.username AS admin_username, a.role,
       a.player_id, p.username AS player_username,
       a.activated_at, a.revoked_at, a.token_version,
       (a.password IS NOT NULL AND a.password <> '') AS has_pin
FROM public.admins a
LEFT JOIN public.players p ON p.id = a.player_id
WHERE a.username = 'test-founder';
