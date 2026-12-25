/**
 * A database in memory for tests/groups.test.ts. Its group_* functions follow supabase/hotfix/43-groups-core.sql
 * in plain JavaScript. The same tests can run against a real Postgres that holds the SQL files: GROUPS_TEST_DB is
 * the path of a module whose openGroupsDb() gives another GroupsDb. Nothing in the project needs it.
 */
export type Row = Record<string, any>;
export interface GroupsDb {
  client: any;
  all(table: string): Promise<Row[]>;
  put(table: string, row: Row): Promise<void>;
  set(table: string, match: Row, patch: Row): Promise<void>;
  /** 43 has not run: its tables and functions are not there. */
  without43(): Promise<void>;
}

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const at = (ms = 0) => new Date(Date.now() - ms).toISOString();
const SEALED = /^v[0-9]{1,3}:[A-Za-z0-9_-]{16}:[A-Za-z0-9_-]{22}:[A-Za-z0-9_-]+$/;
const TABLES = ['groups', 'group_members', 'group_messages', 'group_deleted_texts', 'group_invites', 'group_player_settings', 'group_events'];
const DEFAULTS: Record<string, () => Row> = {
  groups: () => ({ description: '', last_seq: 0, last_message_at: at(), live_key: key(), settings: {}, suspended_at: null, deleted_at: null, created_at: at() }),
  group_members: () => ({
    role: 'member', status: 'active', joined_at: at(), role_since: at(), from_seq: 0, until_seq: null, ended_at: null, read_seq: 0, cleared_seq: 0,
    write_muted_until: null, muted_until: null, open_until: null, notified_at: null, pinned: false, hidden: false,
  }),
  group_messages: () => ({
    kind: 'text', sender_id: null, client_id: null, body: null, event: null, actor_id: null, target_id: null, reply_seq: null, deleted_at: null, created_at: at(),
  }),
  group_invites: () => ({ status: 'pending', created_at: at(), answered_at: null }),
  group_events: () => ({ group_id: null, actor_id: null, target_id: null, created_at: at() }),
  group_deleted_texts: () => ({ deleted_at: at() }),
};
let keys = 0;
const key = () => (keys += 1).toString(16).padStart(64, '0');

