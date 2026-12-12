/**
 * Group challenge ranking and rewards (shared by the server, api/1v1.ts, and the results screen).
 *
 * Rules (product decisions):
 *   - Only players who answered every question and did not withdraw / were not excluded are ranked.
 *   - Order: room points descending (finalTotalScore || score), then the global leaderboard order
 *     (compareLeaderboardUsers, with the effective streak), then the player id ascending.
 *     finishTime does not change the order (it only decides the +10 completion bonus elsewhere).
 *   - Cup: +1 to every ranked player with the top room score (a tie at the top gives each one a
 *     cup). Nobody else gets a cup, even when they tie among themselves.
 *     The top score must be above 0: when the best room score is 0 (or less) nobody gets a cup.
 *     At least 2 players must have finished: a player alone gets no cup.
 *   - A room with fewer than ROOM_MIN_QUESTIONS_FOR_REWARDS (10) questions gives no cup and no
 *     bonus at all (places stay the same).
 *   - Mastery: a top-score player gets the cup only with correctCount / the room's real questions
 *     >= ROOM_MIN_ACCURACY_FOR_CUP (80%), checked for each player. A top player below it gets no
 *     cup and the cup does not move to anyone else. correctCount is the playersProgress field
 *     counted by the answer handlers (evaluateQuestionScores, ASYNC submit-answer).
 *   - With 6 or more ranked players: +30 / +20 / +10 points for the shown places 1 / 2 / 3,
 *     only to a player whose room score is above 0 (places stay the same).
 *   - "من أنا؟" rooms are not ranked here (no cup, no bonus).
 *
 * Pure functions, no database: safe for the API (Node) and the app (Vite / Capacitor).
 */
import { compareLeaderboardUsers } from './ranking.js';
import { shownStreak } from './playerStreak.js';
import { streakDayOf } from './streakDay.js';

/** Bonus points for places 1, 2, 3 when the room is eligible. */
export const ROOM_RANK_BONUS = [30, 20, 10] as const;
/** Ranked (finished) players needed for the rank bonus. */
export const ROOM_BONUS_MIN_PLAYERS = 6;
/** Ranked (finished) players needed for any cup. */
export const ROOM_CUP_MIN_PLAYERS = 2;
/** Questions a group room needs for the cup and the rank bonus (server and screens). */
export const ROOM_MIN_QUESTIONS_FOR_REWARDS = 10;
/** Arabic texts shown when a group room has fewer questions than that. */
/** Correct answers / room questions a top player needs for the cup. */
export const ROOM_MIN_ACCURACY_FOR_CUP = 0.8;
export const ROOM_MIN_QUESTIONS_WARNING = 'جائزة الكأس تحتاج 10 أسئلة أو أكثر، وأن تحصل على 80% على الأقل بشكل صحيح';
export const ROOM_CUP_ACCURACY_NOTE = 'الكأس يحتاج 80% إجابات صحيحة';
export const ROOM_MIN_QUESTIONS_RESULTS_NOTE = 'هذا التحدي أقل من 10 أسئلة، لذلك لا يمنح كؤوساً';

/** Leaderboard data of a player, as read from players (points, cups, streak, lastStreakDay). */
export interface RoomLeaderboardRow {
  id?: number | string;
  points?: number | null;
  cups?: number | null;
  streak?: number | null;
  lastStreakDay?: string | null;
}

export interface RoomRankedPlayer {
  id: number;
  score: number;
  rank: number;
  earnedTrophies: number;
  /** Top score and every room condition met, but below 80% correct: no cup for this reason. */
  cupNeedsAccuracy: boolean;
  rankBonus: number;
  /** Speed + first finish + mastery bonuses added to the balance (0 unless isEligibleForBonus). */
  balanceBonus: number;
  isEligibleForBonus: boolean;
}

const isPlayerKey = (key: string) => /^\d+$/.test(key) && Number(key) > 0;

/** A "من أنا؟" room (its rewards are not decided by the group ranking). */
export function isWhoAmIRoom(room: any): boolean {
  if (!room) return false;
  const modes = Array.isArray(room.gameModes) ? room.gameModes : [];
  return room.gameMode === 'WHO_AM_I' || modes.includes('WHO_AM_I') || room.challenge_type === 'who_am_i';
}

/** Withdrew, left or was excluded. */
export function isRoomPlayerOut(p: any): boolean {
  return Boolean(
    p && (p.status === 'abandoned' || p.isAbandoned === true || p.isResigned === true ||
      p.hasLeft === true || p.isDisqualified === true)
  );
}

/** Answered every question and is still in: the only players ranked and rewarded. */
export function isRoomFinisher(p: any, totalQuestions: number): boolean {
  if (!p || typeof p !== 'object' || isRoomPlayerOut(p)) return false;
  const total = Number(totalQuestions) > 0 ? Number(totalQuestions) : 1;
  const answersCount = typeof p.answersCount === 'number'
    ? p.answersCount
    : (Array.isArray(p.roundHistory) ? p.roundHistory.length : (p.progress === 100 ? total : 0));
  return answersCount >= total || p.progress === 100;
}

/** The room points used for the order. */
export function roomScoreOf(p: any): number {
  return Number(p?.finalTotalScore || p?.score || 0) || 0;
}

/**
 * The room bonuses that also go to the balance: speed (+1 each), first finish (+10) and mastery
 * (+15), read from what the server saved in playersProgress (calculateResults). Not a number the
 * app sends: submit-progress never writes these fields. Each part is a whole number >= 0.
 */
