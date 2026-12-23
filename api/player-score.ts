import type { VercelRequest, VercelResponse } from '@vercel/node';
import { supabaseAdmin } from './_lib/supabaseAdmin.js';
import { handleCors } from './_lib/cors.js';
import { getOrGenerateUniquePlayerId } from './_lib/uniquePlayerId.js';
import { compareLeaderboardUsers, LeaderboardUser } from './_lib/ranking.js';
import { findPlayerRow, toSafePlayer } from './_lib/playerSecurity.js';
import { enforcePlayerActor, type ActorSpec } from './_lib/playerAuth.js';
import { dailyActivityUpdate, hasStreakColumns, isDailyActivityBody, selectWithStreakColumns, shownStreak } from './_lib/playerStreak.js';
import { streakDayOf } from './_lib/streakDay.js';
import { RESTORE_STREAK_ACTION, handleStreakRestore } from './_lib/streakRestore.js';
import { attachAvatarIds } from './_lib/playerAvatar.js';
import { AUDIO_HIDDEN, isAudioType, readHideAudioChallenge } from './_lib/audioChallengeVisibility.js';
import { getPendingDeletionPlayerIds } from './_lib/scheduledDeletion.js';

/**
 * Security sprint C1a — server rules for POST /api/player-score.
 * A field that is not allowed is ignored silently (still 200), so old app versions keep working.
 *   points            1..MAX_POINTS_PER_REQUEST per request (whole numbers only).
 *   gift              only source 'mystery_gift' / 'daily_gift'; at most MAX_GIFT_POINTS.
 *   challengeId       added to completedChallengeIds, only if the id exists in `challenges` and
 *                     is not completed yet. Never a cup: cups come only from group rooms
 *                     (/api/1v1, first place).
 *   streak            owned by the server (calendar days in Makkah, see _lib/streakDay.ts).
 *                     Any streak number sent by the app is ignored. The daily challenge
 *                     (dailyDone: true, or the old incrementStreak body without `score`) adds +1
 *                     once per day; a missed day breaks it; reads show the effective streak.
 *   mode              'audio' (the app says which challenge this is): refused with 403 while the
 *                     founder hides the audio challenge. Old apps send no mode: the type of
 *                     challengeId decides.
 *   seerah/general    false -> true only (a certificate is never taken away).
 *   quranCompleted    true only when the player has >= QURAN_COMPLETED_MIN completed challenges.
 *   activeFrame       null, or the frame of a certificate the player has.
 *   ignored           totalPoints, score, cups, totalCups, trophiesCount, ownedCosmetics,
 *                     powerUps, equippedNameColor; room scores (roomId) are saved by /api/1v1.
 */
export const MAX_POINTS_PER_REQUEST = 5;
export const MAX_GIFT_POINTS = 50;
export const QURAN_COMPLETED_MIN = 100;
const GIFT_SOURCES = new Set(['mystery_gift', 'daily_gift']);

/** With playerTokenMode `enforce`, these identity fields must name the token's player. */
export const SCORE_ACTOR_SPEC: ActorSpec = {
  fields: { playerId: 'id', username: 'username', name: 'name' },
};

/** A whole number > 0 (numbers or numeric strings), else null. */
function positiveInt(v: unknown): number | null {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  return Number.isInteger(n) && n > 0 ? n : null;
}

