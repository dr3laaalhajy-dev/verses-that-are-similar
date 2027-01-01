/**
 * A database in memory for tests/groups.test.ts. Its group_* functions follow
 * supabase/hotfix/43-groups-core.sql, 44-groups-roles.sql, 45-groups-add-anyone.sql, 46-groups-messages.sql,
 * 47-groups-safety.sql, 49-groups-polls-cards.sql, 50-groups-notifications.sql, 51-groups-poll-quiz.sql and 64-groups-second-leader.sql in plain JavaScript. The same tests can run against a real Postgres that holds the SQL files: GROUPS_TEST_DB is
 * the path of a module whose openGroupsDb() gives another GroupsDb. Nothing in the project needs it.
 */
import { randomUUID } from 'node:crypto';

export type Row = Record<string, any>;
export interface GroupsDb {
  client: any;
  all(table: string): Promise<Row[]>;
  put(table: string, row: Row): Promise<void>;
  set(table: string, match: Row, patch: Row): Promise<void>;
  /** 43 has not run (nor 44): its tables and functions are not there. */
  without43(): Promise<void>;
  /** 43 has run, 44 has not. */
  without44(): Promise<void>;
  /** 46 has not run (nor 47). */
  without46(): Promise<void>;
  /** 47 has not run. */
  without47(): Promise<void>;
  /** 50 has not run. */
  without50(): Promise<void>;
  /** 49 has not run (nor 51). */
  without49(): Promise<void>;
  /** 51 has not run. */
  without51(): Promise<void>;
  /** 64 has not run. */
  without64?(): Promise<void>;
}

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
/** group_rank of 64. */
const rankOf = (m: Row) => (m.role === 'leader' ? 3 : m.role === 'admin' ? (m.co_leader ? 2 : 1) : 0);
const at = (ms = 0) => new Date(Date.now() - ms).toISOString();
const SEALED = /^v[0-9]{1,3}:[A-Za-z0-9_-]{16}:[A-Za-z0-9_-]{22}:[A-Za-z0-9_-]+$/;
const TABLES = ['groups', 'group_members', 'group_messages', 'group_deleted_texts', 'group_invites', 'group_player_settings', 'group_events'];
const TABLES_44 = ['group_links', 'group_join_requests'];
const TABLES_46 = ['group_reactions', 'group_hidden_messages'];
const TABLES_47 = ['group_reports', 'group_report_messages', 'group_word_warnings'];
const TABLES_49 = ['room_cards', 'room_card_invites', 'group_polls', 'group_poll_votes'];
/** "playersProgress->>__v": the value in the row. */
const valueAt = (r: Row, c: string) => c.split(/->>?/).reduce((v: any, k) => v?.[k], r);
const DEFAULTS: Record<string, () => Row> = {
  groups: () => ({ description: '', last_seq: 0, last_message_at: at(), live_key: key(), settings: {}, suspended_at: null, deleted_at: null, created_at: at() }),
  group_members: () => ({
    role: 'member', status: 'active', joined_at: at(), role_since: at(), from_seq: 0, until_seq: null, ended_at: null, read_seq: 0, cleared_seq: 0,
    write_muted_until: null, muted_until: null, open_until: null, notified_at: null, pinned: false, hidden: false, co_leader: false,
  }),
  group_messages: () => ({
    kind: 'text', sender_id: null, client_id: null, body: null, event: null, actor_id: null, target_id: null, reply_seq: null, deleted_at: null, deleted_by_admin: false, pinned_at: null, created_at: at(),
  }),
  group_invites: () => ({ status: 'pending', created_at: at(), answered_at: null }),
  group_links: () => ({ token_sealed: null, created_at: at(), expires_at: null, revoked_at: null }),
  group_join_requests: () => ({ status: 'pending', created_at: at(), answered_at: null, answered_by: null }),
  notifications: () => ({ created_at: at() }),
  group_polls: () => ({ multiple: false, max_choices: null, answer: null, closes_at: null, closed_at: null, closed_by: null, created_at: at() }),
  group_events: () => ({ group_id: null, actor_id: null, target_id: null, created_at: at() }),
  group_deleted_texts: () => ({ deleted_at: at() }),
  group_reports: () => ({
    id: randomUUID(), report_number: (keys += 1), seq: null, reported_id: null, leader_id: null, note: null, status: 'new', created_at: at(), reviewed_at: null, reviewed_by: null,
    admin_reply: null, reply_template: null, replied_at: null, replied_by: null, reply_seen_at: null,
  }),
  group_report_messages: () => ({ is_reported: false, was_deleted: false }),
  group_word_warnings: () => ({ created_at: at() }),
};
const IN_44 = new Set(['group_update', 'group_settings_set', 'group_set_role', 'group_member_mute', 'group_unban', 'group_link_set', 'group_link_stop', 'group_link_use', 'group_request_answer']);
const IN_46 = new Set(['group_page', 'group_send_reply', 'group_react', 'group_hide_message', 'group_delete_message', 'group_pin_message']);
const IN_47 = new Set(['group_report', 'group_admin_suspend', 'group_admin_delete', 'group_purge_reports']);
const IN_49 = new Set(['room_card_create', 'room_card_check', 'room_card_press', 'group_purge_polls_cards', 'group_poll_create', 'group_vote', 'group_poll_close', 'group_poll_results']);
const IN_51 = new Set(['group_poll_make', 'group_poll_answer', 'group_poll_stands']);
let keys = 0;
const key = () => (keys += 1).toString(16).padStart(64, '0');

class Query {
  private filters: ((r: Row) => boolean)[] = [];
  private op = 'select'; private payload: any; private max = Infinity; private sort: [string, number] | null = null; private conflict = '';
  constructor(private db: FakeGroupsDb, private table: string) {}
  private on(f: (r: Row) => boolean) { this.filters.push(f); return this; }
  private columns = '';
  select(columns = '') { this.columns = columns; return this; }
  insert(p: any) { this.op = 'insert'; this.payload = p; return this; }
  update(p: any) { this.op = 'update'; this.payload = p; return this; }
  delete() { this.op = 'delete'; return this; }
  upsert(p: any, o: { onConflict: string }) { this.op = 'upsert'; this.payload = p; this.conflict = o.onConflict; return this; }
  eq(c: string, v: any) { this.columns += ` ${c}`; return this.on((r) => String(valueAt(r, c)) === String(v)); }
  neq(c: string, v: any) { return this.on((r) => String(r[c]) !== String(v)); }
  is(c: string, v: any) { return this.on((r) => (valueAt(r, c) ?? null) === v); }
  ilike(c: string, v: any) { return this.on((r) => String(r[c] ?? '').toLowerCase() === String(v).toLowerCase()); }
  like(c: string, v: any) { return this.on((r) => String(r[c] ?? '').includes(String(v).replaceAll('%', ''))); }
  not(c: string, _op: string, v: any) { return this.on((r) => (r[c] ?? null) !== v); }
  in(c: string, v: any[]) { return this.on((r) => v.map(String).includes(String(r[c]))); }
  gt(c: string, v: any) { return this.on((r) => r[c] != null && r[c] > v); }
  gte(c: string, v: any) { return this.on((r) => r[c] != null && r[c] >= v); }
  lt(c: string, v: any) { return this.on((r) => r[c] != null && r[c] < v); }
  lte(c: string, v: any) { return this.on((r) => r[c] != null && r[c] <= v); }
  or(text: string) {
    if (text.startsWith('and(')) {
      const sides = [...text.matchAll(/and\(([^)]*)\)/g)].map((m) => m[1].split(',').map((one) => one.split('.')));
      return this.on((r) => sides.some((all) => all.every(([c, op, v]) => (String(r[c]) === v) === (op === 'eq'))));
    }
    // "a.eq.1,b.eq.1"
    if (/^\w+\.eq\.[^,()]+(,\w+\.eq\.[^,()]+)*$/.test(text)) return this.on((r) => text.split(',').map((one) => one.split('.')).some(([c, , v]) => String(r[c]) === v));
    const ids = /^sender_id\.is\.null,sender_id\.not\.in\.\(([\d,]+)\)$/.exec(text)![1].split(',');
    return this.on((r) => r.sender_id === null || !ids.includes(String(r.sender_id)));
  }
  order(c: string, o?: any) { this.sort = [c, o?.ascending === false ? -1 : 1]; return this; }
  limit(n: number) { this.max = n; return this; }
  private run(): { data: any; error: any } {
    // Until a test has it (SQL 55): the age of nobody is asked
    if (this.table === 'chat_age_confirmations' && !this.db.tables[this.table]) return { data: null, error: { code: 'PGRST205' } };
    if ((this.db.missing && TABLES.includes(this.table)) || (this.db.missing44 && TABLES_44.includes(this.table)) || (this.db.missing46 && TABLES_46.includes(this.table)) || (this.db.missing47 && TABLES_47.includes(this.table)) || (this.db.missing49 && TABLES_49.includes(this.table))) return { data: null, error: { code: 'PGRST205' } };
    if (this.db.missing50 && this.table === 'group_player_settings' && (/\bnotify\b/.test(this.columns) || (this.payload && 'notify' in this.payload))) return { data: null, error: { code: '42703' } };
    const rows = this.db.rows(this.table);
    if (this.op === 'upsert') {
      const same = rows.find((r) => String(r[this.conflict]) === String(this.payload[this.conflict]));
      if (same) { Object.assign(same, this.payload); return { data: null, error: null }; }
    }
    if (this.op === 'insert' || this.op === 'upsert') return { data: structuredClone([this.payload].flat().map((p: Row) => this.db.add(this.table, p))), error: null };
    let found = rows.filter((r) => this.filters.every((f) => f(r)));
    if (this.op === 'update') found.forEach((r) => Object.assign(r, this.payload));
    if (this.op === 'delete') found.forEach((r) => this.db.remove(this.table, r));
    if (this.sort) { const [c, way] = this.sort; found = [...found].sort((a, b) => (a[c] < b[c] ? -way : a[c] > b[c] ? way : 0)); }
    return { data: structuredClone(found.slice(0, this.max)), error: null };
  }
  async maybeSingle() { const r = this.run(); return { data: r.data?.[0] ?? null, error: r.error }; }
  async single() { return this.maybeSingle(); }
  then(ok: any, no: any) { return Promise.resolve(this.run()).then(ok, no); }
}

