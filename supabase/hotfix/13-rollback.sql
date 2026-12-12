-- =============================================================================
-- 13-rollback.sql
--
-- يتراجع عن 13-reports-blocks.sql: يحذف جدولي player_reports و player_blocks.
-- تحذير: يمسح كل البلاغات وكل قوائم الحظر نهائياً. لا رجوع عنه إلا من نسخة احتياطية.
-- قبل تشغيله: انشر نسخة من الخادم لا تستعمل الجدولين، أو اقبل أن أوامر الإبلاغ والحظر
-- ستفشل بعده (طلبات الصداقة والدعوات تبقى تعمل: فحص الحظر يتجاهل جدولاً غير موجود).
-- كله داخل معاملة واحدة، و IF EXISTS: يمكن تشغيله مرتين بلا ضرر.
-- =============================================================================

-- قبل: هل الجدولان موجودان (الاسم يظهر إن كان موجوداً، و NULL إن لم يكن).
SELECT to_regclass('public.player_reports') AS player_reports,
       to_regclass('public.player_blocks')  AS player_blocks;

BEGIN;

DROP TABLE IF EXISTS public.player_reports;
DROP TABLE IF EXISTS public.player_blocks;

COMMIT;

-- بعد: يجب أن تكون القيمتان NULL.
SELECT to_regclass('public.player_reports') AS player_reports,
       to_regclass('public.player_blocks')  AS player_blocks;