const isTrue = (v: unknown) => v === true || v === 'true';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (handleCors(req, res)) return;

  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');

  // Handle GET request to retrieve player stats or full leaderboard
  if (req.method === 'GET') {
    const { action, leaderboard, playerId, username, name, uniquePlayerId } = req.query;

    // 0. The server's clock: the app takes "today" from it (src/lib/serverClock.ts). No database read.
    if (action === 'clock') return res.status(200).json({ serverTime: Date.now() });

    // 1. Leaderboard handler
    if (action === 'leaderboard' || leaderboard !== undefined) {
      try {
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
        res.setHeader('Pragma', 'no-cache');
        res.setHeader('Expires', '0');

        // lastStreakDay / bestStreak are added when the database has them (08 SQL), so a broken
        // streak shows (and ranks) as 0; without them the stored streak is used as before.
        const isMissingScoreUpdatedCol = (err: any) => {
          if (!err) return false;
          const code = String(err.code || '');
          const text = `${err.message || ''} ${err.details || ''} ${err.hint || ''}`;
          return (code === '42703' || code === 'PGRST204' || /column/i.test(text)) && text.includes('scoreUpdatedAt');
        };
        const baseSelectCols =
          'id, name, username, uniquePlayerId, points, cups, streak, seerahCompleted, generalCompleted, quranCompleted, activeFrame, equippedNameColor, isBlocked, createdAt, updatedAt';

        let { data: players, error } = await selectWithStreakColumns(
          `${baseSelectCols}, scoreUpdatedAt`,
          (columns) => supabaseAdmin
            .from('players')
            .select(columns)
            .order('updatedAt', { ascending: true })
        );
        if (error && isMissingScoreUpdatedCol(error)) {
          ({ data: players, error } = await selectWithStreakColumns(
            baseSelectCols,
            (columns) => supabaseAdmin
              .from('players')
              .select(columns)
              .order('updatedAt', { ascending: true })
          ));
        }

        if (error) throw error;
        const today = streakDayOf();
        // Preset pictures (09 SQL); unchanged rows when the column is missing.
        const withAvatars = await attachAvatarIds(supabaseAdmin, players);
        const pendingDeletionIds = await getPendingDeletionPlayerIds(supabaseAdmin);

        const playerMap = new Map<string, LeaderboardUser>();

        for (const player of withAvatars) {
          if (player.isBlocked || pendingDeletionIds.has(Number(player.id))) continue;
          const normalized = (player.name || '').trim().toLowerCase();
          if (!normalized) continue;

          const pPoints = player.points || 0;
          const pCups = player.cups || 0;
          const pStreak = shownStreak(player, today);

          if (!playerMap.has(normalized)) {
            playerMap.set(normalized, {
              id: player.id,
              name: player.name,
              username: player.username,
              uniquePlayerId: player.uniquePlayerId,
              totalPoints: pPoints,
              trophiesCount: pCups,
              streakCount: pStreak,
              points: pPoints,
              cups: pCups,
              streak: pStreak,
              scoreUpdatedAt: player.scoreUpdatedAt ?? null,
              updatedAt: player.updatedAt ?? null,
              createdAt: player.createdAt ?? null,
              ...(hasStreakColumns(player) ? { lastStreakDay: player.lastStreakDay ?? null } : {}),
              seerahCompleted: player.seerahCompleted,
              generalCompleted: player.generalCompleted,
              quranCompleted: player.quranCompleted,
              activeFrame: (player.activeFrame === 'seerah' || player.activeFrame === 'general') ? player.activeFrame : null,
              equippedNameColor: player.equippedNameColor,
              avatarId: player.avatarId ?? null
            });
          } else {
            const existing = playerMap.get(normalized)!;
            if (!existing.uniquePlayerId && player.uniquePlayerId) {
              existing.uniquePlayerId = player.uniquePlayerId;
            }
            if (!existing.id && player.id) {
              existing.id = player.id;
            }
            existing.seerahCompleted = existing.seerahCompleted || player.seerahCompleted;
            existing.generalCompleted = existing.generalCompleted || player.generalCompleted;
            if (!existing.activeFrame && (player.activeFrame === 'seerah' || player.activeFrame === 'general')) {
              existing.activeFrame = player.activeFrame;
            }
            if (!existing.equippedNameColor && player.equippedNameColor) {
              existing.equippedNameColor = player.equippedNameColor;
            }
            if (!existing.username && player.username) {
              existing.username = player.username;
            }
          }
        }

        const allSorted = Array.from(playerMap.values()).sort(compareLeaderboardUsers);
        const totalUsers = allSorted.length;

        let userRank: number | null = null;
        if (name || username) {
          const qUser = typeof username === 'string' ? username.replace(/^@+/, '').trim().toLowerCase() : '';
          const qName = typeof name === 'string' ? name.trim().toLowerCase() : '';

          const idx = allSorted.findIndex((p: any) => {
            if (qUser && p.username && p.username.replace(/^@+/, '').trim().toLowerCase() === qUser) return true;
            if (qName && p.name && p.name.trim().toLowerCase() === qName) return true;
            return false;
          });

          if (idx !== -1) {
            userRank = idx + 1;
          }
        }

        const uniqueLeaderboard = allSorted.slice(0, 10);

        return res.status(200).json({
          leaderboard: uniqueLeaderboard,
          totalUsers,
          userRank
        });
      } catch (error: any) {
        console.error('Leaderboard Error in /api/player-score:', error);
        return res.status(500).json({ 
          message: 'Internal server error',
          error: error.message
        });
      }
    }

    // 2. Fetch single player
    const cleanU = String(username || '').trim().replace(/^@+/, '');
    const cleanN = String(name || '').trim();
    const cleanUnique = String(uniquePlayerId || '').trim().toUpperCase();
    const numId = Number(playerId);

    try {
      if (!cleanUnique && !cleanU && !cleanN && !(Number.isInteger(numId) && numId > 0)) {
        return res.status(400).json({ message: 'Missing search parameter' });
      }

      const player = await findPlayerRow(supabaseAdmin, {
        id: numId,
        uniquePlayerId: cleanUnique,
        username: cleanU,
        name: cleanN
      });

      if (!player) {
        return res.status(404).json({ message: 'Player not found' });
      }

      if (!player.uniquePlayerId) {
        try {
          const uid = await getOrGenerateUniquePlayerId(player.id);
          player.uniquePlayerId = uid;
        } catch (e) {
          console.error('Failed to set uniquePlayerId for player:', e);
        }
      }

      return res.status(200).json(toSafePlayer(player));
    } catch (err: any) {
      console.error('Player Fetch Error:', err);
      return res.status(500).json({ error: 'Failed to fetch player stats', message: err.message });
    }
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ message: 'Method not allowed' });
  }

  if (req.body?.action === RESTORE_STREAK_ACTION) return handleStreakRestore(req, res);

  // No effect while playerTokenMode is not `enforce`; when on, the identity fields must name the token's player.
  const gate = await enforcePlayerActor(req, res, SCORE_ACTOR_SPEC);
  if (!gate) return;

  const body: any = req.body && typeof req.body === 'object' ? req.body : {};
  const { roomId, playerId, score, points, challengeId, name, username } = body;

  // 1. Room scores are saved by /api/1v1 only: nothing is written or read here.
  //    Same 400 as before when fields are missing; otherwise 200 { success } and never the room
  //    (its row holds every question's right answer).
  if (roomId) {
    if (!playerId || score === undefined) {
      return res.status(400).json({ error: 'Missing required fields: roomId, playerId, or score' });
    }
    return res.status(200).json({ success: true, message: 'Room scores are saved by /api/1v1' });
  }

  if (body.mode === 'audio' && await readHideAudioChallenge()) {
    return res.status(403).json(AUDIO_HIDDEN);
  }

  // 2. Single-player Score Update
  const cleanU = (typeof username === 'string' ? username : '').trim().replace(/^@+/, '');
  const cleanN = (typeof name === 'string' ? name : '').trim();
  const numId = Number(playerId);

  if (!cleanU && !cleanN && (!numId || isNaN(numId))) {
    return res.status(400).json({ message: 'Missing username or name' });
  }

  try {
    const player = await findPlayerRow(supabaseAdmin, {
      id: numId,
      username: cleanU,
      name: cleanN
    });

    if (!player) {
      return res.status(404).json({ message: 'Player not found' });
    }

    if (player.isBlocked) {
      return res.status(403).json({ error: 'تم حظر هذا الحساب من قِبل إدارة التطبيق' });
    }

    const completedIds: any[] = Array.isArray(player.completedChallengeIds) ? player.completedChallengeIds : [];
    const updateData: any = {};

    // Points: a gift (known source) up to MAX_GIFT_POINTS, otherwise 1..MAX_POINTS_PER_REQUEST.
    // totalPoints and score are ignored: the server keeps the balance.
    const isGift = GIFT_SOURCES.has(String(body.source ?? ''));
    const requested = isGift
      ? positiveInt(body.rewardPoints) ?? positiveInt(points)
      : positiveInt(points) ?? positiveInt(body.rewardPoints);
    if (requested !== null) {
      const award = Math.min(requested, isGift ? MAX_GIFT_POINTS : MAX_POINTS_PER_REQUEST);
      updateData.points = Number(player.points || 0) + award;
    }

    // Completed challenges: a real, not yet completed challenge is added (quranCompleted counts them).
    // No cup here: cups come only from group rooms (/api/1v1). cups/totalCups/trophiesCount are ignored.
    const cId = positiveInt(challengeId);
    if (cId !== null && !completedIds.some(id => String(id) === String(cId))) {
      const { data: challenge } = await supabaseAdmin
        .from('challenges')
        .select('id, type')
        .eq('id', cId)
        .maybeSingle();
      if (challenge && body.mode === undefined && isAudioType(challenge.type) && await readHideAudioChallenge()) {
        return res.status(403).json(AUDIO_HIDDEN);
      }
      if (challenge) {
        updateData.completedChallengeIds = [...completedIds, cId];
      }
    }

    // Streak: the number sent by the app is never used. The daily challenge adds +1 once per
    // calendar day (Makkah); a missed day restarts at 1. Nothing changes before the 08 SQL is run.
    if (isDailyActivityBody(body)) {
      const streakUpdate = dailyActivityUpdate(player);
      if (streakUpdate) Object.assign(updateData, streakUpdate);
    }

    // Certificates: false -> true only.
    if (isTrue(body.seerahCompleted) && !player.seerahCompleted) updateData.seerahCompleted = true;
    if (isTrue(body.generalCompleted) && !player.generalCompleted) updateData.generalCompleted = true;
    const completedCount = (updateData.completedChallengeIds ?? completedIds).length;
    if (isTrue(body.quranCompleted) && !player.quranCompleted && completedCount >= QURAN_COMPLETED_MIN) {
      updateData.quranCompleted = true;
    }

    // Frame: none, or the frame of a certificate the player has (after this update).
    if (body.activeFrame !== undefined) {
      const frame = body.activeFrame;
      if (frame === null || frame === '' || frame === 'none') {
        if (player.activeFrame !== null && player.activeFrame !== undefined) updateData.activeFrame = null;
      } else if (frame === 'seerah' && (player.seerahCompleted || updateData.seerahCompleted)) {
        updateData.activeFrame = 'seerah';
      } else if (frame === 'general' && (player.generalCompleted || updateData.generalCompleted)) {
        updateData.activeFrame = 'general';
      }
    }

    if (Object.keys(updateData).length > 0) {
      const nowIso = new Date().toISOString();
      updateData.updatedAt = nowIso;
      const scoreOrStreakChanged =
        updateData.points !== undefined ||
        updateData.streak !== undefined ||
        updateData.completedChallengeIds !== undefined;
      if (scoreOrStreakChanged) {
        updateData.scoreUpdatedAt = nowIso;
      }

      let { data: updatedPlayer, error: updateErr } = await supabaseAdmin
        .from('players')
        .update(updateData)
        .eq('id', player.id)
        .select()
        .single();

      if (updateErr && 'scoreUpdatedAt' in updateData) {
        const msg = `${updateErr.message || ''} ${updateErr.details || ''}`;
        if (updateErr.code === '42703' || updateErr.code === 'PGRST204' || msg.includes('scoreUpdatedAt')) {
          const { scoreUpdatedAt: _omit, ...fallbackPatch } = updateData;
          ({ data: updatedPlayer, error: updateErr } = await supabaseAdmin
            .from('players')
            .update(fallbackPatch)
            .eq('id', player.id)
            .select()
            .single());
        }
      }

      if (updateErr) {
        console.error('Supabase update player score error:', updateErr.message);
        return res.status(500).json({ error: 'Failed to update score', message: updateErr.message });
      }
      return res.status(200).json(toSafePlayer(updatedPlayer));
    }

    // If no updates needed, return current player
    return res.status(200).json(toSafePlayer(player));
  } catch (error: any) {
    console.error('Score Update Error:', error);
    return res.status(500).json({ 
      message: 'Internal server error',
      error: error.message
    });
  }
}
