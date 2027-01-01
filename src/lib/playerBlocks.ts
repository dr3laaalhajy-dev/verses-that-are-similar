/**
 * Reporting and blocking players, on the app side.
 * Server: api/friends.ts (report-player, block-player, unblock-player, blocked-list,
 * my-reports, mark-reports-seen), always with the player's session (the /api wrapper adds it).
 * The server also refuses friend requests and room invites between blocked players; the app only hides them from lists.
 */

export interface BlockedPlayer {
  id: number;
  name: string;
  username: string;
  uniquePlayerId: string | null;
  blockedAt?: string | null;
}

export interface MyReportItem {
  id: string;
  /** About a player (default), a question, or something in a group. */
  type?: 'player' | 'question' | 'group';
  /** type group: what in it, and its name when it was reported. */
  about?: 'message' | 'member' | 'group';
  groupName?: string;
  reportNumber?: number;
  reason: ReportReason | string;
  note: string | null;
  status: 'new' | 'reviewed' | 'dismissed' | string;
  createdAt: string;
  reviewedAt: string | null;
  adminReply: string | null;
  adminRepliedAt: string | null;
  reported: {
    id: number;
    name: string;
    username: string;
  } | null;
  /** About one chat message of the player. */
  aboutMessage?: boolean;
  /** The reported question: a short text, as it was when reported. */
  question?: { source: string; id: string; text: string } | null;
  /** There is a reply this player has not opened yet. */
  unread?: boolean;
}

export type ReportReason = 'offensive_name' | 'offensive_behavior' | 'cheating' | 'other' | 'indecent_image' | 'indecent_voice' | 'child_danger';

export const REPORT_REASON_OPTIONS: ReadonlyArray<{ value: ReportReason; label: string }> = [
  { value: 'offensive_name', label: 'اسم مسيء' },
  { value: 'offensive_behavior', label: 'سلوك مسيء' },
  { value: 'cheating', label: 'غش' },
  { value: 'other', label: 'أخرى' },
];

/** Only about an image of the chat. */
export const IMAGE_REASON_OPTIONS: ReadonlyArray<{ value: ReportReason; label: string }> = [
  { value: 'indecent_image', label: 'صورة غير لائقة' },
  { value: 'child_danger', label: 'خطر على طفل' },
];

/** Only about a voice message of the chat. */
export const VOICE_REASON_OPTIONS: ReadonlyArray<{ value: ReportReason; label: string }> = [
  { value: 'indecent_voice', label: 'صوت غير لائق' },
  IMAGE_REASON_OPTIONS[1],
];

export const REPORT_NOTE_MAX = 200;
export const REPORT_SENT_MESSAGE = 'وصل بلاغك للإدارة، شكراً';
export const NETWORK_ERROR = 'تعذر الاتصال بالخادم. حاول مرة أخرى.';

export interface SafetyResult {
  ok: boolean;
  message: string;
}

/** "@ali" for a username, without a doubled @. */
export function atUsername(username: string | null | undefined): string {
  const u = String(username || '').trim().replace(/^@+/, '');
  return u ? `@${u}` : '';
}

/** The text of the block confirmation. */
export function blockConfirmText(username: string | null | undefined, name?: string | null): string {
  const who = atUsername(username) || String(name || '').trim() || 'هذا اللاعب';
  return `حظر ${who}؟ لن يتمكن من إرسال طلبات صداقة أو دعوات لك، وسيُزال من أصدقائك.`;
}

/** The other players of a finished room, once each: the ones this player can report. */
export function reportablePlayers(
  participants: ReadonlyArray<any> | null | undefined,
  me: { id?: string | number | null; username?: string | null; name?: string | null }
): Array<{ id: number; name: string; username: string }> {
  const lower = (v: unknown) => String(v ?? '').trim().toLowerCase();
  const isMe = (p: any) =>
    (Number(me.id) > 0 && Number(p.id) === Number(me.id)) ||
    (lower(me.username) !== '' && lower(p.username) === lower(me.username)) ||
    // The name alone (not unique) only when nothing else is known.
    (!Number(me.id) && !lower(me.username) && lower(p.name) === lower(me.name));
  const out = new Map<number, { id: number; name: string; username: string }>();
  for (const p of participants || []) {
    const id = Number(p?.id);
    if (!Number.isSafeInteger(id) || id <= 0 || isMe(p)) continue;
    out.set(id, { id, name: String(p.name || p.username || 'لاعب'), username: String(p.username || '') });
  }
  return [...out.values()];
}