export function roomBalanceBonus(p: any): number {
  if (!p || typeof p !== 'object' || isRoomPlayerOut(p)) return 0;
  const part = (v: unknown) => Math.max(0, Math.floor(Number(v) || 0));
  return part(p.speedBonusCount) + part(p.completionBonus) + part(p.accuracyBonus);
}

/** The player's correct answers (playersProgress.correctCount). */
export function roomCorrectCountOf(p: any): number {
  return Math.max(0, Number(p?.correctCount) || 0);
}

/** correctCount / the room's real questions reaches 80%. */
export function meetsCupAccuracy(correctCount: number, roomQuestions: number): boolean {
  const total = Number(roomQuestions) || 0;
  if (total <= 0) return false;
  // whole percents: 12/15 is exactly 80% (0.8 * 15 is 12.000000000000002 in floating point)
  return (Number(correctCount) || 0) * 100 >= total * Math.round(ROOM_MIN_ACCURACY_FOR_CUP * 100);
}

/** The room's real questions: challengeIds when it has them, else questionCount. */
export function roomRewardQuestionCount(room: any): number {
  if (Array.isArray(room?.challengeIds) && room.challengeIds.length > 0) return room.challengeIds.length;
  return Math.max(0, Number(room?.questionCount) || 0);
}

/** The room has enough questions for the cup and the rank bonus. */
export function roomQuestionsAllowRewards(room: any): boolean {
  return roomRewardQuestionCount(room) >= ROOM_MIN_QUESTIONS_FOR_REWARDS;
}

/** Show the "10 questions" warning when creating / editing a group room (never for "من أنا؟"). */
export function showRoomMinQuestionsWarning(totalQuestions: number, isWhoAmI: boolean): boolean {
  const n = Number(totalQuestions) || 0;
  return !isWhoAmI && n > 0 && n < ROOM_MIN_QUESTIONS_FOR_REWARDS;
}

/** The questions of a room. */
export function roomQuestionCount(room: any): number {
  return Number(room?.questionCount || room?.totalQuestions) || 1;
}

function leaderboardEntry(row: RoomLeaderboardRow | undefined, today: string) {
  return {
    points: Number(row?.points) || 0,
    cups: Number(row?.cups) || 0,
    streak: row ? shownStreak(row, today) : 0,
  };
}

/**
 * Compares two room players: room points, then the global leaderboard, then the id.
 * `leaderboard` maps a player id to its players row (missing = all zero).
 */
export function compareRoomPlayers(
  a: { id: number; score: number },
  b: { id: number; score: number },
  leaderboard: Map<number, RoomLeaderboardRow>,
  today: string = streakDayOf()
): number {
  if (b.score !== a.score) return b.score - a.score;
  const byLeaderboard = compareLeaderboardUsers(
    leaderboardEntry(leaderboard.get(a.id), today),
    leaderboardEntry(leaderboard.get(b.id), today)
  );
  if (byLeaderboard !== 0) return byLeaderboard;
  return a.id - b.id;
}

/** Builds the id -> row map from a players list. */
export function toLeaderboardMap(rows: RoomLeaderboardRow[] | null | undefined): Map<number, RoomLeaderboardRow> {
  const map = new Map<number, RoomLeaderboardRow>();
  for (const row of rows || []) {
    const id = Number(row?.id);
    if (id > 0) map.set(id, row);
  }
  return map;
}

/**
 * Ranks the players who finished and gives each one its place, cup and bonus.
 * Same input -> same result on the server and on every device.
 */
export function rankRoomPlayers(
  progress: Record<string, any> | null | undefined,
  totalQuestions: number,
  leaderboard: Map<number, RoomLeaderboardRow> = new Map(),
  today: string = streakDayOf(),
  /** The room's real question count for the rewards (roomRewardQuestionCount); default totalQuestions. */
  rewardQuestions: number = totalQuestions
): RoomRankedPlayer[] {
  const finishers = Object.entries(progress || {})
    .filter(([key, p]) => isPlayerKey(key) && isRoomFinisher(p, totalQuestions))
    .map(([key, p]) => ({ id: Number(key), score: roomScoreOf(p), correct: roomCorrectCountOf(p), extra: roomBalanceBonus(p) }))
    .sort((a, b) => compareRoomPlayers(a, b, leaderboard, today));

  const enoughQuestions = (Number(rewardQuestions) || 0) >= ROOM_MIN_QUESTIONS_FOR_REWARDS;
  const isEligibleForBonus = enoughQuestions && finishers.length >= ROOM_BONUS_MIN_PLAYERS;
  const topScore = finishers.length > 0 ? finishers[0].score : 0;
  const cupsGiven = enoughQuestions && finishers.length >= ROOM_CUP_MIN_PLAYERS && topScore > 0;

  return finishers.map((p, index) => {
    const isTop = cupsGiven && p.score === topScore;
    const mastered = meetsCupAccuracy(p.correct, rewardQuestions);
    return {
      id: p.id,
      score: p.score,
      rank: index + 1,
      earnedTrophies: isTop && mastered ? 1 : 0,
      cupNeedsAccuracy: isTop && !mastered,
      rankBonus: isEligibleForBonus && p.score > 0 && index < ROOM_RANK_BONUS.length ? ROOM_RANK_BONUS[index] : 0,
      balanceBonus: isEligibleForBonus ? p.extra : 0,
      isEligibleForBonus,
    };
  });
}
