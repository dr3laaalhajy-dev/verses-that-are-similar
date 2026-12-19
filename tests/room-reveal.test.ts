/**
 * Between-questions SYNC Round Reveal (QUESTION -> REVEAL -> NEXT / completed):
 *   node --import tsx --experimental-test-module-mocks --test tests/room-reveal.test.ts
 */
import { describe, it, mock, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

type Row = Record<string, any>;
const clone = (x: any) => JSON.parse(JSON.stringify(x));

class Db {
  tables: Record<string, Row[]> = {};
  rows(t: string) { return (this.tables[t] ||= []); }
  from(t: string) { return new Q(this, t); }
}

class Q {
  f: ((r: Row) => boolean)[] = [];
  op: 'select' | 'insert' | 'update' = 'select';
  p: any;
  constructor(private db: Db, private t: string) {}
  select() { return this; }
  static val(r: Row, c: string) {
    const m = c.match(/^(\w+)->>?(\w+)$/);
    return m ? r[m[1]]?.[m[2]] : r[c];
  }
  eq(c: string, v: any) { this.f.push((r) => String(Q.val(r, c)) === String(v)); return this; }
  is(c: string, v: any) { this.f.push((r) => (Q.val(r, c) ?? null) === v); return this; }
  in(c: string, vs: any[]) { const s = (vs || []).map(String); this.f.push((r) => s.includes(String(r[c]))); return this; }
  ilike() { return this; }
  limit() { return this; }
  order() { return this; }
  or() { return this; }
  neq() { return this; }
  insert(p: any) { this.op = 'insert'; this.p = p; return this; }
  update(p: any) { this.op = 'update'; this.p = p; return this; }
  async run() {
    if (this.op === 'insert') {
      const rows = Array.isArray(this.p) ? this.p : [this.p];
      const inserted = rows.map((r, i) => ({
        id: r.id || `${this.t}-${this.db.rows(this.t).length + i + 1}`,
        created_at: new Date().toISOString(),
        ...clone(r),
      }));
      this.db.rows(this.t).push(...inserted);
      return { data: clone(inserted), error: null };
    }
    const m = this.db.rows(this.t).filter((r) => this.f.every((f) => f(r)));
    if (this.op === 'update') {
      m.forEach((r) => Object.assign(r, clone(this.p)));
    }
    return { data: clone(m), error: null };
  }
  async maybeSingle() { const r = await this.run(); return { data: r.data[0] ?? null, error: null }; }
  async single() { return this.maybeSingle(); }
  then(a: any, b: any) { return this.run().then(a, b); }
}

let db = new Db();
let broadcasts: { event: string; payload: any }[] = [];
const proxy = {
  from: (t: string) => db.from(t),
  channel: () => ({
    send: async (msg: any) => {
      broadcasts.push({ event: msg?.event, payload: msg?.payload });
      return {};
    },
  }),
};

let handler: any;
let RoundRevealCard: any;

before(async () => {
  mock.module(new URL('../api/_lib/supabaseAdmin.ts', import.meta.url).href, {
    namedExports: { supabaseAdmin: proxy },
    defaultExport: proxy,
  });
  mock.module(new URL('../api/_lib/groupChallengeVisibility.ts', import.meta.url).href, {
    namedExports: {
      GROUP_VISIBILITY_FALLBACK_ROW_ID: 8,
      readHideGroupChallenge: async () => false,
      writeHideGroupChallenge: async () => ({ ok: true }),
    },
  });
  const mod = await import('../api/1v1.ts');
  handler = mod.default;
  const ui = await import('../src/components/room/RoundRevealCard.tsx');
  RoundRevealCard = ui.RoundRevealCard;
});

beforeEach(() => {
  delete process.env.REQUIRE_PLAYER_TOKEN;
  broadcasts = [];
});

const call = async (body: any, method = 'POST') => {
  const res: any = {
    statusCode: 200,
    body: null,
    status(c: number) { this.statusCode = c; return this; },
    json(b: any) { this.body = b; return this; },
    setHeader() {},
  };
  const req: any = method === 'GET'
    ? { method, query: body, body: undefined, headers: {} }
    : { method, body, query: {}, headers: {} };
  const o = console.error, w = console.warn;
  console.error = console.warn = () => {};
  try {
    await handler(req, res);
  } finally {
    console.error = o;
    console.warn = w;
  }
  return res;
};

const seedRevealRoom = (extra: Row = {}) => {
  db = new Db();
  db.rows('players').push(
    { id: 1, name: 'أحمد', username: 'ahmad', points: 100, cups: 0, streak: 1 },
    { id: 2, name: 'سارة', username: 'sara', points: 100, cups: 0, streak: 1 },
    { id: 3, name: 'عمر', username: 'omar', points: 100, cups: 0, streak: 1 },
  );
  const challenges = [
    {
      id: 101,
      type: 'COMPLETION',
      verseText: 'قُلْ هُوَ اللَّهُ',
      correctText: 'أَحَدٌ',
      options: [
        { text: 'أَحَدٌ', isCorrect: true },
        { text: 'الصَّمَدُ', isCorrect: false },
        { text: 'الْوَاحِدُ', isCorrect: false },
        { text: 'الْحَكِيمُ', isCorrect: false },
      ],
      verses: [{ surah: 'الإخلاص', juz: 30, text: 'قُلْ هُوَ اللَّهُ أَحَدٌ' }],
    },
    {
      id: 102,
      type: 'SURAH',
      verseText: 'وَالْعَصْرِ إِنَّ الْإِنسَانَ لَفِي خُسْرٍ',
      surahAnswers: ['العصر'],
      verses: [{ surah: 'العصر', juz: 30, text: 'وَالْعَصْرِ إِنَّ الْإِنسَانَ لَفِي خُسْرٍ' }],
    },
  ];
  db.rows('challenges').push(...challenges);
  db.rows('rooms').push({
    id: 'rev-1',
    code: 'REV111',
    status: 'PLAYING',
    transitionMode: 'SYNC',
    gameMode: 'COMPLETION',
    player1Id: 1,
    questionCount: 2,
    currentQuestionIndex: 0,
    timePerQuestion: 20,
    questionStartTime: Date.now() - 2000,
    currentAnswers: {},
    challengeIds: [101, 102],
    playersProgress: {
      __roundState: { phase: 'QUESTION', questionIndex: 0 },
      '1': { name: 'أحمد', score: 0, basePoints: 0, bonusPoints: 0, isOnline: true },
      '2': { name: 'سارة', score: 0, basePoints: 0, bonusPoints: 0, isOnline: true },
    },
    ...extra,
  });
};

const room = () => db.rows('rooms')[0];

describe('SYNC Round Reveal state machine', () => {
  it('handleStart initializes __roundState on SYNC rooms and ignores ASYNC / WHO_AM_I', async () => {
    seedRevealRoom({
      status: 'WAITING',
      playersProgress: { '1': { name: 'أحمد', score: 0 }, '2': { name: 'سارة', score: 0 } },
    });
    const res = await call({ action: 'start', roomId: 'rev-1' });
    assert.equal(res.statusCode, 200);
    assert.equal(room().playersProgress.__roundState?.phase, 'QUESTION');
    assert.equal(room().playersProgress.__roundState?.questionIndex, 0);

    seedRevealRoom({
      status: 'WAITING',
      transitionMode: 'ASYNC',
      playersProgress: { '1': { name: 'أحمد', score: 0 } },
    });
    await call({ action: 'start', roomId: 'rev-1' });
    assert.equal(room().playersProgress.__roundState, undefined);
  });

  it('masks opponents verdicts during QUESTION (broadcast + poll), then scores once and reveals on all answers', async () => {
    seedRevealRoom();

    // Player 1 answers first correctly
    const r1 = await call({
      action: 'submit-answer',
      roomId: 'rev-1',
      playerId: 1,
      questionIndex: 0,
      answer: { optionText: 'أَحَدٌ' },
    });
    assert.equal(r1.statusCode, 200);
    assert.equal(room().currentQuestionIndex, 0);
    assert.equal(room().playersProgress.__roundState.phase, 'QUESTION');

    // Broadcast player_answered must not contain isCorrect / score
    const ansBroadcast = broadcasts.find((b) => b.event === 'player_answered');
    assert.ok(ansBroadcast);
    assert.equal(ansBroadcast.payload.isCorrect, undefined);
    assert.equal(ansBroadcast.payload.currentAnswers['1'].isCorrect, undefined);
    assert.equal(ansBroadcast.payload.currentAnswers['1'].answered, true);

    // Player 2 polling during QUESTION must NOT see Player 1's isCorrect
    const p2Poll = await call({ action: 'poll', roomId: 'rev-1', playerId: 2 }, 'GET');
    assert.equal(p2Poll.statusCode, 200);
    assert.equal(p2Poll.body.currentAnswers['1'].isCorrect, undefined);
    assert.equal(p2Poll.body.currentAnswers['1'].answered, true);

    // Player 2 answers wrong -> immediately enters REVEAL (stays on questionIndex 0!)
    const r2 = await call({
      action: 'submit-answer',
      roomId: 'rev-1',
      playerId: 2,
      questionIndex: 0,
      answer: { optionText: 'الصَّمَدُ' },
    });
    assert.equal(r2.statusCode, 200);
    assert.equal(room().status, 'PLAYING');
    assert.equal(room().currentQuestionIndex, 0);

    const rs = room().playersProgress.__roundState;
    assert.equal(rs.phase, 'REVEAL');
    assert.equal(rs.questionIndex, 0);
    assert.equal((rs.revealEndsAt || 0) - (rs.revealStartedAt || 0), 20_000);
    assert.equal(rs.correctSummary.correctText, 'أَحَدٌ');
    assert.equal(rs.results.length, 2);
    assert.equal(rs.results[0].id, 1);
    assert.equal(rs.results[0].status, 'correct');
    assert.equal(rs.results[0].earnedSpeedBonus, true);
    assert.equal(rs.results[0].questionPoints, 1);
    // Cumulative score stays basePoints + bonusPoints (not adding +1 speed bonus into displayed score yet)
    assert.equal(rs.results[0].totalScore, 1);
    assert.equal(rs.results[1].id, 2);
    assert.equal(rs.results[1].status, 'wrong');
    assert.equal(rs.results[1].totalScore, 0);

    assert.ok(broadcasts.some((b) => b.event === 'round_reveal'));

    // Freeze power-up and late answers are rejected during REVEAL
    const freezeRes = await call({ action: 'use-powerup', roomId: 'rev-1', playerId: 2, questionIndex: 0, type: 'freeze' });
    assert.equal(freezeRes.statusCode, 409);
    assert.equal(freezeRes.body.code, 'IN_REVEAL');

    const lateAns = await call({ action: 'submit-answer', roomId: 'rev-1', playerId: 2, questionIndex: 0, answer: { optionText: 'أَحَدٌ' } });
    assert.equal(lateAns.statusCode, 409);
    assert.equal(lateAns.body.reason, 'IN_REVEAL');
  });

  it('advances from REVEAL when all online active players click reveal-ready (excluding offline), without double-scoring', async () => {
    seedRevealRoom({
      playersProgress: {
        __roundState: { phase: 'QUESTION', questionIndex: 0 },
        '1': { name: 'أحمد', score: 0, basePoints: 0, bonusPoints: 0, isOnline: true },
        '2': { name: 'سارة', score: 0, basePoints: 0, bonusPoints: 0, isOnline: true },
        '3': { name: 'عمر', score: 0, basePoints: 0, bonusPoints: 0, isOnline: false, awaySince: Date.now() - 20_000 },
      },
    });
    // Player 1 answers in time, then timer expires -> poll enters REVEAL
    await call({ action: 'submit-answer', roomId: 'rev-1', playerId: 1, questionIndex: 0, answer: { optionText: 'أَحَدٌ' } });
    room().questionStartTime = Date.now() - 25_000;
    await call({ action: 'poll', roomId: 'rev-1', playerId: 1 }, 'GET');
    assert.equal(room().playersProgress.__roundState.phase, 'REVEAL');

    // Non-host cannot forceAdvance
    const badForce = await call({ action: 'reveal-ready', roomId: 'rev-1', playerId: 2, questionIndex: 0, forceAdvance: true });
    assert.equal(badForce.statusCode, 403);

    // Non-host marks ready -> stays in REVEAL (host not ready yet)
    const rReady2 = await call({ action: 'reveal-ready', roomId: 'rev-1', playerId: 2, questionIndex: 0 });
    assert.equal(rReady2.statusCode, 200);
    assert.equal(room().playersProgress.__roundState.phase, 'REVEAL');
    assert.deepEqual(room().playersProgress.__roundState.readyIds, ['2']);

    // Host marks ready -> all ONLINE active players (1 & 2, excluding offline 3) are ready -> advances to Q1!
    const rReady1 = await call({ action: 'reveal-ready', roomId: 'rev-1', playerId: 1, questionIndex: 0 });
    assert.equal(rReady1.statusCode, 200);
    assert.equal(room().currentQuestionIndex, 1);
    assert.equal(room().playersProgress.__roundState.phase, 'QUESTION');
    assert.equal(room().playersProgress.__roundState.questionIndex, 1);
    // Crucial: score must NOT be doubled on transition out of REVEAL
    assert.equal(room().playersProgress['1'].correctCount, 1);
    assert.equal(room().playersProgress['1'].score, 1);
  });

  it('Host forceAdvance works immediately, and 10s timer expiry in poll advances out of REVEAL', async () => {
    seedRevealRoom();
    await call({ action: 'submit-answer', roomId: 'rev-1', playerId: 1, questionIndex: 0, answer: { optionText: 'أَحَدٌ' } });
    await call({ action: 'submit-answer', roomId: 'rev-1', playerId: 2, questionIndex: 0, answer: { optionText: 'أَحَدٌ' } });
    assert.equal(room().playersProgress.__roundState.phase, 'REVEAL');

    // Host clicks forceAdvance
    await call({ action: 'reveal-ready', roomId: 'rev-1', playerId: 1, questionIndex: 0, forceAdvance: true });
    assert.equal(room().currentQuestionIndex, 1);
    assert.equal(room().playersProgress.__roundState.phase, 'QUESTION');

    // Last question (Q1, SURAH): all answer -> enters REVEAL FIRST (not completed!)
    await call({ action: 'submit-answer', roomId: 'rev-1', playerId: 1, questionIndex: 1, answer: { surahs: ['العصر'] } });
    await call({ action: 'submit-answer', roomId: 'rev-1', playerId: 2, questionIndex: 1, answer: { surahs: ['الفلق'] } });
    assert.equal(room().status, 'PLAYING');
    assert.equal(room().playersProgress.__roundState.phase, 'REVEAL');
    assert.deepEqual(room().playersProgress.__roundState.correctSummary.surahs, ['العصر']);

    // Non-host end-room during REVEAL before 10s -> 409 TOO_EARLY
    const earlyEnd = await call({ action: 'end-room', roomId: 'rev-1', playerId: 2 });
    assert.equal(earlyEnd.statusCode, 409);
    assert.equal(room().status, 'PLAYING');

    // 10 seconds elapse -> poll transitions REVEAL -> completed
    room().playersProgress.__roundState.revealEndsAt = Date.now() - 500;
    await call({ action: 'poll', roomId: 'rev-1', playerId: 2 }, 'GET');
    assert.equal(room().status, 'completed');
    assert.equal(room().playersProgress.__roundState, undefined);
    assert.equal(room().playersProgress['1'].correctCount, 2);
    assert.equal(room().playersProgress['1'].score, 2);
  });
});

describe('RoundRevealCard UI renders Arabic round reveal safely', () => {
  it('renders correct answer, speed badge, cumulative total, and host vs guest controls', () => {
    const html = renderToStaticMarkup(
      React.createElement(RoundRevealCard, {
        roundState: {
          phase: 'REVEAL',
          questionIndex: 0,
          revealEndsAt: Date.now() + 8000,
          readyIds: ['2'],
          correctSummary: {
            kind: 'choice',
            prompt: 'قُلْ هُوَ اللَّهُ',
            correctText: 'أَحَدٌ',
            metaText: 'سورة الإخلاص • الجزء 30',
          },
          results: [
            {
              id: 1,
              name: 'أحمد',
              status: 'correct',
              isCorrect: true,
              questionPoints: 1,
              basePoints: 1,
              bonusPoints: 0,
              earnedSpeedBonus: true,
              totalScore: 1,
              isOnline: true,
            },
            {
              id: 2,
              name: 'سارة',
              status: 'wrong',
              isCorrect: false,
              questionPoints: 0,
              basePoints: 0,
              bonusPoints: 0,
              earnedSpeedBonus: false,
              totalScore: 0,
              isOnline: true,
            },
          ],
        },
        currentUserId: 1,
        playerName: 'أحمد',
        playerUsername: 'ahmad',
        isHost: true,
        isLastQuestion: false,
        participants: [{ id: 1, name: 'أحمد' }, { id: 2, name: 'سارة' }],
        playersProgress: {},
        revealSecondsLeft: 8,
        isSubmittingReady: false,
        onReadyClick: () => {},
        onHostAdvanceClick: () => {},
      })
    );
    assert.match(html, /الإجابة الصحيحة/);
    assert.match(html, /أَحَدٌ/);
    assert.match(html, /الأسرع/);
    assert.match(html, /المجموع: 1/);
    assert.match(html, /الانتقال للسؤال التالي الآن/);
    assert.match(html, /rounded-\[18px\]/);
    assert.match(html, /data-rank="1"/);
    assert.doesNotMatch(html, /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}]/u);

    const guestHtml = renderToStaticMarkup(
      React.createElement(RoundRevealCard, {
        roundState: {
          phase: 'REVEAL',
          questionIndex: 1,
          revealEndsAt: Date.now() + 8000,
          readyIds: [],
          correctSummary: { kind: 'surah', prompt: 'وَالْعَصْرِ', surahs: ['العصر'] },
          results: [],
        },
        currentUserId: 2,
        playerName: 'سارة',
        playerUsername: 'sara',
        isHost: false,
        isLastQuestion: true,
        participants: [],
        playersProgress: {},
        revealSecondsLeft: 6,
        isSubmittingReady: false,
        onReadyClick: () => {},
        onHostAdvanceClick: () => {},
      })
    );
    assert.match(guestHtml, /سورة العصر/);
    assert.match(guestHtml, /جاهز لعرض النتائج النهائية/);
  });
});