async function post(action: string, body: object, fetchImpl: typeof fetch): Promise<SafetyResult> {
  try {
    const res = await fetchImpl(`/api/friends?action=${action}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, ...body }),
    });
    const data = await res.json().catch(() => ({}));
    const message = typeof data?.message === 'string' ? data.message : typeof data?.error === 'string' ? data.error : '';
    return { ok: res.ok, message: message || (res.ok ? '' : NETWORK_ERROR) };
  } catch {
    return { ok: false, message: NETWORK_ERROR };
  }
}

export function reportPlayer(playerId: number, reason: ReportReason, note: string, fetchImpl: typeof fetch = fetch, roomId?: string) {
  const clean = note.replace(/\s+/g, ' ').trim().slice(0, REPORT_NOTE_MAX);
  return post('report-player', { playerId, reason, note: clean, ...(roomId ? { roomId } : {}) }, fetchImpl);
}

export function blockPlayer(playerId: number, fetchImpl: typeof fetch = fetch) {
  return post('block-player', { playerId }, fetchImpl);
}

export function unblockPlayer(playerId: number, fetchImpl: typeof fetch = fetch) {
  return post('unblock-player', { playerId }, fetchImpl);
}

/** The players this player blocked, or null when the server could not answer (keep the old list). */
export async function fetchBlockedPlayers(fetchImpl: typeof fetch = fetch): Promise<BlockedPlayer[] | null> {
  try {
    const res = await fetchImpl('/api/friends?action=blocked-list');
    if (!res.ok) return null;
    const data = await res.json().catch(() => null);
    if (!data || !Array.isArray(data.blocked)) return null;
    return data.blocked
      .filter((p: any) => p && Number.isSafeInteger(Number(p.id)) && Number(p.id) > 0)
      .map((p: any) => ({
        id: Number(p.id),
        name: String(p.name || ''),
        username: String(p.username || ''),
        uniquePlayerId: typeof p.uniquePlayerId === 'string' ? p.uniquePlayerId : null,
        blockedAt: typeof p.blockedAt === 'string' ? p.blockedAt : null,
      }));
  } catch {
    return null;
  }
}

/** Reports submitted by the signed-in player and any admin replies, or null on network/server failure. */
export async function fetchMyReports(fetchImpl: typeof fetch = fetch): Promise<MyReportItem[] | null> {
  try {
    const res = await fetchImpl('/api/friends?action=my-reports');
    if (!res.ok) return null;
    const data = await res.json().catch(() => null);
    if (!data || !Array.isArray(data.reports)) return null;
    return data.reports
      .filter((r: any) => r && typeof r.id === 'string')
      .map((r: any) => ({
        id: r.id,
        type: r.type === 'question' ? ('question' as const) : r.type === 'group' ? ('group' as const) : ('player' as const),
        ...(r.type === 'group' ? { about: (['message', 'member'].includes(r.about) ? r.about : 'group') as MyReportItem['about'], groupName: String(r.groupName || '') } : {}),
        reportNumber: r.reportNumber != null ? Number(r.reportNumber) : undefined,
        reason: String(r.reason || ''),
        note: typeof r.note === 'string' && r.note ? r.note : null,
        status: String(r.status || 'new'),
        createdAt: String(r.createdAt || ''),
        reviewedAt: typeof r.reviewedAt === 'string' ? r.reviewedAt : null,
        adminReply: typeof r.adminReply === 'string' && r.adminReply ? r.adminReply : null,
        adminRepliedAt: typeof r.adminRepliedAt === 'string' ? r.adminRepliedAt : null,
        reported: r.reported && Number.isSafeInteger(Number(r.reported.id))
          ? {
              id: Number(r.reported.id),
              name: String(r.reported.name || ''),
              username: String(r.reported.username || ''),
            }
          : null,
        question: r.question && typeof r.question === 'object'
          ? { source: String(r.question.source || ''), id: String(r.question.id || ''), text: String(r.question.text || '') }
          : null,
        unread: r.unread === true,
        ...(r.aboutMessage === true ? { aboutMessage: true } : {}),
      }));
  } catch {
    return null;
  }
}

/** The reply to this report was read. */
export function markReportSeen(reportId: string, fetchImpl: typeof fetch = fetch) {
  return post('mark-reports-seen', { reportId }, fetchImpl);
}

const norm = (v: unknown) => String(v ?? '').trim().toLowerCase().replace(/^@+/, '');

/** True when this player (by id, unique id or username) is in the blocked list. */
export function isBlockedPlayer(
  p: { id?: unknown; username?: unknown; uniquePlayerId?: unknown } | null | undefined,
  blocked: ReadonlyArray<BlockedPlayer>
): boolean {
  if (!p || !blocked.length) return false;
  const id = Number(p.id);
  const uid = norm(p.uniquePlayerId);
  const user = norm(p.username);
  return blocked.some((b) =>
    (Number.isSafeInteger(id) && id > 0 && b.id === id) ||
    (uid && norm(b.uniquePlayerId) === uid) ||
    (user && norm(b.username) === user)
  );
}

/** The same list without the blocked players. */
export function withoutBlocked<T extends { id?: unknown; username?: unknown; uniquePlayerId?: unknown }>(
  items: ReadonlyArray<T>,
  blocked: ReadonlyArray<BlockedPlayer>
): T[] {
  return blocked.length ? items.filter((p) => !isBlockedPlayer(p, blocked)) : [...items];
}

/** A room invite sent by a blocked player (by sender id, or the host's username or unique id). */
export function isInviteFromBlocked(
  invite: { senderId?: unknown; hostUsername?: unknown; senderTarget?: unknown } | null | undefined,
  blocked: ReadonlyArray<BlockedPlayer>
): boolean {
  if (!invite || !blocked.length) return false;
  return isBlockedPlayer({ id: invite.senderId, username: invite.hostUsername, uniquePlayerId: invite.senderTarget }, blocked);
}