export class FakeGroupsDb implements GroupsDb {
  tables: Record<string, Row[]> = {};
  missing = false;
  missing44 = false;
  missing46 = false;
  missing47 = false;
  missing50 = false;
  missing49 = false;
  missing51 = false;
  missing64 = false;
  private ids = 0;
  client = {
    from: (t: string) => new Query(this, t),
    rpc: async (name: string, args: any) => {
      if (this.missing || (this.missing44 && IN_44.has(name)) || (this.missing46 && IN_46.has(name)) || (this.missing47 && IN_47.has(name)) || (this.missing49 && IN_49.has(name)) || (this.missing51 && IN_51.has(name)) || (this.missing64 && name === 'group_set_co_leader') || typeof (this as any)[name] !== 'function') return { data: null, error: { code: 'PGRST202' } };
      return { data: structuredClone((this as any)[name](args) ?? null), error: null };
    },
  };
  rows(t: string) { return (this.tables[t] ??= []); }
  add(t: string, row: Row): Row {
    const made = { ...(['groups', 'group_invites', 'group_events', ...TABLES_44].includes(t) || row.id === undefined ? { id: (this.ids += 1) } : {}), ...DEFAULTS[t]?.(), ...row };
    if (this.missing64) delete made.co_leader;
    this.rows(t).push(made);
    return made;
  }
  /** With the cascades of 43 and 47. */
  remove(t: string, row: Row) {
    this.tables[t] = this.rows(t).filter((r) => r !== row);
    const cascade = (table: string, column: string, id: any) => this.rows(table).filter((r) => r[column] === id).forEach((r) => this.remove(table, r));
    const forget = (table: string, column: string, id: any) => this.rows(table).forEach((r) => { if (r[column] === id) r[column] = null; });
    if (t === 'groups') { for (const x of ['group_members', 'group_messages', 'group_deleted_texts', 'group_invites', ...TABLES_44, ...TABLES_46]) cascade(x, 'group_id', row.id); forget('group_events', 'group_id', row.id); forget('group_word_warnings', 'group_id', row.id); }
    if (t === 'group_reports') cascade('group_report_messages', 'report_id', row.id);
    if (t === 'group_messages') for (const x of ['group_deleted_texts', 'group_polls', ...TABLES_46]) this.rows(x).filter((r) => r.group_id === row.group_id && r.seq === row.seq).forEach((r) => this.remove(x, r));
    if (t === 'group_polls') this.rows('group_poll_votes').filter((r) => r.group_id === row.group_id && r.seq === row.seq).forEach((r) => this.remove('group_poll_votes', r));
    if (t === 'players') {
      for (const x of ['group_members', 'group_invites', 'group_player_settings', 'group_join_requests', 'group_poll_votes', ...TABLES_46]) cascade(x, 'player_id', row.id);
      for (const x of ['group_messages', 'group_report_messages', 'group_word_warnings']) cascade(x, 'sender_id', row.id);
      for (const c of ['reporter_id', 'reported_id', 'leader_id']) forget('group_reports', c, row.id);
      cascade('group_invites', 'inviter_id', row.id); forget('groups', 'created_by', row.id); forget('group_polls', 'closed_by', row.id);
      for (const x of ['group_messages', 'group_events']) { forget(x, 'actor_id', row.id); forget(x, 'target_id', row.id); }
    }
  }
  async all(t: string) { return structuredClone(this.rows(t)); }
  async put(t: string, row: Row) { this.add(t, row); }
  async set(t: string, match: Row, patch: Row) {
    this.rows(t).filter((r) => Object.entries(match).every(([k, v]) => String(r[k]) === String(v))).forEach((r) => Object.assign(r, patch));
  }
  async without43() { this.missing = true; this.missing44 = true; this.missing46 = true; this.missing47 = true; }
  async without44() { this.missing44 = true; this.missing46 = true; this.missing47 = true; }
  async without46() { this.missing46 = true; this.missing47 = true; }
  async without47() { this.missing47 = true; }
  async without50() { this.missing50 = true; }
  async without49() { this.missing49 = true; this.missing51 = true; }
  async without51() { this.missing51 = true; }
  async without64() { this.missing64 = true; this.rows('group_members').forEach((m) => delete m.co_leader); }

