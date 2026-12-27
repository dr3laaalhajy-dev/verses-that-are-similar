-- =============================================================================
-- 53-chat-images-safety.sql
--
-- لا يُشغَّل قبل المراجعة. يُشغَّل بعد 52، على matin-test أولاً، ثم على الإنتاج بموافقة.
--
-- البلاغ عن صور متين شات وإيقاف الصور عن لاعب (المرحلة 6 في docs/chat-images-design.md):
--   سببان جديدان في player_reports و group_reports: ‏indecent_image "صورة غير لائقة"، و child_danger "خطر على طفل".
--   الأسباب الأربعة السابقة تبقى كما هي، ولا يتغير أي بلاغ محفوظ.
--   chat_image_stops    جدول جديد: لاعب أوقفت الإدارة إرسال الصور من حسابه. صف لكل موقوف، ورفع الإيقاف يحذف صفه
--   idx_player_reports_child    فهرس صغير: بلاغات "خطر على طفل" المفتوحة
--
-- الإيقاف التلقائي لا يُحفظ هنا: يحسبه الخادم من البلاغات المفتوحة نفسها (لاعبان مختلفان، بسبب خطر على طفل)،
-- فينتهي وحده عند مراجعتها. أما إيقاف الإدارة فيبقى حتى ترفعه.
--
-- الإيقاف يمنع إرسال صور جديدة فقط: رسائل اللاعب النصية وصوره السابقة لا تتغير. والخادم هو الذي يفحصه، قبل الرفع وقبل حفظ الرسالة.
-- نسخ الدليل لا تحتاج شيئاً هنا: chat_image_keep و chat_image_kept و chat_images_take من 52 كما هي.
-- قبل هذا الملف: يعمل الإرسال، ويعمل البلاغ عن صورة بالأسباب السابقة، ويُرفض السببان الجديدان والإيقاف.
--
-- لا يغيّر أي دالة في public، ويتأكد من ذلك. ولا يحذف صفاً ولا يعدّله.
-- الجدول للخادم فقط (service_role): RLS بلا سياسات، ولا صلاحيات لـ anon أو authenticated، ولا إضافة إلى Realtime.
-- يمكن تشغيله مرتين بلا ضرر. التراجع: 53-rollback.sql
-- =============================================================================

BEGIN;
SET LOCAL lock_timeout = '3s';

DO $do$
BEGIN
  IF to_regclass('public.chat_images') IS NULL OR to_regprocedure('public.chat_image_keep(uuid, text, uuid)') IS NULL
     OR to_regprocedure('public.chat_images_take(integer)') IS NULL THEN
    RAISE EXCEPTION 'شغّل 52 أولاً: لم يتغير شيء';
  END IF;
  IF (SELECT count(*) FROM pg_constraint c
       WHERE (c.conrelid = to_regclass('public.player_reports') AND c.conname = 'player_reports_reason_check')
          OR (c.conrelid = to_regclass('public.group_reports') AND c.conname = 'group_reports_reason_check')) <> 2 THEN
    RAISE EXCEPTION 'قيد أسباب البلاغ ليس كما في 13 و47: لم يتغير شيء';
  END IF;
  IF to_regclass('public.chat_image_stops') IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM information_schema.columns
                      WHERE table_schema = 'public' AND table_name = 'chat_image_stops' AND column_name = 'stopped_by') THEN
    RAISE EXCEPTION 'يوجد جدول باسم chat_image_stops لشيء آخر: لم يتغير شيء';
  END IF;
  PERFORM set_config('matin.before_53', (
    SELECT coalesce(md5(string_agg(pg_get_functiondef(p.oid), '|' ORDER BY p.oid::regprocedure::text)), 'none') FROM pg_proc p
     WHERE p.pronamespace = 'public'::regnamespace AND p.prokind IN ('f', 'p')), true);
END
$do$;

-- 1) السببان ----------------------------------------------------------------------

