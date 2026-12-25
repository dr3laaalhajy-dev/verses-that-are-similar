/**
 * The record of the word filter, and the daily deletion of the groups, part of cleanup-deleted. The leaving of a deleted account is in accountDeletion.ts.
 * Sixty days for a message and 72 hours for a deleted group are written inside the functions of SQL 43.
 * Six months for the copies of a closed report and for the warnings, and a year for the report, inside SQL 47.
 */
import { supabaseAdmin } from './supabaseAdmin.js';
import { isNotThereYet } from './chatSwitches.js';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
/** The encrypted copy of a message deleted for all: the same 72 hours as the private chat. */
export const GROUP_DELETED_TEXT_HOURS = 72;
/** Answered or ended invitations, join requests and links. */
export const GROUP_INVITE_KEEP_DAYS = 30;
export const GROUP_EVENT_KEEP_DAYS = 90;
const BATCH = 1000;
const GROUPS_BATCH = 50;
const TIME_MS = 5000;

/** Who, in which group and what kind, never the text. The message is saved already: a warning that could not be recorded is only logged. */
export async function keepWordWarning(sender: number, groupId: number, kind: string): Promise<void> {
  try {
    const { error } = await supabaseAdmin.from('group_word_warnings').insert({ sender_id: sender, group_id: groupId, kind });
    if (error && !isNotThereYet(String(error.code))) console.error(`[groups] warning not saved (code ${String(error.code || 'db').slice(0, 16)})`);
  } catch {
    console.error('[groups] warning not saved');
  }
}

/** Never throws, and one failed step does not stop the others. Before SQL 43 all of it is passed over in silence, and before SQL 44, 47 or 49 their steps. */
export async function purgeOldGroups(db: any, now = Date.now()): Promise<{ messages: number; groups: number; repaired: number; failed: string[] }> {
  const done = { messages: 0, groups: 0, repaired: 0, failed: [] as string[] };
  const before = (ms: number) => new Date(now - ms).toISOString();
  const run = async (query: PromiseLike<{ data?: any; error: any }>) => {
    const { data, error } = await query;
    if (error) throw new Error(String(error.code || 'db'));
    return Number(data) || 0;
  };
  const inBatches = async (name: string, size: number, count: (n: number) => void) => {
    const until = Date.now() + TIME_MS;
    for (;;) {
      const deleted = await run(db.rpc(name, { p_limit: size }));
      count(deleted);
      if (deleted < size || Date.now() >= until) return;
    }
  };
  const steps: [string, () => Promise<unknown>][] = [
    ['leaders', async () => { done.repaired = await run(db.rpc('group_repair_leaders', { p_group: null })); }],
    ['groups', () => inBatches('group_purge_deleted', GROUPS_BATCH, (n) => { done.groups += n; })],
    ['messages', () => inBatches('group_purge_old', BATCH, (n) => { done.messages += n; })],
    ['deleted texts', () => run(db.from('group_deleted_texts').delete().lt('deleted_at', before(GROUP_DELETED_TEXT_HOURS * HOUR)))],
    ['answered invites', () => run(db.from('group_invites').delete().neq('status', 'pending').lt('created_at', before(GROUP_INVITE_KEEP_DAYS * DAY)))],
    ['expired invites', () => run(db.from('group_invites').delete().lt('expires_at', before(GROUP_INVITE_KEEP_DAYS * DAY)))],
    // SQL 44
    ['requests', () => run(db.from('group_join_requests').delete().lt('expires_at', before(GROUP_INVITE_KEEP_DAYS * DAY)))],
    ['stopped links', () => run(db.from('group_links').delete().lt('revoked_at', before(GROUP_INVITE_KEEP_DAYS * DAY)))],
    ['old links', () => run(db.from('group_links').delete().lt('expires_at', before(GROUP_INVITE_KEEP_DAYS * DAY)))],
    ['events', () => run(db.from('group_events').delete().lt('created_at', before(GROUP_EVENT_KEEP_DAYS * DAY)))],
    // SQL 47
    ['reports', () => run(db.rpc('group_purge_reports', {}))],
    // SQL 49: polls whose message was deleted, and cards a day after their end
    ['polls and cards', () => run(db.rpc('group_purge_polls_cards', {}))],
    // The banned stay
    ['past members', () => run(db.from('group_members').delete().in('status', ['left', 'removed']).lt('ended_at', before(GROUP_EVENT_KEEP_DAYS * DAY)))],
  ];
  for (const [name, work] of steps) {
    try {
      await work();
    } catch (e: any) {
      if (isNotThereYet(e?.message)) continue;
      done.failed.push(name);
      console.error(`[groups] ${name} not cleaned (code ${String(e?.message || 'unknown').slice(0, 16)})`);
    }
  }
  return done;
}