  // --- 43 ---------------------------------------------------------------------
  private alive(id: number) { return this.rows('groups').find((g) => g.id === id && !g.deleted_at); }
  private member(g: number, p: number, active = true) { return this.rows('group_members').find((m) => m.group_id === g && m.player_id === p && (!active || m.status === 'active')); }
  private active(g: number) { return this.rows('group_members').filter((m) => m.group_id === g && m.status === 'active'); }
  private blocked(a: number, b: number) { return this.rows('player_blocks').some((x) => (x.blocker_id === a && x.blocked_id === b) || (x.blocker_id === b && x.blocked_id === a)); }
  /** SQL 55: undefined until a test has it. SQL 56: who is closed is not added, and leaves every group at that moment. */
  private closed(p: number) { return (this.tables.chat_age_confirmations ?? []).some((r) => r.player_id === p && r.withdrawn_at); }
  private closeAge(player_id: number, withdrawn_by: number | null) {
    this.tables.chat_age_confirmations = this.rows('chat_age_confirmations').filter((r) => r.player_id !== player_id).concat({ player_id, confirmed_at: null, withdrawn_at: at(), withdrawn_by });
    for (const m of this.rows('group_members').filter((x) => x.player_id === player_id && x.status === 'active' && this.alive(x.group_id))) this.group_end_membership({ p_group: m.group_id, p_actor: player_id, p_target: player_id, p_how: 'left' });
    this.cancel((i) => i.player_id === player_id || i.inviter_id === player_id);
    this.rows('group_join_requests').filter((r) => r.player_id === player_id && r.status === 'pending').forEach((r) => Object.assign(r, { status: 'canceled', answered_at: at() }));
  }
  chat_age_deny({ p_player }: any) {
    const row = this.rows('chat_age_confirmations').find((r) => r.player_id === p_player);
    if (row) return !row.withdrawn_at ? 'confirmed' : row.withdrawn_by === null ? 'denied' : 'withdrawn';
    this.closeAge(p_player, null);
    return 'denied';
  }
  chat_age_withdraw({ p_player, p_admin, p_withdrawn }: any) {
    if (p_withdrawn) { this.closeAge(p_player, p_admin); return 'changed'; }
    this.tables.chat_age_confirmations = this.rows('chat_age_confirmations').filter((r) => r.player_id !== p_player);
    return 'changed';
  }
  private ok(p: number) { return !this.closed(p) && this.rows('players').some((x) => x.id === p && !x.isBlocked && !x.scheduledDeleteAt); }
  private count(p: number, owned: boolean) { return this.rows('group_members').filter((m) => m.player_id === p && m.status === 'active' && this.alive(m.group_id) && (!owned || m.role === 'leader')).length; }
  private log(group_id: number, kind: string, actor_id: number | null, target_id: number | null = null) { this.add('group_events', { group_id, kind, actor_id, target_id }); }
  private note(group: number, event: string, actor_id: number | null, target_id: number | null) {
    const g = this.alive(group)!;
    g.last_seq += 1; g.last_message_at = at();
    this.add('group_messages', { group_id: group, seq: g.last_seq, kind: 'system', event, actor_id, target_id });
  }
  private cancel(keep: (i: Row) => boolean) { this.rows('group_invites').filter((i) => i.status === 'pending' && keep(i)).forEach((i) => Object.assign(i, { status: 'canceled', answered_at: at() })); }
  private close(group: number, actor: number | null) {
    Object.assign(this.alive(group)!, { deleted_at: at(), live_key: key() });
    this.cancel((i) => i.group_id === group);
    this.log(group, 'close', actor);
  }
  /** The trigger of 64. */
  private unmark(m: Row) { return 'co_leader' in m ? { co_leader: false } : {}; }
  private promote(group: number, actor: number | null): number | null {
    const rank = (m: Row) => [this.ok(m.player_id) ? 0 : 1, m.co_leader ? 0 : 1, m.role === 'admin' ? 0 : 1, m.role === 'admin' ? m.role_since : m.joined_at, m.player_id];
    const [next] = this.active(group).sort((a, b) => { const [x, y] = [rank(a), rank(b)]; const i = x.findIndex((v, n) => v !== y[n]); return i < 0 ? 0 : x[i] < y[i] ? -1 : 1; });
    if (!next) { this.close(group, actor); return null; }
    Object.assign(next, { role: 'leader', role_since: at(), ...this.unmark(next) });
    this.note(group, 'leader', null, next.player_id);
    this.log(group, 'leader', actor, next.player_id);
    return next.player_id;
  }
  private adds(player: number): string { return this.rows('group_player_settings').find((s) => s.player_id === player)?.who_can_add ?? 'ask'; }
  private checkAdd(group: number, actor: number, target: number): string {
    const g = this.alive(group);
    const a = g && this.member(group, actor);
    if (!a) return 'not_found';
    if (g.suspended_at) return 'suspended';
    if (a.role === 'member' && g.settings.add !== 'all') return 'forbidden';
    if (this.member(group, target, false)?.status === 'banned' || !this.ok(target)) return 'not_allowed';
    const pair = (f: Row) => [String(f.user_id), String(f.friend_id)].sort().join() === [String(actor), String(target)].sort().join();
    if (this.adds(target) !== 'anyone' && !this.rows('friendships').some((f) => f.status === 'ACCEPTED' && pair(f))) return 'not_allowed';
    if (this.active(group).some((m) => (m.player_id === actor || m.role !== 'member') && this.blocked(m.player_id, target))) return 'not_allowed';
    const talks = this.rows('chat_members');
    if (talks.some((me) => me.player_id === target && me.chat_blocked && talks.some((o) => o.conversation_id === me.conversation_id && o.player_id === actor))) return 'not_allowed';
    return 'ok';
  }
  private join(group: number, player: number, actor: number, via: string, l: any): string {
    const g = this.alive(group);
    if (!g) return 'not_found';
    if (g.suspended_at) return 'suspended';
    const past = this.member(group, player, false);
    if (past?.status === 'active') return 'already_member';
    if (past?.status === 'banned') return 'not_allowed';
    if (this.active(group).length >= l.maxMembers) return 'full';
    if (this.count(player, false) >= l.maxJoined) return 'too_many_groups';
    const muted = past?.write_muted_until ?? null;
    if (past) this.remove('group_members', past);
    this.add('group_members', { group_id: group, player_id: player, from_seq: g.last_seq, read_seq: g.last_seq, write_muted_until: muted });
    this.note(group, via === 'add' ? 'added' : 'joined', via === 'add' ? actor : null, player);
    this.log(group, via, actor, player);
    return 'joined';
  }
  group_create({ p_player, p_client_id, p_name, p_description, p_icon, p_color, p_limits: l }: any) {
    const again = this.rows('groups').find((g) => g.created_by === p_player && g.client_id === p_client_id);
    if (again) return { status: 'duplicate', group_id: again.id };
    if (this.rows('players').some((p) => p.id === p_player && p.createdAt > at(l.accountHours * HOUR))) return { status: 'too_new' };
    if (this.count(p_player, true) >= l.maxOwned) return { status: 'owns_max' };
    if (this.count(p_player, false) >= l.maxJoined) return { status: 'too_many_groups' };
    if (this.rows('group_events').filter((e) => e.actor_id === p_player && e.kind === 'create' && e.created_at > at(DAY)).length >= l.createsPerDay) return { status: 'rate_limited' };
    const g = this.add('groups', { name: p_name, description: p_description, icon: p_icon, color: p_color, created_by: p_player, client_id: p_client_id });
    this.add('group_members', { group_id: g.id, player_id: p_player, role: 'leader', read_seq: 1 });
    this.note(g.id, 'created', p_player, null);
    this.log(g.id, 'create', p_player);
    return { status: 'created', group_id: g.id };
  }
  group_invite({ p_group, p_actor, p_target, p_limits: l }: any) {
    const check = this.checkAdd(p_group, p_actor, p_target);
    if (check !== 'ok') return { status: check };
    const past = this.member(p_group, p_target, false);
    if (past?.status === 'active') return { status: 'already_member' };
    const who = this.adds(p_target);
    if (who === 'nobody') return { status: 'not_allowed' };
    if (this.active(p_group).length >= l.maxMembers) return { status: 'full' };
    const sent = this.rows('group_events').filter((e) => e.actor_id === p_actor && ['invited', 'add'].includes(e.kind) && e.created_at > at(DAY));
    const refusers = new Set(this.rows('group_invites').filter((i) => i.inviter_id === p_actor && i.status === 'declined' && i.answered_at > at(DAY)).map((i) => i.player_id));
    if (sent.length >= l.invitesPerDay || sent.filter((e) => e.target_id === p_target).length >= l.invitesPerTarget || refusers.size >= l.declinersPerDay) return { status: 'rate_limited' };
    const here = (i: Row) => i.group_id === p_group && i.player_id === p_target;
    if (['friends', 'anyone'].includes(who) && !past) {
      const result = this.join(p_group, p_target, p_actor, 'add', l);
      if (result === 'joined') this.cancel(here);
      return { status: result === 'too_many_groups' ? 'not_allowed' : result };
    }
    this.cancel((i) => here(i) && i.expires_at <= at());
    const invites = this.rows('group_invites');
    if (invites.some((i) => here(i) && i.status === 'pending')) return { status: 'already_invited' };
    const declined = invites.filter((i) => here(i) && i.status === 'declined');
    if (declined.some((i) => i.answered_at > at(l.declineWaitDays * DAY)) || declined.length >= l.declinesMax
      || invites.filter((i) => i.player_id === p_target && i.status === 'pending' && i.expires_at > at()).length >= l.pendingInvites) return { status: 'not_allowed' };
    const made = this.add('group_invites', { group_id: p_group, player_id: p_target, inviter_id: p_actor, expires_at: at(-l.inviteDays * DAY) });
    this.log(p_group, 'invited', p_actor, p_target);
    return { status: 'invited', invite_id: made.id };
  }
  group_invite_answer({ p_invite, p_player, p_accept, p_limits }: any) {
    const i = this.rows('group_invites').find((x) => x.id === p_invite && x.player_id === p_player);
    if (!i) return { status: 'not_found' };
    if (i.status === 'accepted' && p_accept && this.member(i.group_id, p_player)) return { status: 'joined', group_id: i.group_id };
    if (i.status === 'declined' && !p_accept) return { status: 'declined' };
    if (i.status !== 'pending' || i.expires_at <= at()) return { status: 'not_found' };
    if (!p_accept) {
      Object.assign(i, { status: 'declined', answered_at: at() });
      this.log(i.group_id, 'declined', p_player, i.inviter_id);
      return { status: 'declined' };
    }
    const check = this.checkAdd(i.group_id, i.inviter_id, p_player);
    if (check === 'suspended') return { status: 'suspended' };
    if (check !== 'ok') { Object.assign(i, { status: 'canceled', answered_at: at() }); return { status: 'gone' }; }
    const result = this.join(i.group_id, p_player, i.inviter_id, 'invite', p_limits);
    if (result !== 'joined' && result !== 'already_member') return { status: result };
    Object.assign(i, { status: 'accepted', answered_at: at() });
    return { status: 'joined', group_id: i.group_id };
  }
  group_end_membership({ p_group, p_actor, p_target, p_how }: any) {
    if ((p_how === 'left') !== (p_actor === p_target)) return { status: 'invalid' };
    const g = this.alive(p_group);
    const a = g && this.member(p_group, p_actor);
    if (!a) return { status: 'not_found' };
    if (p_how !== 'left' && a.role === 'member') return { status: 'forbidden' };
    const t = this.member(p_group, p_target, false);
    if (!t) return { status: 'no_member' };
    if (t.status === p_how) return { status: 'ok' };
    if (t.status !== 'active' && (p_how !== 'banned' || t.status === 'banned')) return { status: 'no_member' };
    if (p_how !== 'left' && rankOf(a) <= rankOf(t)) return { status: 'forbidden' };
    const { status, role } = t;
    Object.assign(t, { ...this.unmark(t), status: p_how, role: 'member', ended_at: t.ended_at ?? at(), until_seq: t.until_seq ?? g.last_seq, open_until: null });
    this.cancel((i) => i.group_id === p_group && (i.inviter_id === p_target || i.player_id === p_target));
    this.log(p_group, p_how, p_actor, p_target);
    if (status !== 'active') return { status: 'ok' };
    g.live_key = key();
    this.note(p_group, p_how === 'left' ? 'left' : 'removed', p_how === 'left' ? null : p_actor, p_target);
    if (role !== 'leader') return { status: 'ok' };
    const next = this.promote(p_group, p_actor);
    return { status: 'ok', next_leader: next, closed: next === null };
  }
  group_transfer({ p_group, p_actor, p_target, p_limits: l }: any) {
    const g = this.alive(p_group);
    const a = g && this.member(p_group, p_actor);
    if (!a) return { status: 'not_found' };
    if (a.role !== 'leader') return { status: 'forbidden' };
    if (g.suspended_at) return { status: 'suspended' };
    const t = this.member(p_group, p_target);
    if (!t) return { status: 'no_member' };
    if (!this.ok(p_target) || this.count(p_target, true) >= l.maxOwned) return { status: 'not_allowed' };
    const admins = this.active(p_group).filter((m) => m.role === 'admin' && m !== t).length;
    Object.assign(a, { role: admins + 2 <= l.maxStaff ? 'admin' : 'member', role_since: at() });
    Object.assign(t, { role: 'leader', role_since: at(), ...this.unmark(t) });
    this.note(p_group, 'leader', p_actor, p_target);
    this.log(p_group, 'leader', p_actor, p_target);
    return { status: 'ok' };
  }
  group_delete({ p_group, p_actor }: any) {
    const a = this.alive(p_group) && this.member(p_group, p_actor);
    if (!a) return { status: 'not_found' };
    if (a.role !== 'leader') return { status: 'forbidden' };
    this.close(p_group, p_actor);
    return { status: 'ok' };
  }
  group_send({ p_group, p_sender, p_client_id, p_body, p_limits: l }: any) {
    if (!SEALED.test(p_body)) return { status: 'invalid' };
    const g = this.alive(p_group);
    const me = g && this.member(p_group, p_sender);
    if (!me) return { status: 'not_found' };
    const all = this.rows('group_messages').filter((m) => m.kind !== 'system');
    const mine = all.filter((m) => m.sender_id === p_sender);
    const again = mine.find((m) => m.client_id === p_client_id);
    if (again) return again.group_id === p_group ? { status: 'duplicate', seq: again.seq, body: again.body, created_at: again.created_at } : { status: 'invalid' };
    if (g.suspended_at) return { status: 'suspended' };
    if (me.write_muted_until > at()) return { status: 'muted', until: me.write_muted_until };
    if (me.role === 'member') {
      if (g.settings.write === 'admins') return { status: 'admins_only' };
      if (g.settings.slow > 0 && mine.some((m) => m.group_id === p_group && m.created_at > at(g.settings.slow * 1000))) return { status: 'slow_mode' };
    }
    const since = (rows: Row[], ms: number) => rows.filter((m) => m.created_at > at(ms)).length;
    if (since(mine, MIN) >= l.messagesPerMinute || since(mine, HOUR) >= l.messagesPerHour
      || since(all.filter((m) => m.group_id === p_group), MIN) >= l.groupMessagesPerMinute) return { status: 'rate_limited' };
    g.last_seq += 1; g.last_message_at = at();
    const m = this.add('group_messages', { group_id: p_group, seq: g.last_seq, sender_id: p_sender, client_id: p_client_id, body: p_body });
    return { status: 'sent', seq: m.seq, body: m.body, created_at: m.created_at };
  }
  group_list({ p_player, p_since }: any) {
    const hides = (id: any) => this.rows('player_blocks').some((b) => b.blocker_id === p_player && b.blocked_id === id);
    return this.rows('group_members').filter((m) => m.player_id === p_player && m.status === 'active' && this.alive(m.group_id)).map((me) => {
      const g = this.alive(me.group_id)!;
      const seen = this.rows('group_messages').filter((m) => m.group_id === g.id && m.created_at >= p_since && m.seq > Math.max(me.cleared_seq, me.from_seq) && !hides(m.sender_id));
      const last = seen.at(-1);
      return {
        group_id: g.id, name: g.name, icon: g.icon, color: g.color, suspended: Boolean(g.suspended_at), role: me.role, members: this.active(g.id).length,
        pinned: me.pinned, hidden: me.hidden, muted_until: me.muted_until, active_at: last?.created_at ?? g.last_message_at,
        unread: Math.min(99, seen.filter((m) => m.kind !== 'system' && m.seq > me.read_seq && m.sender_id !== p_player && !m.deleted_at).length),
        seq: last?.seq ?? null, kind: last?.kind ?? null, sender_id: last?.sender_id ?? null, body: last?.body ?? null, event: last?.event ?? null,
        actor_id: last?.actor_id ?? null, target_id: last?.target_id ?? null, deleted: Boolean(last?.deleted_at), created_at: last?.created_at ?? null,
      };
    }).sort((a, b) => (a.active_at < b.active_at ? 1 : -1));
  }
  group_purge_old() { return this.purge('group_messages', (m) => m.created_at < at(60 * DAY)); }
  group_purge_deleted() { return this.purge('groups', (g) => g.deleted_at && g.deleted_at < at(72 * HOUR)); }
  private purge(table: string, old: (r: Row) => boolean) { const found = this.rows(table).filter(old); found.forEach((r) => this.remove(table, r)); return found.length; }
  group_repair_leaders({ p_group }: any) {
    const broken = this.rows('groups').filter((g) => !g.deleted_at && (p_group === null || g.id === p_group) && !this.active(g.id).some((m) => m.role === 'leader'));
    broken.forEach((g) => this.promote(g.id, null));
    return broken.length;
  }
  group_remove_player({ p_player }: any) {
    const mine = this.rows('group_members').filter((m) => m.player_id === p_player && m.status === 'active' && this.alive(m.group_id));
    mine.forEach((m) => this.group_end_membership({ p_group: m.group_id, p_actor: p_player, p_target: p_player, p_how: 'left' }));
    return mine.length;
  }