ALTER TABLE public.player_reports DROP CONSTRAINT player_reports_reason_check;
ALTER TABLE public.player_reports ADD CONSTRAINT player_reports_reason_check
  CHECK (reason IN ('offensive_name', 'offensive_behavior', 'cheating', 'other', 'indecent_image', 'child_danger'));

ALTER TABLE public.group_reports DROP CONSTRAINT group_reports_reason_check;
ALTER TABLE public.group_reports ADD CONSTRAINT group_reports_reason_check
  CHECK (reason IN ('offensive_name', 'offensive_behavior', 'cheating', 'other', 'indecent_image', 'child_danger'));

-- يُسأل قبل كل إرسال صورة
CREATE INDEX IF NOT EXISTS idx_player_reports_child ON public.player_reports (reported_id) WHERE reason = 'child_danger' AND status = 'new';

-- 2) الموقوفون --------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.chat_image_stops (
  player_id  integer     NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
  stopped_at timestamptz NOT NULL DEFAULT now(),
  stopped_by integer     REFERENCES public.admins(id) ON DELETE SET NULL,
  CONSTRAINT chat_image_stops_pkey PRIMARY KEY (player_id)
);
ALTER TABLE public.chat_image_stops ENABLE ROW LEVEL SECURITY;  -- بلا سياسات عن قصد
REVOKE ALL ON public.chat_image_stops FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.chat_image_stops TO service_role;

DO $do$
BEGIN
  IF current_setting('matin.before_53') IS DISTINCT FROM (
    SELECT coalesce(md5(string_agg(pg_get_functiondef(p.oid), '|' ORDER BY p.oid::regprocedure::text)), 'none') FROM pg_proc p
     WHERE p.pronamespace = 'public'::regnamespace AND p.prokind IN ('f', 'p')) THEN
    RAISE EXCEPTION 'تغيّرت دالة سابقة: لم يتغير شيء';
  END IF;
END
$do$;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- التحقق (قراءة فقط): صف واحد، والمتوقع:
-- new_reasons = 2، child_index = 1، stops_table = 1، rls = true، policies = 0، in_realtime = 0، stopped = 0 (أول تشغيل)،
-- browser_can_use = false، server_can_use = true، images_visible = كما كان (false إن لم تُظهر الصور)
SELECT
  (SELECT count(*) FROM pg_constraint c WHERE c.conname IN ('player_reports_reason_check', 'group_reports_reason_check') AND c.convalidated
      AND c.connamespace = 'public'::regnamespace AND pg_get_constraintdef(c.oid) LIKE '%indecent_image%child_danger%') AS new_reasons,
  (SELECT count(*) FROM pg_indexes i WHERE i.schemaname = 'public' AND i.indexname = 'idx_player_reports_child') AS child_index,
  (SELECT count(*) FROM pg_class c WHERE c.oid = 'public.chat_image_stops'::regclass AND c.relkind = 'r') AS stops_table,
  (SELECT c.relrowsecurity FROM pg_class c WHERE c.oid = 'public.chat_image_stops'::regclass) AS rls,
  (SELECT count(*) FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = 'chat_image_stops') AS policies,
  (SELECT count(*) FROM pg_publication_tables p WHERE p.pubname = 'supabase_realtime' AND p.schemaname = 'public' AND p.tablename = 'chat_image_stops') AS in_realtime,
  (SELECT count(*) FROM public.chat_image_stops) AS stopped,
  (SELECT bool_or(has_table_privilege(r, 'public.chat_image_stops', 'SELECT, INSERT, UPDATE, DELETE')) FROM unnest(ARRAY['anon', 'authenticated']) r) AS browser_can_use,
  has_table_privilege('service_role', 'public.chat_image_stops', 'INSERT') AND has_table_privilege('service_role', 'public.chat_image_stops', 'DELETE') AS server_can_use,
  (SELECT version_control ->> 'chatImagesVisible' FROM public.system_settings WHERE id = 16) AS images_visible;
