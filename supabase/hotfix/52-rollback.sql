-- =============================================================================
-- 52-rollback.sql
--
-- يتراجع عن 52-chat-images.sql: يحذف نهائياً الجدولين (سجل ملفات الصور وعدّاد الاستعمال)، والدوال الـ7، والصف 16،
-- وعمود images_off، فيُنسى من أوقف صور صديق. لا يلمس الرسائل ولا المجموعات ولا البلاغات ولا أي دالة سابقة.
--
-- لا يحذف أي ملف من B2: يضيع هنا سجل الأسماء، فلا يستطيع الخادم حذف ما بقي منها. تحذفه قاعدة Lifecycle: ‏live/ بعد نحو 62 يوماً،
-- و evidence/ بعد نحو 401. وإن كانت الميزة قد استُعملت تظهر كل صورة سابقة كلمة "صورة" ولا تُفتح، حتى لو شُغّل 52 ثانية.
-- لإخفاء الصور فقط يكفي المفتاح في الصف 16 بلا أي تراجع، ويستمر معه الحذف اليومي.
--
-- يُشغَّل بعد إعادة الكود السابق، وقبل أي تراجع عن 34 إلى 47. يمكن تشغيله مرتين بلا ضرر.
-- =============================================================================

BEGIN;
SET LOCAL lock_timeout = '3s';

DROP FUNCTION IF EXISTS public.chat_images_take(integer);
DROP FUNCTION IF EXISTS public.chat_image_kept(uuid, text);
DROP FUNCTION IF EXISTS public.chat_image_keep(uuid, text, uuid);
DROP FUNCTION IF EXISTS public.chat_set_images(integer, integer, boolean);
DROP FUNCTION IF EXISTS public.chat_image_count_read(integer, integer, jsonb);
DROP FUNCTION IF EXISTS public.chat_image_begin(integer, integer, bigint, uuid, jsonb);
DROP FUNCTION IF EXISTS public.chat_image_limit(jsonb, text);
DROP TABLE IF EXISTS public.chat_images, public.chat_image_usage;
ALTER TABLE IF EXISTS public.chat_members DROP COLUMN IF EXISTS images_off;
DELETE FROM public.system_settings WHERE id = 16 AND version_control ? 'chatImagesVisible';

COMMIT;

NOTIFY pgrst, 'reload schema';

-- التحقق (قراءة فقط): المتوقع 0 و 0 و 0 و 0
SELECT
  (SELECT count(*) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relname IN ('chat_images', 'chat_image_usage')) AS left_tables,
  (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = ANY (ARRAY['chat_image_limit', 'chat_image_begin', 'chat_image_count_read', 'chat_set_images',
    'chat_image_keep', 'chat_image_kept', 'chat_images_take'])) AS left_functions,
  (SELECT count(*) FROM information_schema.columns c WHERE c.table_schema = 'public' AND c.table_name = 'chat_members' AND c.column_name = 'images_off') AS left_columns,
  (SELECT count(*) FROM public.system_settings WHERE id = 16) AS left_settings;