  // --- 44 ---------------------------------------------------------------------
  private may(group: number, actor: number, what: string): string {
    const g = this.alive(group);
    const a = g && this.member(group, actor);
    if (!a) return 'not_found';
    if (a.role === 'member' || (a.role === 'admin' && !a.co_leader && (what === 'lead' || (['edit', 'link'].includes(what) && g.settings[what] === 'leader')))) return 'forbidden';
    return g.suspended_at ? 'suspended' : 'ok';
  }
  private did(actor: number, kinds: string[], ms: number) { return this.rows('group_events').filter((e) => e.actor_id === actor && kinds.includes(e.kind) && e.created_at > at(ms)).length; }
  private busy(actor: number, l: any) { return this.did(actor, ['update', 'settings', 'role', 'mute'], HOUR) >= l.changesPerHour; }
  private refuses(group: number, player: number) {
    return !this.ok(player) || this.member(group, player, false)?.status === 'banned' || this.active(group).some((m) => m.role !== 'member' && this.blocked(m.player_id, player));
  }
  group_update({ p_group, p_actor, p_name, p_description, p_icon, p_color, p_limits: l }: any) {
    const check = this.may(p_group, p_actor, 'edit');
    if (check !== 'ok') return { status: check };
    const g = this.alive(p_group)!;
    const next = { name: p_name ?? g.name, description: p_description ?? g.description, icon: p_icon ?? g.icon, color: p_color ?? g.color };
    const renamed = next.name !== g.name;
    if (Object.entries(next).every(([k, v]) => g[k] === v)) return { status: 'ok' };
    if (this.busy(p_actor, l)) return { status: 'rate_limited' };
    Object.assign(g, next);
    this.note(p_group, renamed ? 'renamed' : 'edited', p_actor, null);
    this.log(p_group, 'update', p_actor);
    return { status: 'ok' };
  }
  group_settings_set({ p_group, p_actor, p_patch, p_limits: l }: any) {
    const good: Record<string, any[]> = { write: ['all', 'admins'], add: ['all', 'admins'], edit: ['admins', 'leader'], link: ['admins', 'leader'], slow: [0, 10, 30, 60], join: ['direct', 'approve'] };
    if (!Object.keys(p_patch).length || Object.entries(p_patch).some(([k, v]) => !good[k]?.includes(v))) return { status: 'invalid' };
    let check = this.may(p_group, p_actor, 'edit' in p_patch || 'link' in p_patch ? 'lead' : Object.keys(p_patch).every((k) => k === 'join') ? 'link' : 'edit');
    if (check === 'ok' && 'join' in p_patch) check = this.may(p_group, p_actor, 'link');
    if (check !== 'ok') return { status: check };
    const g = this.alive(p_group)!;
    const settings = { ...g.settings, ...p_patch };
    if (Object.keys(p_patch).every((k) => g.settings[k] === p_patch[k])) return { status: 'ok', settings };
    if (this.busy(p_actor, l)) return { status: 'rate_limited' };
    const before = g.settings.write ?? 'all';
    g.settings = settings;
    if ((settings.write ?? 'all') !== before) this.note(p_group, settings.write === 'admins' ? 'write_admins' : 'write_all', p_actor, null);
    this.log(p_group, 'settings', p_actor);
    return { status: 'ok', settings };
  }
  group_set_role({ p_group, p_actor, p_target, p_role, p_limits: l }: any) {
    const check = this.may(p_group, p_actor, 'lead');
    if (check !== 'ok') return { status: check };
    const t = this.member(p_group, p_target);
    if (!t) return { status: 'no_member' };
    if (rankOf(this.member(p_group, p_actor)!) <= rankOf(t)) return { status: 'forbidden' };
    if (t.role === p_role) return { status: 'ok' };
    if (p_role === 'admin' && !this.ok(p_target)) return { status: 'not_allowed' };
    if (p_role === 'admin' && this.active(p_group).filter((m) => m.role !== 'member').length >= l.maxStaff) return { status: 'staff_full' };
    if (this.busy(p_actor, l)) return { status: 'rate_limited' };
    Object.assign(t, { role: p_role, role_since: at(), ...(p_role === 'member' ? this.unmark(t) : {}) });
    this.note(p_group, p_role === 'admin' ? 'admin_on' : 'admin_off', p_actor, p_target);
    this.log(p_group, 'role', p_actor, p_target);
    return { status: 'ok' };
  }
  group_set_co_leader({ p_group, p_actor, p_target, p_on, p_limits: l }: any) {
    const g = this.alive(p_group);
    const a = g && this.member(p_group, p_actor);
    if (!a) return { status: 'not_found' };
    if (a.role !== 'leader') return { status: 'forbidden' };
    if (g.suspended_at) return { status: 'suspended' };
    const t = this.member(p_group, p_target);
    if (!t) return { status: 'no_member' };
    if (t.co_leader === p_on) return { status: 'ok' };
    if (p_on && !this.ok(p_target)) return { status: 'not_allowed' };
    if (p_on && t.role === 'member' && this.active(p_group).filter((m) => m.role !== 'member').length >= l.maxStaff) return { status: 'staff_full' };
    if (this.did(p_actor, ['update', 'settings', 'role', 'mute', 'co_leader_on', 'co_leader_off'], HOUR) >= l.changesPerHour) return { status: 'rate_limited' };
    Object.assign(t, { role: 'admin', co_leader: p_on, role_since: at() });
    this.note(p_group, p_on ? 'co_leader_on' : 'co_leader_off', p_actor, p_target);
    this.log(p_group, p_on ? 'co_leader_on' : 'co_leader_off', p_actor, p_target);
    return { status: 'ok' };
  }
  group_member_mute({ p_group, p_actor, p_target, p_hours, p_limits: l }: any) {
    const check = this.may(p_group, p_actor, 'staff');
    if (check !== 'ok') return { status: check };
    const t = this.member(p_group, p_target);
    if (!t) return { status: 'no_member' };
    if (rankOf(this.member(p_group, p_actor)!) <= rankOf(t)) return { status: 'forbidden' };
    if (this.busy(p_actor, l)) return { status: 'rate_limited' };
    t.write_muted_until = p_hours ? at(-p_hours * HOUR) : null;
    this.log(p_group, 'mute', p_actor, p_target);
    return { status: 'ok', until: t.write_muted_until };
  }
  group_unban({ p_group, p_actor, p_target }: any) {
    const check = this.may(p_group, p_actor, 'staff');
    if (check !== 'ok') return { status: check };
    const t = this.member(p_group, p_target, false);
    if (t?.status !== 'banned') return { status: 'no_member' };
    t.status = 'removed';
    this.log(p_group, 'unban', p_actor, p_target);
    return { status: 'ok' };
  }
  private endLinks(group: number) { const live = this.rows('group_links').filter((l) => l.group_id === group && !l.revoked_at); live.forEach((l) => Object.assign(l, { revoked_at: at(), token_sealed: null })); return live.length; }
  group_link_set({ p_group, p_actor, p_hash, p_sealed, p_days, p_limits: l }: any) {
    const check = this.may(p_group, p_actor, 'link');
    if (check !== 'ok') return { status: check };
    if (this.did(p_actor, ['link_new'], DAY) >= l.linksPerDay) return { status: 'rate_limited' };
    this.endLinks(p_group);
    const made = this.add('group_links', { group_id: p_group, token_hash: p_hash, token_sealed: p_sealed, created_by: p_actor, expires_at: p_days ? at(-p_days * DAY) : null });
    this.log(p_group, 'link_new', p_actor);
    return { status: 'ok', expires_at: made.expires_at };
  }
  group_link_stop({ p_group, p_actor }: any) {
    const check = this.may(p_group, p_actor, 'link');
    if (check !== 'ok' && check !== 'suspended') return { status: check };
    if (this.endLinks(p_group)) this.log(p_group, 'link_stop', p_actor);
    return { status: 'ok' };
  }
  group_claim_notifications({ p_group, p_sender, p_reply_to }: any) {
    const g = this.alive(p_group);
    if (!g || g.suspended_at) return [];
    const now = at();
    const talks = this.rows('chat_members');
    const blockedChat = (me: number) => talks.some((m) => m.player_id === me && m.chat_blocked && talks.some((o) => o.conversation_id === m.conversation_id && o.player_id === p_sender));
    return this.active(p_group).filter((m) => m.player_id !== p_sender && !m.hidden && !(m.muted_until > now) && !(m.open_until > now)
      && !(m.notified_at > at(m.player_id === p_reply_to ? MIN : 5 * MIN)) && this.ok(m.player_id) && !this.hates(m.player_id, p_sender) && !blockedChat(m.player_id))
      .map((m) => { m.notified_at = now; return m.player_id; });
  }
  group_link_use({ p_player, p_hash, p_join, p_limits: l }: any) {
    if (this.did(p_player, ['link_try'], 10 * MIN) >= l.linkTries || this.did(p_player, ['link_try'], DAY) >= l.linkTriesPerDay) return { status: 'rate_limited' };
    const link = this.rows('group_links').find((x) => x.token_hash === p_hash);
    this.add('group_events', { group_id: link?.group_id ?? null, kind: 'link_try', actor_id: p_player });
    const g = link && this.alive(link.group_id);
    if (!g || g.suspended_at || link.revoked_at || (link.expires_at && link.expires_at <= at()) || this.refuses(g.id, p_player)) return { status: 'bad_link' };
    if (this.member(g.id, p_player)) return { status: 'already_member', group_id: g.id };
    const mine = this.rows('group_join_requests').filter((r) => r.player_id === p_player);
    const no = mine.filter((r) => r.group_id === g.id && r.status === 'declined');
    if (no.length >= l.declinesMax || no.some((r) => r.answered_at > at(l.declineWaitDays * DAY))) return { status: 'bad_link' };
    const members = this.active(g.id).length;
    const group = { name: g.name, description: g.description, icon: g.icon, color: g.color, members };
    const live = mine.filter((r) => r.status === 'pending' && r.expires_at > at());
    const direct = (g.settings.join ?? 'direct') === 'direct' && this.member(g.id, p_player, false)?.status !== 'removed';
    if (!direct && live.some((r) => r.group_id === g.id)) return { status: 'requested', group };
    if (members >= l.maxMembers) return { status: 'full' };
    if (!p_join) return { status: 'ok', group, direct };
    if (direct) {
      const status = this.join(g.id, p_player, null as any, 'link', l);
      if (status === 'joined') live.filter((r) => r.group_id === g.id).forEach((r) => Object.assign(r, { status: 'accepted', answered_at: at() }));
      return { status, group_id: g.id };
    }
    if (this.count(p_player, false) >= l.maxJoined) return { status: 'too_many_groups' };
    if (live.length >= l.pendingInvites) return { status: 'rate_limited' };
    mine.filter((r) => r.group_id === g.id && r.status === 'pending').forEach((r) => Object.assign(r, { status: 'canceled', answered_at: at() }));
    this.add('group_join_requests', { group_id: g.id, player_id: p_player, link_id: link.id, expires_at: at(-l.inviteDays * DAY) });
    this.log(g.id, 'requested', p_player);
    return { status: 'requested', group };
  }
  group_request_answer({ p_request, p_actor, p_accept, p_limits }: any) {
    const r = this.rows('group_join_requests').find((x) => x.id === p_request);
    if (!r) return { status: 'not_found' };
    const check = this.may(r.group_id, p_actor, 'link');
    if (check !== 'ok') return { status: check };
    const same = r.status === (p_accept ? 'accepted' : 'declined');
    if (r.expires_at <= at() || (r.status !== 'pending' && !same)) return { status: 'request_gone' };
    if (same) return { status: p_accept ? 'joined' : 'declined', group_id: r.group_id, again: true };
    const done = (status: string) => Object.assign(r, { status, answered_at: at(), answered_by: p_actor });
    if (!p_accept) { done('declined'); this.log(r.group_id, 'request_declined', p_actor, r.player_id); return { status: 'declined', group_id: r.group_id }; }
    if (this.refuses(r.group_id, r.player_id)) { done('canceled'); return { status: 'request_gone' }; }
    const result = this.join(r.group_id, r.player_id, p_actor, 'request', p_limits);
    if (result === 'joined' || result === 'already_member') { done('accepted'); return { status: 'joined', group_id: r.group_id }; }
    return { status: result === 'too_many_groups' ? 'not_allowed' : result };
  }

