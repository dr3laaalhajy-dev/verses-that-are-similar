-- =============================================================================
-- 07-players-lockdown-rollback.sql — التراجع عن 07-players-lockdown.sql
--
-- يرجّع SELECT, INSERT, UPDATE على جدول players كله لـ anon (كما كان قبل).
-- تحذير: بعد التراجع يعود المتصفح قادرًا على قراءة وتعديل عمود password.
--
-- ملاحظة: الملف الأصلي سحب الصلاحيات من authenticated و PUBLIC أيضًا.
-- المتصفح لا يستعمل authenticated، لذلك لا يُرجَعان هنا. إذا احتجتهما، أزل
-- علامة التعليق عن السطر المعلَّق أدناه.
--
-- منح الأعمدة التي أعطاها ملف الإغلاق تبقى، لكنها بلا أثر بعد عودة صلاحية الجدول كله.
-- =============================================================================

BEGIN;

GRANT SELECT, INSERT, UPDATE ON public.players TO anon;
-- GRANT SELECT, INSERT, UPDATE ON public.players TO authenticated;

COMMIT;

-- تحقّق (قراءة فقط): المتوقع SELECT/INSERT/UPDATE = yes
SELECT p AS privilege,
       CASE WHEN has_table_privilege('anon', 'public.players', p) THEN 'yes' ELSE 'no' END AS anon
FROM unnest(ARRAY['SELECT', 'INSERT', 'UPDATE']) AS p;
