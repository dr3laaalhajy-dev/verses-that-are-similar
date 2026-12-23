-- =============================================================================
-- 26-notification-prefs-with-copy.sql
--
-- يُشغَّل بدل 21-notification-reads-and-prefs.sql (فيه محتواه كاملاً). أولاً على matin-test ثم على الإنتاج.
--
-- السبب: قبل الجدولين يحفظ الخادم هذه البيانات في system_settings (الصفان 8 و 9)، وبمجرد وجود
-- الجدولين لا يقرأ الصفين. فلو شُغّل 21 وحده لعادت الإشعارات لمن أوقفها، ولظهر متصلاً من أخفى ظهوره.
-- هذا الملف ينشئ الجدولين وينسخ إليهما المحفوظ في المعاملة نفسها.
--
-- لا يحذف ولا يعدّل أي صف في system_settings. يتجاهل اللاعبين والإشعارات المحذوفة.
-- كله داخل معاملة واحدة، ويمكن تشغيله مرتين: ما هو موجود في الجدولين لا يُستبدل.
-- التراجع: حذف الجدولين، فيرجع الخادم إلى الصفين 8 و 9 (وتضيع التغييرات التي حُفظت بعد التشغيل):
--   DROP TABLE public.notification_reads; DROP TABLE public.player_notification_prefs;
-- =============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.notification_reads (
  notification_id uuid        NOT NULL REFERENCES public.notifications(id) ON DELETE CASCADE,
  player_id       integer     NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
  read_at         timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT notification_reads_pkey PRIMARY KEY (notification_id, player_id)
);

CREATE INDEX IF NOT EXISTS idx_notification_reads_player
  ON public.notification_reads (player_id, read_at DESC);

ALTER TABLE public.notification_reads ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.notification_reads FROM PUBLIC;
REVOKE ALL ON public.notification_reads FROM anon, authenticated;

CREATE TABLE IF NOT EXISTS public.player_notification_prefs (
  player_id              integer     PRIMARY KEY REFERENCES public.players(id) ON DELETE CASCADE,
  notifications_enabled  boolean     NOT NULL DEFAULT true,
  adhkar_enabled         boolean     NOT NULL DEFAULT true,
  occasions_enabled      boolean     NOT NULL DEFAULT true,
  streak_enabled         boolean     NOT NULL DEFAULT true,
  friends_enabled        boolean     NOT NULL DEFAULT true,
  presence_enabled       boolean     NOT NULL DEFAULT true,
  updated_at             timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.player_notification_prefs
  ADD COLUMN IF NOT EXISTS streak_enabled   boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS friends_enabled  boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS presence_enabled boolean NOT NULL DEFAULT true;

ALTER TABLE public.player_notification_prefs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.player_notification_prefs FROM PUBLIC;
REVOKE ALL ON public.player_notification_prefs FROM anon, authenticated;

-- نقل المحفوظ. to_jsonb(s) كي لا يتوقف الملف إن غاب أحد العمودين version_control و "versionControl".
CREATE TEMP TABLE saved_settings ON COMMIT DROP AS
SELECT s.id,
       COALESCE(v.a -> k.key, v.b -> k.key) AS list,
       k.key
FROM public.system_settings s
CROSS JOIN LATERAL (SELECT to_jsonb(s) -> 'version_control' AS a, to_jsonb(s) -> 'versionControl' AS b) v
CROSS JOIN (VALUES (8, 'playerNotificationPrefs'), (9, 'hiddenPresencePlayerIds'), (9, 'notificationReads')) AS k(id, key)
WHERE s.id = k.id;

DELETE FROM saved_settings WHERE list IS NULL OR jsonb_typeof(list) <> 'array';

-- 1) تفضيلات الإشعارات، ومن أخفى ظهوره متصلاً (قد يكون اللاعب في واحدة منهما فقط)
WITH prefs AS (
  SELECT DISTINCT ON (e.item ->> 'playerId') e.item ->> 'playerId' AS player, e.item
  FROM saved_settings s CROSS JOIN LATERAL jsonb_array_elements(s.list) WITH ORDINALITY AS e(item, n)
  WHERE s.key = 'playerNotificationPrefs'
  ORDER BY e.item ->> 'playerId', e.n
),
hidden AS (
  SELECT DISTINCT e.item AS player
  FROM saved_settings s CROSS JOIN LATERAL jsonb_array_elements_text(s.list) AS e(item)
  WHERE s.key = 'hiddenPresencePlayerIds'
)
INSERT INTO public.player_notification_prefs
  (player_id, notifications_enabled, adhkar_enabled, occasions_enabled, streak_enabled, friends_enabled, presence_enabled)
SELECT p.id,
       (prefs.item -> 'notificationsEnabled') IS DISTINCT FROM 'false'::jsonb,
       (prefs.item -> 'adhkarEnabled')        IS DISTINCT FROM 'false'::jsonb,
       (prefs.item -> 'occasionsEnabled')     IS DISTINCT FROM 'false'::jsonb,
       (prefs.item -> 'streakEnabled')        IS DISTINCT FROM 'false'::jsonb,
       (prefs.item -> 'friendsEnabled')       IS DISTINCT FROM 'false'::jsonb,
       hidden.player IS NULL
FROM public.players p
LEFT JOIN prefs  ON prefs.player  = p.id::text
LEFT JOIN hidden ON hidden.player = p.id::text
WHERE prefs.player IS NOT NULL OR hidden.player IS NOT NULL
ON CONFLICT (player_id) DO NOTHING;

-- 2) ما قرأه كل لاعب من الإشعارات العامة
INSERT INTO public.notification_reads (notification_id, player_id)
SELECT DISTINCT n.id, p.id
FROM saved_settings s
CROSS JOIN LATERAL jsonb_array_elements(s.list) AS e(item)
CROSS JOIN LATERAL jsonb_array_elements_text(
  CASE WHEN jsonb_typeof(e.item -> 'ids') = 'array' THEN e.item -> 'ids' ELSE '[]'::jsonb END) AS r(notification)
JOIN public.players       p ON p.id::text = e.item ->> 'playerId'
JOIN public.notifications n ON n.id::text = lower(r.notification)
WHERE s.key = 'notificationReads'
ON CONFLICT (notification_id, player_id) DO NOTHING;

COMMIT;

-- كي يظهر الجدولان للخادم فوراً
NOTIFY pgrst, 'reload schema';

-- التحقق (قراءة فقط)
SELECT (SELECT count(*) FROM public.player_notification_prefs)                                   AS "تفضيلات منقولة",
       (SELECT count(*) FROM public.player_notification_prefs WHERE NOT notifications_enabled)   AS "أوقفوا الإشعارات",
       (SELECT count(*) FROM public.player_notification_prefs WHERE NOT presence_enabled)        AS "أخفوا ظهورهم",
       (SELECT count(*) FROM public.notification_reads)                                          AS "إشعارات مقروءة منقولة";