  // --- 46 ---------------------------------------------------------------------
  private hid(group: number, seq: number, player: number) { return this.rows('group_hidden_messages').some((h) => h.group_id === group && h.seq === seq && h.player_id === player); }
  private hates(player: number, other: any) { return this.rows('player_blocks').some((b) => b.blocker_id === player && b.blocked_id === other); }
  private message(group: number, seq: number) { return this.rows('group_messages').find((m) => m.group_id === group && m.seq === seq); }
  private sees(group: number, player: number, seq: number) {
    const me = this.member(group, player);
    const m = this.message(group, seq);
    return Boolean(me && m && seq > Math.max(me.from_seq, me.cleared_seq) && m.kind !== 'system' && m.created_at >= at(60 * DAY) && !this.hid(group, seq, player) && (me.role !== 'member' || !this.hates(player, m.sender_id)));
  }
  group_page({ p_group, p_player, p_since, p_before, p_until, p_limit, p_pinned }: any) {
    const me = this.member(p_group, p_player);
    if (!me) return [];
    const mine = (m: Row) => m.group_id === p_group && m.created_at >= p_since && m.seq > Math.max(me.from_seq, me.cleared_seq) && !this.hid(p_group, m.seq, p_player);
    return this.rows('group_messages').filter((m) => mine(m) && (p_before === null || m.seq < p_before) && (p_until === null || m.seq >= p_until)
      && (!p_pinned || (m.pinned_at && !m.deleted_at)) && (me.role !== 'member' || !this.hates(p_player, m.sender_id)))
      .sort((a, b) => b.seq - a.seq).slice(0, p_limit).map((m) => {
        const q = m.reply_seq && this.rows('group_messages').find((x) => x.seq === m.reply_seq && mine(x) && !x.deleted_at && !this.hates(p_player, x.sender_id));
        const all = this.rows('group_reactions').filter((r) => r.group_id === p_group && r.seq === m.seq && !this.hates(p_player, r.player_id));
        const reactions = [...new Set(all.map((r) => r.reaction))].map((n) => ({ n, count: all.filter((r) => r.reaction === n).length, mine: all.some((r) => r.reaction === n && r.player_id === p_player) }))
          .sort((a, b) => b.count - a.count || a.n - b.n);
        return { ...m, from_blocked: this.hates(p_player, m.sender_id), reactions: reactions.length ? reactions : null, quote_sender: q ? q.sender_id : null, quote_body: q ? q.body : null };
      });
  }
  group_send_reply({ p_reply_to, ...args }: any) {
    const result: any = this.group_send(args);
    if (result.status === 'sent' && p_reply_to < result.seq && this.sees(args.p_group, args.p_sender, p_reply_to) && !this.message(args.p_group, p_reply_to)!.deleted_at) this.message(args.p_group, result.seq)!.reply_seq = p_reply_to;
    return result;
  }
  group_react({ p_group, p_player, p_seq, p_reaction }: any) {
    const g = this.alive(p_group);
    if (!g || !this.member(p_group, p_player)) return { status: 'not_found' };
    if (g.suspended_at) return { status: 'suspended' };
    if (!this.sees(p_group, p_player, p_seq) || this.message(p_group, p_seq)!.deleted_at) return { status: 'no_message' };
    const old = this.rows('group_reactions').find((r) => r.group_id === p_group && r.seq === p_seq && r.player_id === p_player);
    if ((old?.reaction ?? 0) === p_reaction) return { status: 'ok', changed: false };
    if (old) this.remove('group_reactions', old);
    if (p_reaction) this.add('group_reactions', { group_id: p_group, seq: p_seq, player_id: p_player, reaction: p_reaction });
    return { status: 'ok', changed: true };
  }
  group_hide_message({ p_group, p_player, p_seq }: any) {
    if (!this.alive(p_group) || !this.member(p_group, p_player)) return { status: 'not_found' };
    if (!this.sees(p_group, p_player, p_seq)) return { status: 'no_message' };
    this.add('group_hidden_messages', { group_id: p_group, seq: p_seq, player_id: p_player });
    return { status: 'ok' };
  }
  group_delete_message({ p_group, p_actor, p_seq }: any) {
    const g = this.alive(p_group);
    const me = g && this.member(p_group, p_actor);
    if (!me) return { status: 'not_found' };
    if (g.suspended_at) return { status: 'suspended' };
    if (!this.sees(p_group, p_actor, p_seq)) return { status: 'no_message' };
    const m = this.message(p_group, p_seq)!;
    const other = m.sender_id !== p_actor;
    if (other && (me.role === 'member' || (me.role === 'admin' && !me.co_leader && (this.member(p_group, m.sender_id)?.role ?? 'member') !== 'member'))) return { status: 'forbidden' };
    if (!other && !m.deleted_at && me.role !== 'leader' && !me.co_leader && m.created_at < at(HOUR)) return { status: 'too_late' };
    if (m.deleted_at) return { status: 'ok', changed: false };
    this.add('group_deleted_texts', { group_id: p_group, seq: p_seq, body: m.body });
    Object.assign(m, { body: null, deleted_at: at(), deleted_by_admin: other, reply_seq: null, pinned_at: null });
    this.rows('group_reactions').filter((r) => r.group_id === p_group && r.seq === p_seq).forEach((r) => this.remove('group_reactions', r));
    if (other) this.log(p_group, 'message_delete', p_actor, m.sender_id);
    return { status: 'ok', changed: true, by_admin: other };
  }
  group_pin_message({ p_group, p_actor, p_seq, p_pinned, p_limits: l }: any) {
    const check = this.may(p_group, p_actor, 'staff');
    if (check !== 'ok') return { status: check };
    const m = this.message(p_group, p_seq);
    if (!this.sees(p_group, p_actor, p_seq) || m!.deleted_at) return { status: 'no_message' };
    if (Boolean(m!.pinned_at) === p_pinned) return { status: 'ok', changed: false };
    if (p_pinned && this.rows('group_messages').filter((x) => x.group_id === p_group && x.pinned_at && !x.deleted_at && x.created_at >= at(60 * DAY)).length >= l.maxPinned) return { status: 'pins_full' };
    if (p_pinned && this.did(p_actor, ['pin'], HOUR) >= l.changesPerHour) return { status: 'rate_limited' };
    m!.pinned_at = p_pinned ? at() : null;
    this.log(p_group, p_pinned ? 'pin' : 'unpin', p_actor, m!.sender_id);
    return { status: 'ok', changed: true };
  }

