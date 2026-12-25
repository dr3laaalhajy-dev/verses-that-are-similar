-- =============================================================================
-- 50-rollback.sql
--
-- يتراجع عن 50-groups-notifications.sql: يحذف عمود notify، فيُنسى من أطفأ إشعارات المجموعات وتصله من جديد.
-- يبقى "من يستطيع إضافتي" كما هو، ولا يلمس أي دالة. يعود الكود إلى إخفاء المفتاح وحده. يمكن تشغيله مرتين بلا ضرر.
-- =============================================================================

BEGIN;
SET LOCAL lock_timeout = '3s';

ALTER TABLE IF EXISTS public.group_player_settings DROP COLUMN IF EXISTS notify;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- التحقق (قراءة فقط): المتوقع 0
SELECT count(*) AS left_columns FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'group_player_settings' AND column_name = 'notify';
