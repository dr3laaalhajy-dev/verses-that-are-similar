import type { VercelRequest, VercelResponse } from '@vercel/node';
import { supabaseAdmin } from './supabaseAdmin.js';
import { extractBearerToken, requirePlayer } from './playerSession.js';
import { attachAvatarIds } from './playerAvatar.js';
import { getPendingDeletionPlayerIds } from './scheduledDeletion.js';

/**
 * Players the token's player may know: friends of their friends, with how many friends the two share.
 * Only the number goes out, never which friends. Not in it: a player with no shared friend, a friend,
 * anyone with a request between the two (waiting or declined), a block either way, and an account that
 * is blocked or about to be deleted.
 */
export const SUGGESTION_ACTIONS: ReadonlySet<string> = new Set(['friend-suggestions', 'friend-mutual']);
export const SUGGESTIONS_LIMIT = 20;
/** Reads stay small whatever the number of friends. */
const FRIENDS_READ = 200;
const ROWS_READ = 1000;

const rowsOf = ({ data, error }: { data: any; error: any }): any[] => {
  if (error) throw new Error('read');
  return Array.isArray(data) ? data : [];
};

/** Friends of both players: only how many. 0 when there is a block either way. */
async function countShared(me: number, target: number, res: VercelResponse) {
  if (!Number.isSafeInteger(target) || target <= 0 || target === me) return res.status(400).json({ error: 'طلب غير صالح' });
  try {
    const friendsOf = async (player: number): Promise<Set<number>> => {
      const [sent, received] = await Promise.all([
        supabaseAdmin.from('friendships').select('friend_id').eq('user_id', String(player)).eq('status', 'ACCEPTED').limit(ROWS_READ),
        supabaseAdmin.from('friendships').select('user_id').eq('friend_id', String(player)).eq('status', 'ACCEPTED').limit(ROWS_READ),
      ]);
      return new Set([...rowsOf(sent).map((f) => Number(f.friend_id)), ...rowsOf(received).map((f) => Number(f.user_id))]);
    };
    const [mine, theirs, byMe, byThem, leaving] = await Promise.all([
      friendsOf(me), friendsOf(target),
      supabaseAdmin.from('player_blocks').select('blocked_id').eq('blocker_id', me).eq('blocked_id', target).limit(1),
      supabaseAdmin.from('player_blocks').select('blocked_id').eq('blocker_id', target).eq('blocked_id', me).limit(1),
      getPendingDeletionPlayerIds(supabaseAdmin),
    ]);
    const blocked = rowsOf(byMe).length + rowsOf(byThem).length > 0;
    return res.status(200).json({ mutual: blocked ? 0 : [...mine].filter((id) => theirs.has(id) && !leaving.has(id)).length });
  } catch {
    console.error('[friendSuggestions] a read failed');
    return res.status(503).json({ error: 'تعذر تحميل الأصدقاء المشتركين' });
  }
}

export async function handleFriendSuggestions(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
  if (!extractBearerToken(req)) return res.status(401).json({ code: 'FRIENDS_AUTH_REQUIRED', error: 'سجّل الدخول من جديد أو حدّث التطبيق لإدارة أصدقائك' });
  const session = await requirePlayer(req, res);
  if (!session) return;
  const me = session.playerId;
  if (req.query?.action === 'friend-mutual') return countShared(me, Number(req.query.targetId), res);

  try {
    const friends = new Set<number>();
    const left = new Set<number>([me]);
    const [sent, received] = await Promise.all([
      supabaseAdmin.from('friendships').select('user_id, friend_id, status').eq('user_id', String(me)).limit(ROWS_READ),
      supabaseAdmin.from('friendships').select('user_id, friend_id, status').eq('friend_id', String(me)).limit(ROWS_READ),
    ]);
    for (const f of [...rowsOf(sent), ...rowsOf(received)]) {
      const other = Number(f.user_id) === me ? Number(f.friend_id) : Number(f.user_id);
      left.add(other);
      if (f.status === 'ACCEPTED') friends.add(other);
    }
    if (friends.size === 0) return res.status(200).json({ suggestions: [] });

    const asked = [...friends].slice(0, FRIENDS_READ).map(String);
    const [from, to, mine, theirs, leaving] = await Promise.all([
      supabaseAdmin.from('friendships').select('user_id, friend_id').in('user_id', asked).eq('status', 'ACCEPTED').limit(ROWS_READ),
      supabaseAdmin.from('friendships').select('user_id, friend_id').in('friend_id', asked).eq('status', 'ACCEPTED').limit(ROWS_READ),
      supabaseAdmin.from('player_blocks').select('blocked_id').eq('blocker_id', me).limit(ROWS_READ),
      supabaseAdmin.from('player_blocks').select('blocker_id').eq('blocked_id', me).limit(ROWS_READ),
      getPendingDeletionPlayerIds(supabaseAdmin),
    ]);
    rowsOf(mine).forEach((b) => left.add(Number(b.blocked_id)));
    rowsOf(theirs).forEach((b) => left.add(Number(b.blocker_id)));
    leaving.forEach((id) => left.add(Number(id)));

    /** Each player, with the friends shared with them (a friendship kept in two rows counts once). */
    const shared = new Map<number, Set<number>>();
    const add = (player: number, friend: number) => {
      if (!(player > 0) || left.has(player) || leaving.has(friend)) return;
      shared.set(player, (shared.get(player) ?? new Set()).add(friend));
    };
    rowsOf(from).forEach((f) => add(Number(f.friend_id), Number(f.user_id)));
    rowsOf(to).forEach((f) => add(Number(f.user_id), Number(f.friend_id)));

    const best = [...shared].sort((a, b) => b[1].size - a[1].size || a[0] - b[0]).slice(0, SUGGESTIONS_LIMIT * 2).map(([id]) => id);
    if (best.length === 0) return res.status(200).json({ suggestions: [] });
    const players = await attachAvatarIds(supabaseAdmin, rowsOf(
      await supabaseAdmin.from('players').select('id, name, username, uniquePlayerId').in('id', best).eq('isBlocked', false)
    ));
    const byId = new Map(players.map((p: any) => [Number(p.id), p]));
    const suggestions = best.filter((id) => byId.has(id)).slice(0, SUGGESTIONS_LIMIT).map((id) => {
      const p: any = byId.get(id);
      return { id, name: p.name ?? '', username: p.username ?? '', uniquePlayerId: p.uniquePlayerId ?? null, avatarId: p.avatarId ?? null, mutual: shared.get(id)!.size };
    });
    return res.status(200).json({ suggestions });
  } catch {
    // Without the ids of the players. Never a list that may hold a blocked one.
    console.error('[friendSuggestions] a read failed');
    return res.status(503).json({ error: 'تعذر تحميل الاقتراحات' });
  }
}
