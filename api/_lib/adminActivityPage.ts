/**
 * The activity log, page by page: GET /api/admin?action=activity-log (api/admin.ts has checked that it is the founder).
 *   without paged=1   the last 200 (apps from before the filters)
 *   view=people       everybody who has or had an admin account and is in the log, for the choice of one person
 *   paged=1           { logs, next }   &before=next for the page after it
 *     &person=p<player id> | a<admin id>   &role   &section (adminActivitySections.ts)   &from &to (times)   &search
 * Every filter is applied by the database over the whole log, not over what was already loaded.
 * Unlike a missing table, which has its own copy (adminActivity.ts), a failed read is an error: an empty log would be a wrong answer.
 */
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { supabaseAdmin } from './supabaseAdmin.js';
import {
  ACTIVITY_COLUMNS, actorDisplayName, fetchAdminActivityLogs, isMissingActivityTable, normalizeActivityRow, readFallbackLogs, type AdminActivityEntry,
} from './adminActivity.js';
import { ACTIVITY_SECTIONS, KNOWN_TARGETS, MOVED_ACTIONS, activitySectionOf, isActivitySection } from './adminActivitySections.js';
import { escapeLikePattern } from './playerSecurity.js';

export const ACTIVITY_PAGE = 50;
const SEARCH_MAX = 80;
/** For the list of people: the whole log is read, up to this many entries. */
const SCAN_PAGE = 1000;
const SCAN_PAGES = 20;
const FAILED = 'تعذر تحميل سجل النشاط';
const BAD = 'طلب غير صالح';

export interface ActivityPerson { key: string; name: string; username: string; role: string; /** Not an admin any more. */ former?: boolean }
interface Person { playerId: number | null; adminIds: number[] }
interface Filters { person?: Person; role?: string; section?: string; from?: string; to?: string; search?: string; before?: string }

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');
/** The same person keeps the key of the player account, also when the admin account was deleted and made again. */
const keyOf = (adminId: unknown, playerId: unknown): string | null => (Number(playerId) > 0 ? `p${Number(playerId)}` : Number(adminId) > 0 ? `a${Number(adminId)}` : null);
const quoted = (value: string): string => `"${value.replace(/[\\"]/g, (ch) => `\\${ch}`)}"`;

const SEARCHED = ['actor_name', 'actor_username', 'summary', 'target_name', 'target_id'] as const;

/** Returned inside an object: a query is awaited as soon as an async function returns it. */
function filtered(db: any, f: Filters) {
  let q = db.from('admin_activity_logs').select(ACTIVITY_COLUMNS);
  if (f.person) {
    const { playerId, adminIds } = f.person;
    q = q.or([
      ...(playerId ? [`actor_player_id.eq.${playerId}`] : []),
      ...(adminIds.length ? [`actor_admin_id.in.(${adminIds.join(',')})`] : []),
    ].join(','));
  }
  if (f.role) q = q.eq('actor_role', f.role);
  const section = ACTIVITY_SECTIONS.find((s) => s.id === f.section);
  if (section?.id === 'other') {
    q = q.or(`target_type.is.null,target_type.not.in.(${KNOWN_TARGETS.join(',')})`).not('action', 'in', `(${MOVED_ACTIONS.join(',')})`);
  } else if (section?.actions) {
    q = q.or(`target_type.in.(${section.targets.join(',')}),action.in.(${section.actions.join(',')})`);
  } else if (section) {
    q = q.in('target_type', section.targets).not('action', 'in', `(${MOVED_ACTIONS.join(',')})`);
  }
  if (f.from) q = q.gte('created_at', f.from);
  if (f.to) q = q.lt('created_at', f.to);
  if (f.search) {
    const pattern = quoted(`%${escapeLikePattern(f.search)}%`);
    q = q.or(SEARCHED.map((column) => `${column}.ilike.${pattern}`).join(','));
  }
  if (f.before) q = q.lt('id', Number(f.before));
  return q.order('id', { ascending: false }).limit(ACTIVITY_PAGE + 1);
}

/** The same filters over the copy kept while the table is missing. */
export function filterEntries(entries: AdminActivityEntry[], f: Filters): AdminActivityEntry[] {
  const q = f.search?.toLowerCase();
  const start = f.before ? entries.findIndex((e) => String(e.id) === f.before) + 1 : 0;
  return entries.slice(start).filter((e) =>
    (!f.person || (f.person.playerId !== null && e.actorPlayerId === f.person.playerId) || f.person.adminIds.includes(Number(e.actorAdminId)))
    && (!f.role || e.actorRole === f.role)
    && (!f.section || activitySectionOf(e) === f.section)
    && (!f.from || Date.parse(e.createdAt) >= Date.parse(f.from))
    && (!f.to || Date.parse(e.createdAt) < Date.parse(f.to))
    && (!q || [e.actorName, e.actorUsername, e.summary, e.targetName, e.targetId].some((v) => String(v ?? '').toLowerCase().includes(q)))
  ).slice(0, ACTIVITY_PAGE + 1);
}

async function readPage(db: any, f: Filters): Promise<AdminActivityEntry[]> {
  const { data, error } = await filtered(db, f);
  if (!error) return (data || []).map(normalizeActivityRow);
  if (isMissingActivityTable(error)) return filterEntries(await readFallbackLogs(db), f);
  throw new Error(String(error.code || 'activity'));
}