  // --- 49, the polls ------------------------------------------------------------
  private over(p: Row) { return Boolean(p.closed_at || (p.closes_at && p.closes_at <= at())); }
  private poll(group: number, seq: number) { const m = this.message(group, seq); return m && !m.deleted_at ? this.rows('group_polls').find((p) => p.group_id === group && p.seq === seq) : undefined; }
  group_poll_create({ p_group, p_player, p_client_id, p_body, p_options, p_multiple, p_duration, p_limits: l }: any) {
    if (!(p_options >= 2 && p_options <= 6) || !['hour', 'day', 'week', 'none'].includes(p_duration)) return { status: 'invalid' };
    const send = () => this.group_send({ p_group, p_sender: p_player, p_client_id, p_body, p_limits: l }) as any;
    const again = this.rows('group_messages').find((m) => m.sender_id === p_player && m.client_id === p_client_id);
    if (again) return again.kind === 'poll' ? send() : { status: 'invalid' };
    const check = this.may(p_group, p_player, 'staff');
    if (check !== 'ok') return { status: check };
    if (this.rows('group_polls').filter((p) => p.group_id === p_group && !this.over(p) && !this.message(p_group, p.seq)!.deleted_at && this.message(p_group, p.seq)!.created_at >= at(60 * DAY)).length >= l.openPolls) return { status: 'polls_full' };
    const result = send();
    if (result.status !== 'sent') return result;
    const life = ({ hour: HOUR, day: DAY, week: 7 * DAY } as Record<string, number>)[p_duration];
    const closes_at = life ? new Date(Date.parse(result.created_at) + life).toISOString() : null;
    this.message(p_group, result.seq)!.kind = 'poll';
    this.add('group_polls', { group_id: p_group, seq: result.seq, options: p_options, multiple: p_multiple, closes_at });
    this.log(p_group, 'poll', p_player);
    return { ...result, closes_at };
  }
  group_vote({ p_group, p_player, p_seq, p_choices }: any) {
    const g = this.alive(p_group);
    if (!g || !this.member(p_group, p_player)) return { status: 'not_found' };
    if (g.suspended_at) return { status: 'suspended' };
    const p = this.poll(p_group, p_seq);
    if (!p || !this.sees(p_group, p_player, p_seq)) return { status: 'no_message' };
    if (this.over(p)) return { status: 'closed' };
    if ((!p.multiple && p_choices.length > 1) || p_choices.some((c: number) => c > p.options)) return { status: 'invalid' };
    const mine = this.rows('group_poll_votes').filter((v) => v.group_id === p_group && v.seq === p_seq && v.player_id === p_player);
    const gone = mine.filter((v) => !p_choices.includes(v.choice));
    const added = p_choices.filter((c: number) => !mine.some((v) => v.choice === c));
    gone.forEach((v) => this.remove('group_poll_votes', v));
    added.forEach((choice: number) => this.add('group_poll_votes', { group_id: p_group, seq: p_seq, player_id: p_player, choice }));
    return { status: 'ok', changed: gone.length + added.length > 0 };
  }
  group_poll_close({ p_group, p_actor, p_seq }: any) {
    const g = this.alive(p_group);
    const me = g && this.member(p_group, p_actor);
    if (!me) return { status: 'not_found' };
    if (g.suspended_at) return { status: 'suspended' };
    const p = this.poll(p_group, p_seq);
    if (!p || !this.sees(p_group, p_actor, p_seq)) return { status: 'no_message' };
    const author = this.message(p_group, p_seq)!.sender_id;
    if (me.role === 'member' && author !== p_actor) return { status: 'forbidden' };
    if (this.over(p)) return { status: 'ok', changed: false };
    Object.assign(p, { closed_at: at(), closed_by: p_actor });
    this.log(p_group, 'poll_close', p_actor, author);
    return { status: 'ok', changed: true };
  }
  group_poll_results({ p_group, p_player, p_seqs }: any) {
    return p_seqs.filter((seq: number) => this.alive(p_group) && this.poll(p_group, seq) && this.sees(p_group, p_player, seq)).sort((a: number, b: number) => b - a).map((seq: number) => {
      const p = this.poll(p_group, seq)!;
      const votes = this.rows('group_poll_votes').filter((v) => v.group_id === p_group && v.seq === seq);
      return {
        seq, options: p.options, multiple: p.multiple, closes_at: p.closes_at, closed: this.over(p), voters: new Set(votes.map((v) => v.player_id)).size,
        counts: Array.from({ length: p.options }, (_, i) => votes.filter((v) => v.choice === i + 1).length), mine: votes.filter((v) => v.player_id === p_player).map((v) => v.choice).sort(),
      };
    });
  }

