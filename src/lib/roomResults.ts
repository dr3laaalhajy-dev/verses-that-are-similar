/**
 * Group challenge results on this device: the order and the rewards are the server's.
 *   - Players the server ranked (rank saved in playersProgress) are shown in that order.
 *   - The others (unfinished, or a room ranked before this rule) follow the same shared rule
 *     (api/_lib/roomRanking.ts): room points, then the global leaderboard, then the id.
 *   - Withdrawn players are always last.
 *   - The cup and the bonus added locally are the saved earnedTrophies / rankBonus, nothing else.
 */
import { compareRoomPlayers, toLeaderboardMap } from '../../api/_lib/roomRanking';

export interface RoomResultPlayer {
  id: number | string;
  score: number;
  isAbandoned?: boolean;
  rank?: number | null;
  points?: number | null;
  cups?: number | null;
  streak?: number | null;
  lastStreakDay?: string | null;
}

const savedRank = (p: RoomResultPlayer): number | null =>
  typeof p.rank === 'number' && p.rank > 0 ? p.rank : null;

/** Sorts the results list: saved rank first, then the shared rule, withdrawn players last. */
export function sortRoomResultPlayers<T extends RoomResultPlayer>(players: T[]): T[] {
  const leaderboard = toLeaderboardMap(players.map((p) => ({ ...p, id: Number(p.id) })));
  return [...players].sort((a, b) => {
    if (Boolean(a.isAbandoned) !== Boolean(b.isAbandoned)) return a.isAbandoned ? 1 : -1;
    const ra = savedRank(a);
    const rb = savedRank(b);
    if (ra !== null && rb !== null) return ra - rb;
    if (ra !== null) return -1;
    if (rb !== null) return 1;
    return compareRoomPlayers(
      { id: Number(a.id) || 0, score: Number(a.score) || 0 },
      { id: Number(b.id) || 0, score: Number(b.score) || 0 },
      leaderboard
    );
  });
}

/** The rewards the server gave this player (0 when it gave none). */
export function savedRoomRewards(p: { isAbandoned?: boolean; earnedTrophies?: unknown; rankBonus?: unknown } | null | undefined) {
  if (!p || p.isAbandoned) return { earnedTrophies: 0, rankBonus: 0 };
  return {
    earnedTrophies: Math.max(0, Math.floor(Number(p.earnedTrophies) || 0)),
    rankBonus: Math.max(0, Math.floor(Number(p.rankBonus) || 0)),
  };
}
