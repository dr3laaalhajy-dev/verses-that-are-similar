/**
 * The founder's switch "إظهار التحدي الصوتي للاعبين" (`hideAudioChallenge`): visible by default,
 * founder only; when hidden the server refuses to start or record audio and the app has no way in.
 *   node --import tsx --experimental-test-module-mocks --test tests/audio-visibility.test.ts
 */
import { test, describe, mock, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

type Row = Record<string, any>;

class FakeDb {
  rows: Record<string, Row[]> = {
    admins: [],
    system_settings: [],
    rooms: [],
    players: [],
  };
  missingHideColumn = false;

  from(table: string) {
    return new FakeQuery(this, table);
  }
}

class FakeQuery {
  private filters: ((r: Row) => boolean)[] = [];
  private op: 'select' | 'upsert' | 'update' = 'select';
  private payload: any = null;
  private maxRows: number | null = null;
  private selfProxy: FakeQuery;

  constructor(private db: FakeDb, private table: string) {
    this.selfProxy = new Proxy(this, {
      get(target: any, prop) {
        if (prop in target) return target[prop];
        return () => target.selfProxy;
      },
    });
    return this.selfProxy;
  }

  select() { return this.selfProxy; }
  eq(col: string, val: any) {
    // A column, or a path inside one: "playersProgress->>__v"
    this.filters.push((r) => String(col.split(/->>?/).reduce((v: any, k) => v?.[k], r)) === String(val));
    return this.selfProxy;
  }
  in(col: string, vals: any[]) {
    const set = new Set((vals || []).map(String));
    this.filters.push((r) => set.has(String(r[col])));
    return this.selfProxy;
  }
  gte(col: string, val: any) {
    this.filters.push((r) => String(r[col] ?? '') >= String(val));
    return this.selfProxy;
  }
  lt(col: string, val: any) {
    this.filters.push((r) => String(r[col] ?? '') < String(val));
    return this.selfProxy;
  }
  order() { return this.selfProxy; }
  limit(n: number) { this.maxRows = n; return this.selfProxy; }
  upsert(payload: Row) {
    this.op = 'upsert';
    this.payload = payload;
    return this.selfProxy;
  }
  update(payload: Row) {
    this.op = 'update';
    this.payload = payload;
    return this.selfProxy;
  }

  private exec(): { data: Row[] | null; error: any } {
    const tableRows = this.db.rows[this.table] || (this.db.rows[this.table] = []);

    if (this.op === 'upsert' && this.table === 'system_settings') {
      if (this.db.missingHideColumn && 'hideGroupChallenge' in this.payload) {
        return { data: null, error: { code: '42703', message: 'column "hideGroupChallenge" does not exist' } };
      }
      const idx = tableRows.findIndex((r) => String(r.id) === String(this.payload.id));
      const merged = idx >= 0 ? { ...tableRows[idx], ...this.payload } : { ...this.payload };
      if (idx >= 0) tableRows[idx] = merged;
      else tableRows.push(merged);
      return { data: [merged], error: null };
    }

    if (this.op === 'update') {
      const updated: Row[] = [];
      for (const r of tableRows) {
        if (this.filters.every((f) => f(r))) {
          Object.assign(r, this.payload);
          updated.push({ ...r });
        }
      }
      return { data: updated, error: null };
    }

    const matched = tableRows.filter((r) => this.filters.every((f) => f(r))).map((r) => ({ ...r }));
    return { data: matched, error: null };
  }

  async maybeSingle() {
    const r = this.exec();
    return { data: r.data?.[0] ?? null, error: r.error };
  }

  async single() {
    const r = this.exec();
    return r.data?.[0]
      ? { data: r.data[0], error: null }
      : { data: null, error: r.error ?? { message: 'no rows' } };
  }

  then(resolve: any, reject: any) {
    return Promise.resolve().then(() => this.exec()).then(resolve, reject);
  }
}

let db = new FakeDb();
const proxyDb = {
  from: (t: string) => db.from(t),
  channel: () => ({ send: async () => ({}) }),
};

let jwtLib: typeof import('../api/_lib/jwt.ts');
let visibility: typeof import('../api/_lib/audioChallengeVisibility.ts');
let settings: any;
let duel: any;
let challenges: any;
let score: any;

before(async () => {
  const supaUrl = new URL('../api/_lib/supabaseAdmin.ts', import.meta.url).href;
  mock.module(supaUrl, { namedExports: { supabaseAdmin: proxyDb }, defaultExport: proxyDb });
  jwtLib = await import('../api/_lib/jwt.ts');
  visibility = await import('../api/_lib/audioChallengeVisibility.ts');
  settings = (await import('../api/settings.ts')).default;
  duel = (await import('../api/1v1.ts')).default;
  challenges = (await import('../api/challenges.ts')).default;
  score = (await import('../api/player-score.ts')).default;
});

const audioQ = { id: 1, type: 'STANDARD', keyword: 'ك', verses: [{ id: 'v1', surah: 'البقرة', text: 'ن' }] };
const completionQ = { id: 2, type: 'COMPLETION', keyword: 'ك', correctText: 'أ', options: [{ text: 'أ', isCorrect: true }] };

beforeEach(() => {
  db = new FakeDb();
  db.rows.admins.push(
    { id: 1, username: 'founder', name: 'Founder', role: 'FOUNDER', isSuperAdmin: true, canManageUsers: true, player_id: 1, revoked_at: null, token_version: 1 },
    { id: 2, username: 'cofounder', name: 'CoFounder', role: 'CO_FOUNDER', isSuperAdmin: false, canManageUsers: true, player_id: 2, revoked_at: null, token_version: 1 }
  );
  db.rows.system_settings.push({ id: 1, hideAudioChallenge: false });
  db.rows.players.push({ id: 10, name: 'Player 10', username: 'p10', points: 5, completedChallengeIds: [] });
  db.rows.challenges = [audioQ, completionQ];
  db.rows.rooms.push(room('audio', 'WAITING', 'STANDARD', [audioQ]), room('complete', 'WAITING', 'COMPLETION', [completionQ]));
});

const room = (id: string, status: string, gameMode: string, questions: Row[]): Row => ({
  id, code: id, name: id, status, gameMode, player1Id: 10, challengeIds: questions, questionCount: questions.length,
  playersProgress: { '10': { name: 'Player 10', progress: 0 } }, currentAnswers: {}, currentQuestionIndex: 0,
  transitionMode: 'SYNC', timePerQuestion: 0, createdAt: new Date().toISOString(),
});
const hide = () => { db.rows.system_settings[0].hideAudioChallenge = true; };

function mockRes() {
  return {
    statusCode: 200,
    body: undefined as any,
    headers: {} as Row,
    setHeader(k: string, v: string) { this.headers[k] = v; },
    status(c: number) { this.statusCode = c; return this; },
    json(b: any) { this.body = b; return this; },
    send(b: any) { this.body = b; return this; },
    end() { return this; },
  };
}

async function call(handler: any, method: string, query: Row, token: string | null, body: Row = {}) {
  const res = mockRes();
  const headers: Row = { 'x-vercel-forwarded-for': '203.0.113.9', ...(token ? { authorization: `Bearer ${token}` } : {}) };
  await handler({ method, query, body, headers } as any, res);
  return res;
}

const tok = (claims: Row) => jwtLib.signAdminToken(claims, '1h');
const act = (action: string, body: Row) => call(duel, 'POST', {}, null, { action, ...body });
const assertHidden = (r: any, what: string) => {
  assert.equal(r.statusCode, 403, what);
  assert.equal(r.body.code, 'AUDIO_CHALLENGE_HIDDEN', what);
  assert.equal(r.body.message, 'هذا التحدي غير متاح حالياً', what);
};
const assertNotHidden = (r: any, what: string) => assert.notEqual(r.body?.code, 'AUDIO_CHALLENGE_HIDDEN', what);

describe('the setting', () => {
  test('visible by default: no row, no column, or a failed read', async () => {
    assert.equal(await visibility.readHideAudioChallenge(proxyDb), false);
    db.rows.system_settings = [{ id: 1 }];
    assert.equal(await visibility.readHideAudioChallenge(proxyDb), false);
    db.rows.system_settings = [];
    assert.equal(await visibility.readHideAudioChallenge(proxyDb), false);
    assert.equal((await call(settings, 'GET', {}, null)).body.hideAudioChallenge, false);
    assert.equal(await visibility.readHideAudioChallenge({ from: () => { throw new Error('down'); } }), false);
  });

  test('only the founder can change it', async () => {
    const body = { hideAudioChallenge: true };
    assert.equal((await call(settings, 'POST', {}, null, body)).statusCode, 401);
    assert.equal((await call(settings, 'POST', {}, tok({ adminId: 2, role: 'CO_FOUNDER', tv: 1 }), body)).statusCode, 403);
    assert.equal(db.rows.system_settings[0].hideAudioChallenge, false);
    assert.equal((await call(settings, 'POST', {}, tok({ adminId: 1, role: 'FOUNDER', tv: 1 }), body)).statusCode, 200);
    assert.equal((await call(settings, 'GET', {}, null)).body.hideAudioChallenge, true);
  });

  test("the questions' types decide before the room's mode", () => {
    assert.equal(visibility.includesAudio('STANDARD', null, [completionQ]), false);
    assert.equal(visibility.includesAudio('MIXED', null, [completionQ, audioQ]), true);
    assert.equal(visibility.includesAudio('STANDARD', null, [1, 2]), true);
    assert.equal(visibility.includesAudio('MIXED', ['COMPLETION', 'AUDIO'], []), true);
    assert.equal(visibility.includesAudio('WHO_AM_I', null, []), false);
  });
});

describe('server', () => {
  test('visible: audio works as before', async () => {
    assert.equal((await call(challenges, 'GET', { type: 'STANDARD' }, null)).statusCode, 200);
    assert.equal((await act('start', { roomId: 'audio' })).body.status, 'PLAYING');
    const r = await call(score, 'POST', {}, null, { username: 'p10', points: 1, mode: 'audio', challengeId: 1 });
    assert.equal(r.statusCode, 200);
    assert.equal(db.rows.players[0].points, 6);
  });

  test('hidden: starting audio is refused, other challenges are not', async () => {
    hide();
    for (const type of ['STANDARD', 'AUDIO']) assertHidden(await call(challenges, 'GET', { type }, null), type);
    assert.equal((await call(challenges, 'GET', { type: 'COMPLETION' }, null)).statusCode, 200);

    const create = { player1Id: 10, questionCount: 1 };
    assertHidden(await act('create', { ...create, gameMode: 'STANDARD' }), 'create by mode');
    assertHidden(await act('create', { ...create, gameMode: 'MIXED', gameModes: ['COMPLETION', 'AUDIO'] }), 'create by modes');
    assertHidden(await act('create', { ...create, gameMode: 'MIXED', customChallenges: [completionQ, audioQ] }), 'create by questions');
    assertHidden(await act('create', { ...create, questionIds: [1] }), 'create by ids');

    assertHidden(await act('start', { roomId: 'audio' }), 'start');
    assert.equal(db.rows.rooms[0].status, 'WAITING');
    assert.equal((await act('start', { roomId: 'complete' })).body.status, 'PLAYING');

    assertHidden(await act('update-settings', { roomId: 'complete', updatePayload: { challengeIds: [audioQ] } }), 'settings');
    assertNotHidden(await act('update-settings', { roomId: 'complete', updatePayload: { challengeIds: [completionQ] } }), 'settings');
  });

  test('hidden: audio rooms are not listed', async () => {
    const ids = async () => (await call(duel, 'GET', { action: 'list-rooms' }, null)).body;
    const names = (b: any) => (Array.isArray(b) ? b : b.rooms).map((r: any) => r.id).sort();
    assert.deepEqual(names(await ids()), ['audio', 'complete']);
    hide();
    assert.deepEqual(names(await ids()), ['complete']);
  });

  test('hidden: a solo audio result is refused, with or without the mode; others are recorded', async () => {
    hide();
    assertHidden(await call(score, 'POST', {}, null, { username: 'p10', points: 1, mode: 'audio' }), 'mode');
    assertHidden(await call(score, 'POST', {}, null, { username: 'p10', points: 1, challengeId: 1 }), 'old app');
    assert.equal(db.rows.players[0].points, 5);
    // The surah challenge is built from STANDARD rows: it says its own mode.
    for (const body of [{ mode: 'surah', challengeId: 1 }, { mode: 'complete', challengeId: 2 }]) {
      assert.equal((await call(score, 'POST', {}, null, { username: 'p10', points: 1, ...body })).statusCode, 200);
    }
    assert.equal(db.rows.players[0].points, 7);
  });

  test('hidden during a room in play: the answer is accepted with no points and the room goes on', async () => {
    db.rows.rooms = [room('live', 'PLAYING', 'STANDARD', [audioQ, audioQ])];
    hide();
    const r = await act('submit-answer', { roomId: 'live', playerId: 10, questionIndex: 0, isCorrect: true, pointsEarned: 1 });
    assert.equal(r.statusCode, 200);
    const live = db.rows.rooms[0];
    assert.equal(live.currentQuestionIndex, 1, 'the room goes on to the next question');
    assert.equal(live.playersProgress['10'].answersCount, 1);
    assert.equal(live.playersProgress['10'].score, 0);
  });
});

describe('app (wiring)', () => {
  const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
  const ctx = read('src/contexts/AppContext.tsx');

  test('every way in follows the setting, visible by default', () => {
    assert.match(ctx, /hideAudioChallenge: !!parsed\.hideAudioChallenge,/);
    assert.match(ctx, /hideAudioChallenge: false, \/\/ Visible until/);
    assert.match(read('src/routes/AppRouter.tsx'), /hideAudio=\{app\.systemSettings\.hideAudioChallenge\}/);
    assert.match(read('src/components/SkillsMenu.tsx'), /allModes\.filter\(m => !m\.hidden\)/);
    assert.match(read('src/pages/GroupCreatePage.tsx'), /!systemSettings\.hideAudioChallenge && \(/);
    assert.match(read('src/pages/ChallengesHubPage.tsx'), /systemSettings\.hideAudioChallenge\s*\? 'إكمال/);
  });

  test('an open solo session closes with a message; a room in play keeps its question screen', () => {
    assert.match(ctx, /if \(!systemSettings\.hideAudioChallenge \|\| skillsType !== 'audio' \|\| room\?\.id\) return;/);
    assert.match(ctx, /data\?\.code === 'AUDIO_CHALLENGE_HIDDEN'/);
    assert.match(read('src/pages/ChallengeGamePage.tsx'), /skillsType === 'audio' && \(isMultiplayer \|\| !systemSettings\.hideAudioChallenge\)/);
  });

  test("the founder's switch says what it does", () => {
    assert.match(read('src/components/Admin/AdminDashboard.tsx'), /role="switch"\s*aria-checked=\{!localSettings\.hideAudioChallenge\}\s*aria-label="إظهار التحدي الصوتي للاعبين"/);
  });
});
