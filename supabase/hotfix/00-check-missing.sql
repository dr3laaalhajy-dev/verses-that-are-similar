-- =============================================================================
-- 00-check-missing.sql
--
-- قراءة فقط: لا يغيّر أي شيء. يُشغَّل على الإنتاج ليعرف أي ملفات hotfix لم تُشغَّل بعد.
-- النتيجة: سطر لكل ملف، والناقص أولاً. "ناقص" تعني: شغّل هذا الملف، بترتيب الأرقام.
-- انتباه لـ 07: إن ظهر ناقصاً فأعد بعده تشغيل 08 ثم 09، لأن سحب الصلاحيات فيه يلغي ما منحاه.
-- لا يذكر 24 (تصميم لم يُعتمد) ولا ملفات التراجع والطوارئ والاختبار.
-- =============================================================================

WITH col(t, c) AS (
  SELECT table_name::text, column_name::text FROM information_schema.columns WHERE table_schema = 'public'
),
checks(file, done) AS (
  VALUES
  ('03-player-sessions.sql',               EXISTS (SELECT 1 FROM col WHERE t = 'player_sessions' AND c = 'revoked_reason')),
  ('04-player-khatma.sql',                 EXISTS (SELECT 1 FROM col WHERE t = 'player_khatma')
                                             AND EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'khatma_add_pages' AND pronamespace = 'public'::regnamespace)),
  ('07-players-lockdown.sql',              NOT has_table_privilege('anon', 'public.players', 'SELECT')
                                             AND NOT has_table_privilege('anon', 'public.players', 'UPDATE')),
  ('08-streak-last-day.sql',               (SELECT count(*) = 2 FROM col WHERE t = 'players' AND c IN ('lastStreakDay', 'bestStreak'))),
  ('09-avatar-id.sql',                     EXISTS (SELECT 1 FROM col WHERE t = 'players' AND c = 'avatarId')),
  ('10-login-attempts.sql',                EXISTS (SELECT 1 FROM col WHERE t = 'login_attempts')),
  ('11-admin-player-link.sql',             (SELECT count(*) = 3 FROM col WHERE t = 'admins' AND c IN ('player_id', 'revoked_at', 'token_version'))),
  ('13-reports-blocks.sql',                EXISTS (SELECT 1 FROM col WHERE t = 'player_reports') AND EXISTS (SELECT 1 FROM col WHERE t = 'player_blocks')),
  ('14-app-ratings.sql',                   EXISTS (SELECT 1 FROM col WHERE t = 'app_ratings')),
  ('15-co-founder-add-admins.sql',         EXISTS (SELECT 1 FROM col WHERE t = 'admins' AND c = 'canManageAdmins')),
  ('16-scheduled-account-deletion.sql',    (SELECT count(*) = 2 FROM col WHERE t = 'players' AND c IN ('deletedAt', 'scheduledDeleteAt'))),
  ('17-admin-activity-logs.sql',           EXISTS (SELECT 1 FROM col WHERE t = 'admin_activity_logs')),
  ('18-whats-new-albums.sql',              EXISTS (SELECT 1 FROM col WHERE t = 'app_update_albums')),
  ('19-report-replies.sql',                EXISTS (SELECT 1 FROM col WHERE t = 'player_reports' AND c = 'admin_replied_at')),
  ('20-player-device-tokens.sql',          EXISTS (SELECT 1 FROM col WHERE t = 'player_device_tokens')),
  ('26-notification-prefs-with-copy.sql',  EXISTS (SELECT 1 FROM col WHERE t = 'notification_reads')
                                             AND (SELECT count(*) = 3 FROM col WHERE t = 'player_notification_prefs' AND c IN ('streak_enabled', 'friends_enabled', 'presence_enabled'))),
  ('21-player-score-reached-at.sql',       EXISTS (SELECT 1 FROM col WHERE t = 'players' AND c = 'scoreUpdatedAt')),
  ('22-question-reports.sql',              EXISTS (SELECT 1 FROM col WHERE t = 'question_reports')),
  ('29-question-reports-upgrade.sql',      EXISTS (SELECT 1 FROM col WHERE t = 'question_reports' AND c = 'question_answer')),
  ('23-report-replies.sql',                (SELECT count(*) = 2 FROM col WHERE t IN ('player_reports', 'question_reports') AND c = 'reply_seen_at')),
  ('25-report-room.sql',                   (SELECT count(*) = 2 FROM col WHERE t IN ('player_reports', 'question_reports') AND c = 'room_id'))
)
SELECT file AS "الملف", CASE WHEN done THEN 'موجود' ELSE 'ناقص' END AS "الحالة"
FROM checks
ORDER BY done, file;