  // --- 51 -----------------------------------------------------------------------
  group_poll_make({ p_options, p_max, p_seconds, p_answer, ...rest }: any) {
    if (!(p_options >= 2 && p_options <= 6) || !(p_max >= 1 && p_max <= p_options) || (p_seconds !== null && !(p_seconds >= 5 && p_seconds <= 604_800))
      || (p_answer !== null && (!(p_answer >= 1 && p_answer <= p_options) || p_max !== 1))) return { status: 'invalid' };
    const result: any = this.group_poll_create({ ...rest, p_options, p_multiple: p_max > 1, p_duration: 'none' });
    if (result.status !== 'sent') return result;
    const closes_at = p_seconds === null ? null : new Date(Date.parse(result.created_at) + p_seconds * 1000).toISOString();
    Object.assign(this.poll(rest.p_group, result.seq)!, { max_choices: p_max, answer: p_answer, closes_at });
    return { ...result, closes_at };
  }
  group_poll_answer({ p_group, p_player, p_seq, p_choices }: any) {
    const p = this.poll(p_group, p_seq);
    if (p && this.sees(p_group, p_player, p_seq)) {
      if (p.max_choices !== null && p_choices.length > p.max_choices) return { status: 'invalid' };
      if (p.answer !== null) {
        if (p_choices.length !== 1) return { status: 'invalid' };
        if (this.message(p_group, p_seq)!.sender_id === p_player) return { status: 'own_quiz' };
        const mine = this.rows('group_poll_votes').find((v) => v.group_id === p_group && v.seq === p_seq && v.player_id === p_player);
        if (mine && mine.choice !== p_choices[0]) return { status: 'answered' };
      }
    }
    return this.group_vote({ p_group, p_player, p_seq, p_choices });
  }
  group_poll_stands(args: any) {
    return this.group_poll_results(args).map((r: any) => {
      const p = this.poll(args.p_group, r.seq)!;
      const shown = p.answer === null || r.closed || r.mine.length > 0 || this.message(args.p_group, r.seq)!.sender_id === args.p_player;
      return {
        seq: r.seq, max_choices: p.max_choices ?? (r.multiple ? r.options : 1), closes_at: r.closes_at, closed: r.closed, voters: r.voters,
        counts: shown ? r.counts : null, mine: r.mine, quiz: p.answer !== null, answer: shown ? p.answer : null,
      };
    });
  }

