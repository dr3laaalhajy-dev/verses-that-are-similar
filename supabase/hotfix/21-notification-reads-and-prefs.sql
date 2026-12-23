-- =============================================================================
-- 21-notification-reads-and-prefs.sql
--
-- لا تشغّله وحده على قاعدة فيها لاعبون: شغّل 26-notification-prefs-with-copy.sql بدله (ينقل المحفوظ أيضاً).
--
-- 1) notification_reads: تتبّع قراءة الإشعارات العامة لكل لاعب بشكل مستقل،
--    حتى لا يؤدي فتح الإشعار العام من لاعب إلى تعليمه «مقروء» لدى بقية اللاعبين.
-- 2) player_notification_prefs: حفظ تفضيلات تنبيهات الأذكار ومواسم الطاعات
--    والتنبيهات العامة على السيرفر ليحترمها البث المجدول (Cron Push).
--
-- ملاحظة: يملك السيرفر آلية بديلة تلقائية عبر system_settings إذا لم يُشغَّل هذا
-- السكربت بعد، وبعد تشغيله تُخزَّن البيانات في الجدولين مباشرةً.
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

COMMIT;