async function personOf(db: any, key: string): Promise<Person | null> {
  const match = /^([pa])(\d{1,9})$/.exec(key);
  if (!match) return null;
  const id = Number(match[2]);
  if (match[1] === 'a') return { playerId: null, adminIds: [id] };
  // Entries from before the account was linked have only the admin's id
  const { data, error } = await db.from('admins').select('id').eq('player_id', id);
  if (error) throw new Error('admins');
  return { playerId: id, adminIds: (data || []).map((a: any) => Number(a.id)) };
}

/** Everybody in the log, once, with the newest name. */
async function actorsInLog(db: any): Promise<any[]> {
  const found = new Map<string, any>();
  const add = (r: any) => {
    const key = keyOf(r.actor_admin_id, r.actor_player_id);
    if (key && !found.has(key)) found.set(key, r);
  };
  let before: number | null = null;
  for (let page = 0; page < SCAN_PAGES; page++) {
    let q = db.from('admin_activity_logs').select('id, actor_admin_id, actor_player_id, actor_name, actor_username, actor_role');
    if (before !== null) q = q.lt('id', before);
    const { data, error } = await q.order('id', { ascending: false }).limit(SCAN_PAGE);
    if (error && isMissingActivityTable(error)) {
      (await readFallbackLogs(db)).forEach((e) => add({
        actor_admin_id: e.actorAdminId, actor_player_id: e.actorPlayerId, actor_name: e.actorName, actor_username: e.actorUsername, actor_role: e.actorRole,
      }));
      break;
    }
    if (error) throw new Error(String(error.code || 'activity'));
    (data || []).forEach(add);
    if ((data || []).length < SCAN_PAGE) break;
    before = Number(data[data.length - 1].id);
  }
  return [...found.values()];
}

const RANK: Record<string, number> = { FOUNDER: 0, CO_FOUNDER: 1, ADMIN: 2 };

export async function activityPeople(db: any = supabaseAdmin): Promise<ActivityPerson[]> {
  const [{ data, error }, actors] = await Promise.all([db.from('admins').select('id, name, username, role, player_id, revoked_at'), actorsInLog(db)]);
  if (error) throw new Error('admins');
  const people = new Map<string, ActivityPerson>();
  const keyOfAdmin = new Map<number, string>();
  const inLog = new Set(actors.map((r) => keyOf(r.actor_admin_id, r.actor_player_id)));
  for (const a of data || []) {
    const key = keyOf(a.id, a.player_id)!;
    keyOfAdmin.set(Number(a.id), key);
    if (a.revoked_at && !inLog.has(key) && !inLog.has(`a${a.id}`)) continue;
    const username = String(a.username || '');
    people.set(key, { key, name: actorDisplayName(a), username: /^player-\d+$/i.test(username) ? '' : username, role: String(a.role || 'ADMIN'), ...(a.revoked_at ? { former: true } : {}) });
  }
  for (const r of actors) {
    const key = keyOf(r.actor_admin_id, r.actor_player_id)!;
    // Their entries from before the link, or an account that is still there
    if (people.has(key) || people.has(keyOfAdmin.get(Number(r.actor_admin_id)) ?? '')) continue;
    people.set(key, { key, name: String(r.actor_name || '') || 'غير معروف', username: String(r.actor_username || ''), role: String(r.actor_role || 'ADMIN'), former: true });
  }
  return [...people.values()].sort((a, b) => Number(!!a.former) - Number(!!b.former) || (RANK[a.role] ?? 3) - (RANK[b.role] ?? 3) || a.name.localeCompare(b.name, 'ar'));
}

export async function handleActivityLog(req: VercelRequest, res: VercelResponse) {
  const query = req.query;
  const role = text(query.role).toUpperCase();
  try {
    if (query.view === 'people') return res.status(200).json({ people: await activityPeople() });
    if (query.paged !== '1') {
      const logs = await fetchAdminActivityLogs(supabaseAdmin, { actorRole: role || undefined, search: text(query.search) || undefined, limit: query.limit ? Number(query.limit) : undefined });
      return res.status(200).json({ logs });
    }
    const f: Filters = {};
    if (role && role !== 'ALL') f.role = role;
    if (text(query.search)) f.search = text(query.search).slice(0, SEARCH_MAX);
    // A filter that is not understood is refused: ignoring it would show more than was asked for
    if (text(query.section)) {
      if (!isActivitySection(query.section)) return res.status(400).json({ message: BAD });
      f.section = query.section;
    }
    for (const side of ['from', 'to'] as const) {
      if (!text(query[side])) continue;
      const at = Date.parse(text(query[side]));
      if (Number.isNaN(at)) return res.status(400).json({ message: BAD });
      f[side] = new Date(at).toISOString();
    }
    if (text(query.before)) {
      if (!/^(\d{1,15}|act-[\w-]{1,40})$/.test(text(query.before))) return res.status(400).json({ message: BAD });
      f.before = text(query.before);
    }
    if (text(query.person)) {
      const person = await personOf(supabaseAdmin, text(query.person));
      if (!person) return res.status(400).json({ message: BAD });
      f.person = person;
    }
    const found = await readPage(supabaseAdmin, f);
    const logs = found.slice(0, ACTIVITY_PAGE);
    return res.status(200).json({ logs, next: found.length > ACTIVITY_PAGE ? String(logs[logs.length - 1].id) : null });
  } catch (e: any) {
    console.error(`[adminActivity] the log was not read (${String(e?.message).slice(0, 24)})`);
    return res.status(500).json({ message: FAILED });
  }
}
