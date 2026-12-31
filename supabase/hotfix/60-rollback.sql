-- =============================================================================
-- 60-rollback.sql
--
-- يتراجع عن 60-chat-privacy.sql: يحذف الجدول والدالتين والعمودين والصف 18.
--
-- لإيقاف الميزة فقط يكفي إطفاء الصف 18، بلا هذا الملف. أما هو فيُشغَّل بعد إعادة الكود السابق.
-- يضيع: أوقات آخر ظهور، واختيارات "يكتب الآن"، وما كان معروضاً من القراءة.
-- يبقى كما اختاره كل لاعب: إعداد "متصل الآن" وإعداد القراءة، لأنهما في عمودين أقدم من هذا العمل.
-- انتبه: مع الكود السابق تظهر الرسائل التي قُرئت أثناء إخفاء القراءة مقروءة، إن كان صاحبها أعاد إظهارها.
--
-- لا يلمس الرسائل ولا أي جدول آخر. يمكن تشغيله مرتين بلا ضرر.
-- =============================================================================

BEGIN;
SET LOCAL lock_timeout = '3s';

DO $do$
BEGIN
  IF EXISTS (SELECT 1 FROM public.system_settings WHERE id = 18 AND version_control ->> 'chatPrivacy' = 'true') THEN
    RAISE EXCEPTION 'الميزة ظاهرة الآن. أطفئ الصف 18 أولاً: لم يتغير شيء';
  END IF;
END
$do$;

DROP FUNCTION IF EXISTS public.chat_privacy_set(integer, text, boolean);
DROP FUNCTION IF EXISTS public.chat_presence(integer);
DROP TABLE IF EXISTS public.player_presence;
ALTER TABLE public.chat_members  DROP COLUMN IF EXISTS read_shown_seq;
ALTER TABLE public.chat_settings DROP COLUMN IF EXISTS hide_typing;
DELETE FROM public.system_settings WHERE id = 18 AND version_control ? 'chatPrivacy';

COMMIT;

NOTIFY pgrst, 'reload schema';

-- التحقق (قراءة فقط): المتوقع 0 و 0 و 0 و 0
SELECT
  (SELECT count(*) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relname = 'player_presence') AS left_tables,
  (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('chat_presence', 'chat_privacy_set')) AS left_functions,
  (SELECT count(*) FROM information_schema.columns c WHERE c.table_schema = 'public'
     AND (c.table_name, c.column_name) IN (('chat_settings', 'hide_typing'), ('chat_members', 'read_shown_seq'))) AS left_columns,
  (SELECT count(*) FROM public.system_settings s WHERE s.id = 18 AND s.version_control ? 'chatPrivacy') AS left_settings;