class Query {
  private filters: ((r: Row) => boolean)[] = [];
  private op = 'select'; private payload: any; private max = Infinity; private sort: [string, number] | null = null; private conflict = '';
  constructor(private db: FakeGroupsDb, private table: string) {}
  private on(f: (r: Row) => boolean) { this.filters.push(f); return this; }
  select() { return this; }
  insert(p: any) { this.op = 'insert'; this.payload = p; return this; }
  update(p: any) { this.op = 'update'; this.payload = p; return this; }
  delete() { this.op = 'delete'; return this; }
  upsert(p: any, o: { onConflict: string }) { this.op = 'upsert'; this.payload = p; this.conflict = o.onConflict; return this; }
  eq(c: string, v: any) { return this.on((r) => String(r[c]) === String(v)); }
  neq(c: string, v: any) { return this.on((r) => String(r[c]) !== String(v)); }
  is(c: string, v: any) { return this.on((r) => (r[c] ?? null) === v); }
  not(c: string, _op: string, v: any) { return this.on((r) => (r[c] ?? null) !== v); }
  in(c: string, v: any[]) { return this.on((r) => v.map(String).includes(String(r[c]))); }
  gt(c: string, v: any) { return this.on((r) => r[c] != null && r[c] > v); }
  gte(c: string, v: any) { return this.on((r) => r[c] != null && r[c] >= v); }
  lt(c: string, v: any) { return this.on((r) => r[c] != null && r[c] < v); }
  lte(c: string, v: any) { return this.on((r) => r[c] != null && r[c] <= v); }
  or(text: string) {
    const ids = /^sender_id\.is\.null,sender_id\.not\.in\.\(([\d,]+)\)$/.exec(text)![1].split(',');
    return this.on((r) => r.sender_id === null || !ids.includes(String(r.sender_id)));
  }
  order(c: string, o?: any) { this.sort = [c, o?.ascending === false ? -1 : 1]; return this; }
  limit(n: number) { this.max = n; return this; }
  private run(): { data: any; error: any } {
    if (this.db.missing && TABLES.includes(this.table)) return { data: null, error: { code: 'PGRST205' } };
    const rows = this.db.rows(this.table);
    if (this.op === 'upsert') {
      const same = rows.find((r) => String(r[this.conflict]) === String(this.payload[this.conflict]));
      if (same) { Object.assign(same, this.payload); return { data: null, error: null }; }
    }
    if (this.op === 'insert' || this.op === 'upsert') return { data: [structuredClone(this.db.add(this.table, this.payload))], error: null };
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
  private ids = 0;
  client = {
    from: (t: string) => new Query(this, t),
    rpc: async (name: string, args: any) => {
      if (this.missing || typeof (this as any)[name] !== 'function') return { data: null, error: { code: 'PGRST202' } };
      return { data: structuredClone((this as any)[name](args) ?? null), error: null };
    },
  };
  rows(t: string) { return (this.tables[t] ??= []); }
  add(t: string, row: Row): Row {
    const made = { ...(['groups', 'group_invites', 'group_events'].includes(t) || row.id === undefined ? { id: (this.ids += 1) } : {}), ...DEFAULTS[t]?.(), ...row };
    this.rows(t).push(made);
    return made;
  }
  /** With the cascades of 43. */
  remove(t: string, row: Row) {
    this.tables[t] = this.rows(t).filter((r) => r !== row);
    const cascade = (table: string, column: string, id: any) => this.rows(table).filter((r) => r[column] === id).forEach((r) => this.remove(table, r));
    const forget = (table: string, column: string, id: any) => this.rows(table).forEach((r) => { if (r[column] === id) r[column] = null; });
    if (t === 'groups') { for (const x of ['group_members', 'group_messages', 'group_deleted_texts', 'group_invites']) cascade(x, 'group_id', row.id); forget('group_events', 'group_id', row.id); }
    if (t === 'players') {
      for (const x of ['group_members', 'group_invites', 'group_player_settings']) cascade(x, 'player_id', row.id);
      cascade('group_messages', 'sender_id', row.id); cascade('group_invites', 'inviter_id', row.id); forget('groups', 'created_by', row.id);
      for (const x of ['group_messages', 'group_events']) { forget(x, 'actor_id', row.id); forget(x, 'target_id', row.id); }
    }
  }
  async all(t: string) { return structuredClone(this.rows(t)); }
  async put(t: string, row: Row) { this.add(t, row); }
  async set(t: string, match: Row, patch: Row) {
    this.rows(t).filter((r) => Object.entries(match).every(([k, v]) => String(r[k]) === String(v))).forEach((r) => Object.assign(r, patch));
  }
  async without43() { this.missing = true; }

  // --- 43 ---------------------------------------------------------------------
  private alive(id: number) { return this.rows('groups').find((g) => g.id === id && !g.deleted_at); }
  private member(g: number, p: number, active = true) { return this.rows('group_members').find((m) => m.group_id === g && m.player_id === p && (!active || m.status === 'active')); }
  private active(g: number) { return this.rows('group_members').filter((m) => m.group_id === g && m.status === 'active'); }
  private blocked(a: number, b: number) { return this.rows('player_blocks').some((x) => (x.blocker_id === a && x.blocked_id === b) || (x.blocker_id === b && x.blocked_id === a)); }
  private ok(p: number) { return this.rows('players').some((x) => x.id === p && !x.isBlocked && !x.scheduledDeleteAt); }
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
  private promote(group: number, actor: number | null): number | null {
    const rank = (m: Row) => [this.ok(m.player_id) ? 0 : 1, m.role === 'admin' ? 0 : 1, m.role === 'admin' ? m.role_since : m.joined_at, m.player_id];
    const [next] = this.active(group).sort((a, b) => { const [x, y] = [rank(a), rank(b)]; const i = x.findIndex((v, n) => v !== y[n]); return i < 0 ? 0 : x[i] < y[i] ? -1 : 1; });
    if (!next) { this.close(group, actor); return null; }
    Object.assign(next, { role: 'leader', role_since: at() });
    this.note(group, 'leader', null, next.player_id);
    this.log(group, 'leader', actor, next.player_id);
    return next.player_id;
  }
  private checkAdd(group: number, actor: number, target: number): string {
    const g = this.alive(group);
    const a = g && this.member(group, actor);
    if (!a) return 'not_found';
    if (g.suspended_at) return 'suspended';
    if (a.role === 'member' && g.settings.add !== 'all') return 'forbidden';
    if (this.member(group, target, false)?.status === 'banned' || !this.ok(target)) return 'not_allowed';
    const pair = (f: Row) => [String(f.user_id), String(f.friend_id)].sort().join() === [String(actor), String(target)].sort().join();
    if (!this.rows('friendships').some((f) => f.status === 'ACCEPTED' && pair(f))) return 'not_allowed';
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
    const who = this.rows('group_player_settings').find((s) => s.player_id === p_target)?.who_can_add ?? 'ask';
    if (who === 'nobody') return { status: 'not_allowed' };
    if (this.active(p_group).length >= l.maxMembers) return { status: 'full' };
    const sent = this.rows('group_events').filter((e) => e.actor_id === p_actor && ['invited', 'add'].includes(e.kind) && e.created_at > at(DAY));
    const refusers = new Set(this.rows('group_invites').filter((i) => i.inviter_id === p_actor && i.status === 'declined' && i.answered_at > at(DAY)).map((i) => i.player_id));
    if (sent.length >= l.invitesPerDay || sent.filter((e) => e.target_id === p_target).length >= l.invitesPerTarget || refusers.size >= l.declinersPerDay) return { status: 'rate_limited' };
    const here = (i: Row) => i.group_id === p_group && i.player_id === p_target;
    if (who === 'friends' && !past) {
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
    if (p_how !== 'left' && a.role === 'admin' && t.role !== 'member') return { status: 'forbidden' };
    const { status, role } = t;
    Object.assign(t, { status: p_how, role: 'member', ended_at: t.ended_at ?? at(), until_seq: t.until_seq ?? g.last_seq, open_until: null });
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
    Object.assign(t, { role: 'leader', role_since: at() });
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
}