  // --- 49, the cards ------------------------------------------------------------
  private friends(a: number, b: number) { return this.rows('friendships').some((f) => f.status === 'ACCEPTED' && [`${a},${b}`, `${b},${a}`].includes(`${f.user_id},${f.friend_id}`)); }
  room_card_create({ p_host, p_room, p_recipient, p_group, p_client_id, p_limits: l }: any) {
    if ((p_recipient === null) === (p_group === null) || p_recipient === p_host) return { status: 'invalid' };
    if (p_group !== null && !(this.alive(p_group) && this.member(p_group, p_host))) return { status: 'not_found' };
    const again = this.rows('room_cards').find((c) => c.host_id === p_host && c.client_id === p_client_id);
    if (again) return again.room_id === p_room && again.recipient_id === p_recipient && again.group_id === p_group ? { status: 'duplicate', card_id: again.id, expires_at: again.expires_at } : { status: 'invalid' };
    if (p_group !== null && this.alive(p_group)!.suspended_at) return { status: 'suspended' };
    if (p_recipient !== null && (this.blocked(p_host, p_recipient) || !this.friends(p_host, p_recipient))) return { status: 'not_friends' };
    const room = this.rows('rooms').find((r) => r.id === p_room);
    const opened = Date.parse(room?.createdAt);
    if (!room || room.status !== 'WAITING' || opened + 10 * MIN <= Date.now()) return { status: 'room_ended' };
    if (room.player1Id !== p_host) return { status: 'not_host' };
    if (this.rows('room_cards').filter((c) => c.host_id === p_host && c.created_at > at(10 * MIN)).length >= l.cardsPer10Minutes) return { status: 'rate_limited' };
    const c = this.add('room_cards', { id: randomUUID(), room_id: p_room, host_id: p_host, recipient_id: p_recipient, group_id: p_group, client_id: p_client_id, created_at: at(), expires_at: new Date(Math.min(opened, Date.now()) + 10 * MIN).toISOString() });
    return { status: 'ok', card_id: c.id, expires_at: c.expires_at };
  }
  room_card_check({ p_card, p_player }: any): string {
    const c = this.rows('room_cards').find((x) => x.id === p_card);
    if (!c) return 'no_card';
    const g = c.group_id === null ? null : this.alive(c.group_id);
    if (c.group_id !== null ? !g || !this.member(c.group_id, p_player) : ![c.host_id, c.recipient_id].includes(p_player)) return 'no_card';
    const talks = this.rows('chat_members');
    const together = (a: number, b: number) => talks.filter((x) => x.player_id === a).flatMap((x) => { const y = talks.find((o) => o.conversation_id === x.conversation_id && o.player_id === b); return y ? [x, y] : []; });
    if (p_player !== c.host_id && (this.blocked(p_player, c.host_id) || (c.recipient_id !== null && together(c.host_id, c.recipient_id).some((x) => x.chat_blocked)))) return 'no_card';
    if (g?.suspended_at) return 'suspended';
    if (c.expires_at <= at() || (c.group_id !== null && !this.member(c.group_id, c.host_id))) return 'ended';
    const room = this.rows('rooms').find((r) => r.id === c.room_id);
    if (!room || room.status !== 'WAITING' || room.player1Id !== c.host_id) return 'ended';
    return p_player !== c.host_id && room.playersProgress?.__kicked?.includes(String(p_player)) ? 'kicked' : 'ok';
  }
  room_card_press({ p_card, p_player }: any) {
    const status = this.room_card_check({ p_card, p_player });
    if (status !== 'ok') return { status };
    const c = this.rows('room_cards').find((x) => x.id === p_card)!;
    const known = this.rows('room_card_invites').find((i) => i.card_id === p_card && i.player_id === p_player);
    if (known) known.pressed_at = at(); else if (p_player !== c.host_id) this.add('room_card_invites', { card_id: p_card, player_id: p_player, pressed_at: at() });
    return { status, room_id: c.room_id, host_id: c.host_id, group_id: c.group_id, expires_at: c.expires_at };
  }
  group_purge_polls_cards() { return this.purge('group_polls', (p) => Boolean(this.message(p.group_id, p.seq)?.deleted_at)) + this.purge('room_cards', (c) => c.expires_at < at(DAY)); }

  /** Of the private chat (SQL 39), only what a forwarded message needs: a friend, and a place for the message. */
  chat_send({ p_sender, p_recipient, p_client_id, p_body }: any) {
    const pair = [p_sender, p_recipient].sort().join();
    if (!this.rows('friendships').some((f) => f.status === 'ACCEPTED' && [Number(f.user_id), Number(f.friend_id)].sort().join() === pair)) return { status: 'not_friends' };
    let c = this.rows('chat_conversations').find((x) => x.pair === pair);
    if (!c) {
      c = this.add('chat_conversations', { pair, last_seq: 0 });
      for (const player_id of [p_sender, p_recipient]) this.add('chat_members', { conversation_id: c.id, player_id, cleared_seq: 0, read_seq: 0, delivered_seq: 0, chat_blocked: false, muted_until: null, open_until: null });
    }
    c.last_seq += 1;
    const m = this.add('chat_messages', { conversation_id: c.id, seq: c.last_seq, sender_id: p_sender, client_id: p_client_id, body: p_body, created_at: at(), hidden_for_sender: false, hidden_for_recipient: false, silent_blocked: false });
    return { status: 'sent', conversation_id: c.id, seq: m.seq, body: m.body, created_at: m.created_at };
  }

  // --- 47 ---------------------------------------------------------------------
  group_report({ p_reporter, p_group, p_kind, p_seq, p_target, p_reason, p_note, p_limits: l }: any) {
    const g = this.rows('groups').find((x) => x.id === p_group);
    const me = this.member(p_group, p_reporter, false);
    const since = at(72 * HOUR);
    if (!g || (g.deleted_at && g.deleted_at <= since) || !me || (me.status !== 'active' && me.ended_at <= since)) return { status: 'not_found' };
    const until = me.until_seq ?? g.last_seq;
    const readable = (m: Row) => m.group_id === p_group && m.seq > me.from_seq && m.seq <= until && m.kind !== 'system' && m.created_at >= at(60 * DAY);
    let reported: number | null = null; let body: string | null = null; let message: Row | undefined;
    if (p_kind === 'message') {
      message = this.rows('group_messages').find((m) => m.seq === p_seq && readable(m));
      if (!message) return { status: 'no_message' };
      if (message.sender_id === p_reporter) return { status: 'self' };
      reported = message.sender_id;
      body = message.deleted_at ? this.rows('group_deleted_texts').find((d) => d.group_id === p_group && d.seq === p_seq && d.deleted_at > since)?.body ?? null : message.body;
    } else if (p_kind === 'member') {
      if (p_target === p_reporter) return { status: 'self' };
      const other = this.member(p_group, p_target, false);
      if (!other || (other.ended_at && other.ended_at < me.joined_at) || (me.ended_at && other.joined_at > me.ended_at)) return { status: 'no_member' };
      reported = p_target;
    }
    const mine = this.rows('group_reports').filter((r) => r.reporter_id === p_reporter);
    if (mine.some((r) => r.group_id === p_group && r.kind === p_kind
      && (p_kind === 'message' ? r.seq === p_seq : r.reported_id === reported && (r.status === 'new' || r.created_at > at(DAY))))) return { status: 'repeated' };
    if (p_kind === 'message' && !body) return { status: 'evidence_gone' };
    if (mine.filter((r) => r.created_at > at(DAY)).length >= l.reportsPerDay) return { status: 'rate_limited' };
    const made = this.add('group_reports', {
      kind: p_kind, group_id: p_group, seq: p_seq, reporter_id: p_reporter, reported_id: reported, leader_id: this.rows('group_members').find((m) => m.group_id === p_group && m.role === 'leader')?.player_id ?? null,
      group_name: g.name, group_description: g.description, group_icon: g.icon, group_color: g.color, reason: p_reason, note: p_note,
    });
    if (message) {
      const copy = (m: Row, more: Row = {}) => this.add('group_report_messages', { report_id: made.id, seq: m.seq, sender_id: m.sender_id, body: m.body, sent_at: m.created_at, ...more });
      copy(message, { body, is_reported: true, was_deleted: Boolean(message.deleted_at) });
      const near = this.rows('group_messages').filter((m) => readable(m) && m.body).sort((a, b) => a.seq - b.seq);
      [...near.filter((m) => m.seq < p_seq).slice(-3), ...near.filter((m) => m.seq > p_seq).slice(0, 3)].forEach((m) => copy(m));
    }
    return { status: 'ok' };
  }
  private known(group: number) { return this.rows('group_reports').some((r) => r.group_id === group) ? this.alive(group) : undefined; }
  group_admin_suspend({ p_group, p_admin, p_suspended }: any) {
    const g = this.known(p_group);
    if (!g) return { status: 'not_found' };
    if (Boolean(g.suspended_at) === p_suspended) return { status: 'ok', changed: false };
    Object.assign(g, { suspended_at: p_suspended ? at() : null, suspended_by: p_suspended ? p_admin : null });
    this.log(p_group, p_suspended ? 'suspend' : 'resume', null);
    return { status: 'ok', changed: true };
  }
  group_admin_delete({ p_group }: any) {
    if (!this.known(p_group)) return { status: 'not_found' };
    this.close(p_group, null);
    return { status: 'ok' };
  }
  group_purge_reports() {
    const [half, year] = [at(183 * DAY), at(365 * DAY)];
    const reviewed = (id: string) => this.rows('group_reports').find((r) => r.id === id)?.reviewed_at;
    return this.purge('group_report_messages', (e) => reviewed(e.report_id) && reviewed(e.report_id) < half)
      + this.purge('group_reports', (r) => r.reviewed_at && r.reviewed_at < year) + this.purge('group_word_warnings', (w) => w.created_at < half);
  }
}
