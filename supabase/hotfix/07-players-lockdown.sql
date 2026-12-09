-- =============================================================================
-- 07-players-lockdown.sql
--
-- ⚠️ يُشغَّل على matin-test أولاً فقط. لا تشغّله على الإنتاج قبل التجربة والموافقة.
--
-- الهدف: المتصفح (anon) لا يقرأ عمود password، ولا يكتب إلا 4 أعمدة.
--   1) سحب SELECT, INSERT, UPDATE عن الجدول كله من anon و authenticated و PUBLIC.
--      (سحب صلاحية الجدول يسحب معها أي منح سابقة على أعمدة بعينها.)
--   2) إعادة SELECT على الأعمدة الـ14 التي يقرؤها المتصفح فقط (بلا password).
--   3) إعادة UPDATE على 4 أعمدة فقط.
--   4) لا INSERT ولا DELETE لـ anon. لا تغيير في سياسات RLS.
--
-- القوائم مأخوذة من الكود ومثبّتة باختبار:
--   tests/players-browser-columns.test.ts
--   (BROWSER_PLAYER_COLUMNS و BROWSER_PLAYER_UPDATE_COLUMNS)
-- إذا أضاف الكود عمودًا جديدًا يقرؤه المتصفح، يجب إضافته هنا أيضًا.
--
-- ما لا يتأثر: كل /api (يستعمل service_role)، تسجيل الدخول، إنشاء الحساب،
-- تغيير كلمة السر، حذف الحساب، لوحة المشرف عبر /api.
-- المتصفح لا يستعمل authenticated (لا تسجيل دخول Supabase Auth)، لذلك سحبها منه آمن.
--
-- كله داخل معاملة واحدة: أي خطأ (مثل عمود غير موجود) يلغي كل شيء.
-- التراجع: 07-players-lockdown-rollback.sql
-- =============================================================================

BEGIN;

-- 1) سحب صلاحيات الجدول كله (لا خطأ إذا لم تكن الصلاحية موجودة)
REVOKE SELECT, INSERT, UPDATE ON public.players FROM anon;
REVOKE SELECT, INSERT, UPDATE ON public.players FROM authenticated;
REVOKE SELECT, INSERT, UPDATE ON public.players FROM PUBLIC;

-- 2) القراءة: الأعمدة الـ14 فقط (القراءة + أعمدة الشروط eq/or/in/order)
GRANT SELECT (
  "id",
  "uniquePlayerId",
  "name",
  "username",
  "points",
  "cups",
  "streak",
  "completedChallengeIds",
  "seerahCompleted",
  "generalCompleted",
  "quranCompleted",
  "activeFrame",
  "equippedNameColor",
  "createdAt"
) ON public.players TO anon;

-- 3) الكتابة: 4 أعمدة فقط (الشهادات والإطار ووقت التعديل)
GRANT UPDATE (
  "seerahCompleted",
  "generalCompleted",
  "activeFrame",
  "updatedAt"
) ON public.players TO anon;

COMMIT;

-- =============================================================================
-- تحقّق بعد التشغيل (قراءة فقط): المتوقع
--   table SELECT/INSERT/UPDATE = no
--   password: SELECT = no, UPDATE = no
--   الأعمدة الـ14: SELECT = yes، والأعمدة الأربعة: UPDATE = yes
-- =============================================================================
SELECT 'table' AS kind, p AS item,
       CASE WHEN has_table_privilege('anon', 'public.players', p) THEN 'yes' ELSE 'no' END AS anon
FROM unnest(ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE']) AS p
UNION ALL
SELECT 'column', c.column_name,
       'SELECT=' || CASE WHEN has_column_privilege('anon', 'public.players', c.column_name, 'SELECT') THEN 'yes' ELSE 'no' END
       || ' | UPDATE=' || CASE WHEN has_column_privilege('anon', 'public.players', c.column_name, 'UPDATE') THEN 'yes' ELSE 'no' END
FROM information_schema.columns c
WHERE c.table_schema = 'public' AND c.table_name = 'players'
ORDER BY 1 DESC, 2;
