-- =============================================================================
-- 65-rollback.sql
--
-- يتراجع عن 65-player-learning.sql: يحذف الجدول والدالة.
-- يضيع: نتائج السور وأعداد الأيام المحفوظة في الحسابات. لا يلمس النقاط ولا الختمة ولا السلسلة.
-- الكود الجديد يعمل بعده من الجهاز وحده. يمكن تشغيله مرتين بلا ضرر.
-- =============================================================================

BEGIN;
SET LOCAL lock_timeout = '3s';
DROP FUNCTION IF EXISTS public.learning_add(integer, text, jsonb, jsonb, date);
DROP TABLE IF EXISTS public.player_learning;
COMMIT;

NOTIFY pgrst, 'reload schema';

-- التحقق (قراءة فقط): المتوقع left_table = false
SELECT to_regclass('public.player_learning') IS NOT NULL AS left_table;
