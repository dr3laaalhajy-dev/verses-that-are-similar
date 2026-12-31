/**
 * "بلّغ عن خطأ في السؤال".
 *  - api/_lib/questionReports.ts through api/friends.ts (report-question) and api/admin.ts
 *    (question-reports)
 *  - src/lib/questionReports.ts: which questions of a finished game are listed
 *  - where the icon is, the sheet, the dashboard tab and its link to the edit screens; SQL 22
 * Fully offline (in-memory fake DB):
 *   node --import tsx --experimental-test-module-mocks --test tests/question-reports.test.ts
 */
import { test, mock, before, beforeEach, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  NO_SHOWN_QUESTIONS, questionOptionLabel, recordShown, reportQuestion, reportableChallenges, reportableShown,
  reportableWhoAmI, shownSession, staticPlace,
} from '../src/lib/questionReports.ts';
import { cleanLine, cleanQuestionId, cutText, questionPlace } from '../api/_lib/questionReportRules.ts';
import { getAvailableSurahChallenges } from '../src/services/JuzRepository.ts';
import { generateCompletionChallenges, generateSurahChallenges } from '../src/services/challengeGenerator.ts';
import { getTargetedIslamicQuestions } from '../src/utils/islamicChallengeHelper.ts';
import { quranData } from '../src/services/QuranRepository.ts';
import { islamicCategoriesData } from '../src/data/islamicCategories/index.ts';
import { reportablePlayers } from '../src/lib/playerBlocks.ts';
import { QuestionReportButton, QuestionReportForm, ReportSteps } from '../src/components/challenge/QuestionReport.tsx';
import { QuestionReportCard } from '../src/components/Admin/QuestionReportsPanel.tsx';
import { resolveActivityNavigationTarget } from '../src/lib/adminActivityNavigation.ts';
import { defaultChallenges } from '../src/data/defaultChallenges.ts';

type Row = Record<string, any>;
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const WHO_ID = '11111111-1111-4111-8111-111111111111';
const MISSING_REPORT = '33333333-3333-4333-8333-333333333333';

class FakeDb {
  tables: Record<string, Row[]> = {};
  failing = new Set<string>();
  seq = 0;
  from(t: string) { return new Query(this, t); }
  rows(t: string) { return (this.tables[t] ||= []); }
}
class Query {
  private filters: ((r: Row) => boolean)[] = [];
  private op: 'select' | 'update' | 'insert' = 'select';
  private payload: any = null;
  private max = Infinity;
  private head = false;
  private sort: string | null = null;
  constructor(private db: FakeDb, private table: string) {}
  select(_c?: string, o?: any) { if (o?.head) this.head = true; return this; }
  eq(c: string, v: any) { this.filters.push((r) => String(r[c]) === String(v)); return this; }
  neq(c: string, v: any) { this.filters.push((r) => String(r[c]) !== String(v)); return this; }
  is(c: string, v: any) { this.filters.push((r) => (r[c] ?? null) === v); return this; }
  gte(c: string, v: any) { this.filters.push((r) => String(r[c]) >= String(v)); return this; }
  in(c: string, vs: any[]) { const s = vs.map(String); this.filters.push((r) => s.includes(String(r[c]))); return this; }
  order(c: string) { this.sort = c; return this; }
  limit(n: number) { this.max = n; return this; }
  update(d: any) { this.op = 'update'; this.payload = d; return this; }
  insert(d: any) { this.op = 'insert'; this.payload = d; return this; }
  private run(): { data: any; error: any; count?: number } {
    if (this.db.failing.has(this.table)) return { data: null, error: { code: '42P01', message: 'relation "secret_name" does not exist' } };
    const all = this.db.rows(this.table);
    if (this.op === 'insert') {
      const n = ++this.db.seq;
      const row = this.table === 'question_reports'
        ? { id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`, status: 'new', created_at: new Date().toISOString(), reviewed_at: null, reviewed_by: null, ...this.payload }
        : { id: `row-${n}`, revoked_at: null, ...this.payload };
      all.push(row);
      return { data: [{ ...row }], error: null };
    }
    let matched = all.filter((r) => this.filters.every((f) => f(r)));
    const count = matched.length;
    if (this.sort) matched = [...matched].sort((a, b) => String(b[this.sort!]).localeCompare(String(a[this.sort!])));
    matched = matched.slice(0, this.max);
    if (this.op === 'update') matched.forEach((r) => Object.assign(r, this.payload));
    return { data: this.head ? null : matched.map((r) => ({ ...r })), error: null, count };
  }
  async maybeSingle() { const r = this.run(); return { data: r.data?.[0] ?? null, error: r.error }; }
  async single() { const r = this.run(); return r.data?.[0] ? { data: r.data[0], error: null } : { data: null, error: r.error ?? { message: 'no rows' } }; }
  then(resolve: any, reject: any) { return Promise.resolve(this.run()).then(resolve, reject); }
}

let db = new FakeDb();
const proxyDb = { from: (t: string) => db.from(t), rpc: async () => ({ data: null, error: null }) };
let S: typeof import('../api/_lib/playerSession.ts');
let jwtLib: typeof import('../api/_lib/jwt.ts');
let friendsHandler: any;
let adminHandler: any;

before(async () => {
  mock.module(new URL('../api/_lib/supabaseAdmin.ts', import.meta.url).href, { namedExports: { supabaseAdmin: proxyDb }, defaultExport: proxyDb });
  mock.module(new URL('../api/_lib/uniquePlayerId.ts', import.meta.url).href, { namedExports: { getOrGenerateUniquePlayerId: async () => 'MT-TEST' } });
  S = await import('../api/_lib/playerSession.ts');
  jwtLib = await import('../api/_lib/jwt.ts');
  friendsHandler = (await import('../api/friends.ts')).default;
  adminHandler = (await import('../api/admin.ts')).default;
});

beforeEach(() => {
  db = new FakeDb();
  db.rows('players').push(
    { id: 1, name: 'Alice', username: 'alice', isBlocked: false, password: 'secret-hash' },
    { id: 2, name: 'Bob', username: 'bob', isBlocked: false, password: 'secret-hash' },
    { id: 3, name: 'Carol', username: 'carol', isBlocked: false, password: 'secret-hash' },
  );
  db.rows('admins').push(
    { id: 1, username: 'founder', name: 'F', role: 'FOUNDER', player_id: 1, revoked_at: null, token_version: 0 },
    { id: 2, username: 'player-3', name: 'A', role: 'ADMIN', player_id: 3, revoked_at: null, token_version: 0 },
  );
  for (let id = 1; id <= 30; id++) {
    db.rows('challenges').push({ id, keyword: `نص السؤال ${id}`, type: 'STANDARD', verses: [{ id: 'v1', number: 5, surah: 'البقرة', text: 'آية' }] });
  }
  db.rows('who_am_i_questions').push({ id: WHO_ID, category: 'الصحابة', hint_1: 'تلميح أول', hint_2: 'تلميح ثان', answer: 'الاسم' });
});

const tokenFor = async (id: number) => (await S.issuePlayerSession(id, { db: proxyDb as any, maxActiveSessions: 5 })).token;
const adminToken = (adminId: number, role: string) => jwtLib.signAdminToken({ adminId, role, tv: 0 } as any, '1h');
let logged: string[] = [];
async function call(handler: any, opts: { method?: string; body?: any; query?: any; token?: string | null }) {
  const res = {
    statusCode: 200, body: undefined as any,
    setHeader() {}, status(c: number) { this.statusCode = c; return this; },
    json(b: any) { this.body = b; return this; }, send(b: any) { this.body = b; return this; }, end() { return this; },
  };
  const headers: Record<string, string> = { 'x-vercel-forwarded-for': '203.0.113.9' };
  if (opts.token) headers.authorization = `Bearer ${opts.token}`;
  const kept = { error: console.error, warn: console.warn, log: console.log };
  logged = [];
  console.error = console.warn = console.log = (...a: any[]) => { logged.push(a.map(String).join(' ')); };
  try {
    await handler({ method: opts.method ?? 'POST', body: opts.body, query: opts.query ?? {}, headers } as any, res);
  } finally { Object.assign(console, kept); }
  return res;
}
const report = (token: string | null, body: Row = {}, method = 'POST') =>
  call(friendsHandler, { method, query: { action: 'report-question' }, token, body: { action: 'report-question', source: 'challenges', questionId: '1', reason: 'spelling', ...body } });
const admin = (token: string | null, opts: Row = {}) =>
  call(adminHandler, { method: opts.method ?? 'GET', token, body: opts.body, query: { action: 'question-reports', ...(opts.query || {}) } });

describe('a report hidden by the founder', () => {
  test('no other admin sees it, counts it or answers it; the founder has it marked', async () => {
    await report(await tokenFor(1)); await report(await tokenFor(1), { questionId: '2' });
    const [first, second] = db.rows('question_reports');
    db.rows('admins').push({ id: 3, username: 'co', name: 'C', role: 'CO_FOUNDER', player_id: 2, revoked_at: null, token_version: 0, permissions: { question_reports: ['view', 'handle'] } });
    const hide = (token: string) => admin(token, { method: 'POST', body: { op: 'report-hide', reportId: first.id, hidden: true } });
    // The role is read from the row, not from the token
    for (const [id, role] of [[2, 'ADMIN'], [3, 'CO_FOUNDER'], [3, 'FOUNDER']] as const) assert.equal((await hide(adminToken(id, role))).statusCode, 403, role);
    assert.equal((await hide(adminToken(1, 'FOUNDER'))).statusCode, 200);
    for (const [id, role] of [[2, 'ADMIN'], [3, 'CO_FOUNDER']] as const) {
      const seen = (await admin(adminToken(id, role))).body;
      assert.deepEqual([seen.reports.map((r: Row) => r.id), seen.newCount], [[second.id], 1]);
      assert.equal((await admin(adminToken(id, role), { method: 'POST', body: { reportId: first.id, status: 'reviewed' } })).statusCode, 404);
    }
    const mine = (await admin(adminToken(1, 'FOUNDER'))).body;
    assert.deepEqual([mine.newCount, mine.reports.find((r: Row) => r.id === first.id).hidden], [2, true]);
    assert.equal(db.rows('question_reports').length, 2, 'nothing is deleted'); assert.equal(first.status, 'new');
    // The home page of the statistics
    const stats = async (id: number, role: string) => (await call(adminHandler, { method: 'GET', token: adminToken(id, role), query: { action: 'stats' } })).body;
    assert.deepEqual([(await stats(2, 'ADMIN')).openReports.questions, (await stats(1, 'FOUNDER')).openReports.questions], [1, 2]);
    // Nobody deletes a report
    assert.equal((await admin(adminToken(1, 'FOUNDER'), { method: 'POST', body: { op: 'report-delete', reportId: first.id } })).statusCode, 400);
    assert.equal(db.rows('question_reports').length, 2);
  });
  test('the button: only where the panel gives it, which is for the founder', () => {
    const base: any = { id: 'r', source: 'challenges', questionId: '1', questionText: 'نص', place: '', question: null, reason: 'spelling', note: null, status: 'reviewed', createdAt: '', reviewedAt: null, reporter: null };
    const html = (more: object, report: object = {}) => renderToStaticMarkup(React.createElement(QuestionReportCard, { report: { ...base, ...report }, busy: false, onStatus() {}, onOpenQuestion() {}, ...more }));
    assert.ok(html({ onHide() {} }).includes('إخفاء عن المشرفين'));
    const hidden = html({ onHide() {} }, { hidden: true }); assert.ok(hidden.includes('إظهار للمشرفين') && hidden.includes('لا يراه إلا المؤسس'));
    assert.ok(!html({}).includes('data-report-action="report-hide"'));
    const dashboard = read('src/components/Admin/AdminDashboard.tsx');
    for (const panel of ['ReportsPanel', 'QuestionReportsPanel']) assert.ok(dashboard.includes(`<${panel} isFounder={isCurrentUserFounder}`), panel);
    const players = read('src/components/Admin/ReportsPanel.tsx');
    assert.ok(players.includes('{onHide && <ReportHide') && players.includes('onHide={isFounder ? hideReport : undefined}'));
    assert.ok(read('src/components/Admin/GroupReportsPanel.tsx').includes('{isFounder && <ReportHide'));
  });
});

describe('report-question', () => {
  test('needs the player session, and POST', async () => {
    assert.equal((await report(null)).statusCode, 401);
    assert.equal((await report(await tokenFor(1), {}, 'GET')).statusCode, 405);
    assert.equal(db.rows('question_reports').length, 0);
  });

  test('saved with the session player and the text of the database, not of the app', async () => {
    const r = await report(await tokenFor(1), { questionId: 7, note: '  خطأ \n\n هنا ', reporter_id: 2, question_text: 'مزوّر', status: 'reviewed' });
    assert.equal(r.statusCode, 200);
    assert.deepEqual(r.body, { success: true, message: 'شكراً لك، وصل بلاغك للإدارة' });
    const [row] = db.rows('question_reports');
    assert.deepEqual(
      { reporter: row.reporter_id, id: row.question_id, source: row.question_source, text: row.question_text, note: row.note, status: row.status },
      { reporter: 1, id: '7', source: 'challenges', text: 'نص السؤال 7', note: 'خطأ هنا', status: 'new' }
    );
  });

  test('a "من أنا؟" question (uuid); an empty note is null; the text is cut to 500', async () => {
    db.rows('who_am_i_questions')[0].hint_1 = 'ن'.repeat(900);
    assert.equal((await report(await tokenFor(1), { source: 'who_am_i_questions', questionId: WHO_ID, note: '   ' })).statusCode, 200);
    const [row] = db.rows('question_reports');
    assert.equal(row.question_id, WHO_ID);
    assert.equal(row.note, null);
    assert.equal(Array.from(row.question_text).length, 500);
  });

  test('a reason outside the list: 400', async () => {
    const t = await tokenFor(1);
    for (const reason of [undefined, '', 'spam', 'SPELLING', ['spelling'], { a: 1 }]) {
      assert.equal((await report(t, { reason })).statusCode, 400, String(reason));
    }
    for (const reason of ['wrong_question', 'wrong_answer', 'spelling', 'unclear']) {
      db.tables.question_reports = [];
      assert.equal((await report(t, { reason })).statusCode, 200, reason);
    }
  });

  test('a long note is cut to 300 characters', async () => {
    assert.equal((await report(await tokenFor(1), { note: `${'خ'.repeat(299)}أب${'ج'.repeat(500)}` })).statusCode, 200);
    assert.equal(db.rows('question_reports')[0].note, `${'خ'.repeat(299)}أ`);
  });

  test('a question that is not in the database, or another table: 404', async () => {
    const t = await tokenFor(1);
    for (const body of [
      { questionId: '999' }, { questionId: '98000' }, { questionId: WHO_ID }, { questionId: '1; drop' }, { questionId: '99999999999' }, { questionId: undefined },
      { source: 'players' }, { source: undefined }, { source: 'who_am_i_questions', questionId: '1' },
      { source: 'who_am_i_questions', questionId: '22222222-2222-4222-8222-222222222222' },
    ]) {
      const r = await report(t, body);
      assert.equal(r.statusCode, 404, JSON.stringify(body));
      assert.equal(r.body.error, 'السؤال غير موجود');
    }
    assert.equal(db.rows('question_reports').length, 0);
  });

  test('a question from the code: its key, with the text and answer of the device, cleaned and cut', async () => {
    const t = await tokenFor(1);
    const body = { source: 'static', questionId: 'ayah:2:42', questionText: ' نص \n الآية\u202E ', answer: 'ت'.repeat(900) };
    assert.equal((await report(t, body)).statusCode, 200);
    const [row] = db.rows('question_reports');
    assert.deepEqual([row.question_source, row.question_id, row.question_text], ['static', 'ayah:2:42', 'نص الآية']);
    assert.equal(row.question_answer.length, 500);
    assert.equal((await report(t, body)).statusCode, 409);
    assert.equal((await report(t, { ...body, questionId: 'ayah:2:42:surah', answer: undefined })).statusCode, 200);
    assert.equal(db.rows('question_reports')[1].question_answer, null);
    for (const bad of [{ questionId: 'ayah:115:1' }, { questionId: 'ayah:2' }, { questionId: '5' }, { questionId: 'x' }, { questionId: 'ayah:3:1', questionText: ' ' }, { questionId: 'ayah:3:1', questionText: { a: 1 } }]) {
      assert.equal((await report(t, { ...body, ...bad })).statusCode, 404, JSON.stringify(bad));
    }
    // For a question of the database the device's text and answer are ignored.
    await report(t, { questionId: '4', questionText: 'مزوّر', answer: 'مزوّر' });
    assert.deepEqual([db.rows('question_reports')[2].question_text, db.rows('question_reports')[2].question_answer], ['نص السؤال 4', null]);
    const list = await admin(adminToken(1, 'FOUNDER'));
    const shown = list.body.reports.find((x: any) => x.questionId === 'ayah:2:42');
    assert.deepEqual([shown.source, shown.questionText, shown.question, shown.answer.length], ['static', 'نص الآية', null, 500]);
  });

  test('an ayah with hamza and waqf marks is saved and comes back the same, character by character', async () => {
    const points = (t: string) => Array.from(t, (c) => c.codePointAt(0)!.toString(16)).join(' ');
    const ayah = quranData.find((s) => s.id === 16)!.verses.find((v: any) => v.id === 60)!.text;
    for (const c of ['\u06D6', '\u06DA', '\u0653', '\u0621', '\u0671', '\u06E1']) assert.ok(ayah.includes(c), points(c));
    const made = generateCompletionChallenges(100000, { surahs: ['النحل'] }).find((c) => c.sourceKey === 'ayah:16:60')!;
    const [item] = reportableChallenges([{ id: 98000, type: 'COMPLETION', sourceKey: made.sourceKey, keyword: made.prompt, correctText: made.options[made.correctIndex] }]);
    const token = await tokenFor(1);
    const send = async (_u: any, init: any) => {
      const r = await report(token, JSON.parse(init.body));
      return new Response(JSON.stringify(r.body), { status: r.statusCode });
    };
    assert.equal((await reportQuestion(item, 'spelling', '', send as any)).ok, true);
    const back = (await admin(adminToken(1, 'FOUNDER'))).body.reports[0];
    assert.equal(points(`${back.questionText.replace(/ \.\.\.$/, '')} ${back.answer}`), points(ayah));
  });

  test('cleaning changes no ayah of the Quran; the cut never leaves a letter without its marks', () => {
    for (const s of quranData) for (const v of s.verses) {
      assert.equal(cleanLine(v.text, 5000), v.text, `${s.id}:${v.id}`);
      const cut = cutText(v.text, 500);
      assert.ok(Array.from(cut).length <= 500 && v.text.startsWith(cut) && !/^\p{M}/u.test(v.text.slice(cut.length)), `${s.id}:${v.id}`);
    }
    for (const c of ['\u0640', '\u0654', '\u0655', ...Array.from({ length: 24 }, (_, i) => String.fromCharCode(0x06d6 + i))]) assert.equal(cleanLine(`ب${c}ب`, 9), `ب${c}ب`);
    assert.equal(cutText('بَب', 9), 'بَب');
    assert.equal(cutText('ببَ', 2), 'ب');
  });

  test('the same question within 24 hours: 409; after them, or by another player: accepted', async () => {
    const t = await tokenFor(1);
    assert.equal((await report(t)).statusCode, 200);
    const again = await report(t, { reason: 'unclear' });
    assert.equal(again.statusCode, 409);
    assert.match(again.body.error, /خلال آخر 24 ساعة/);
    assert.equal((await report(t, { questionId: 2 })).statusCode, 200);
    assert.equal((await report(await tokenFor(2))).statusCode, 200);
    db.rows('question_reports')[0].created_at = new Date(Date.now() - 24 * 3600 * 1000 - 1000).toISOString();
    assert.equal((await report(t)).statusCode, 200);
  });

  test('20 reports a day for one player: the next is 429', async () => {
    const t = await tokenFor(1);
    for (let i = 1; i <= 20; i++) assert.equal((await report(t, { questionId: i })).statusCode, 200, String(i));
    const over = await report(t, { questionId: 21 });
    assert.equal(over.statusCode, 429);
    assert.equal(db.rows('question_reports').length, 20);
    assert.equal((await report(await tokenFor(2), { questionId: 21 })).statusCode, 200);
  });

  test('before SQL 22 (no table): a general message, no database detail in the answer or the log', async () => {
    db.failing.add('question_reports');
    const r = await report(await tokenFor(1));
    assert.equal(r.statusCode, 500);
    assert.deepEqual(r.body, { error: 'تعذر تنفيذ الطلب، حاول مرة أخرى' });
    const list = await admin(adminToken(1, 'FOUNDER'));
    assert.equal(list.statusCode, 500);
    assert.deepEqual(list.body, { message: 'تعذر تحميل بلاغات الأسئلة' });
    assert.ok(!logged.join(' ').includes('secret_name'));
  });
});

describe('admin question-reports', () => {
  test('needs an admin token: not a guest, not a player', async () => {
    await report(await tokenFor(2));
    const body = { reportId: db.rows('question_reports')[0].id, status: 'reviewed' };
    for (const t of [null, await tokenFor(1), 'x']) {
      assert.equal((await admin(t)).statusCode, 401);
      assert.equal((await admin(t, { method: 'POST', body })).statusCode, 401);
    }
    assert.equal(db.rows('question_reports')[0].status, 'new');
  });

  test('the list: text, surah, reason, note, reporter and the question for the edit screen', async () => {
    await report(await tokenFor(2), { note: 'ملاحظة' });
    await report(await tokenFor(2), { source: 'who_am_i_questions', questionId: WHO_ID });
    await report(await tokenFor(2), { questionId: 9 });
    db.tables.challenges = db.rows('challenges').filter((c) => c.id !== 9);
    const r = await admin(adminToken(2, 'ADMIN'));
    assert.equal(r.statusCode, 200);
    assert.equal(r.body.newCount, 3);
    const by = (id: string) => r.body.reports.find((x: any) => x.questionId === id);
    assert.equal(by('1').questionText, 'نص السؤال 1');
    assert.equal(by('1').place, 'سورة البقرة، آية 5');
    assert.equal(by('1').note, 'ملاحظة');
    assert.equal(by('1').question.id, 1);
    assert.deepEqual(by('1').reporter, { id: 2, name: 'Bob', username: 'bob' });
    assert.equal(by(WHO_ID).place, 'الصحابة');
    assert.equal(by(WHO_ID).question.answer, 'الاسم');
    assert.equal(by('9').question, null, 'deleted question');
    assert.equal(by('9').questionText, 'نص السؤال 9');
    assert.ok(!JSON.stringify(r.body).includes('secret-hash'));
  });

  test('reviewed / dismissed, by the admin of the token; the filter; never the question', async () => {
    const t = adminToken(2, 'ADMIN');
    await report(await tokenFor(2));
    await report(await tokenFor(2), { questionId: 2 });
    const [a, b] = db.rows('question_reports');
    const before = JSON.stringify(db.rows('challenges'));
    assert.equal((await admin(t, { method: 'POST', body: { reportId: a.id, status: 'reviewed', reviewed_by: 9 } })).statusCode, 200);
    assert.equal((await admin(t, { method: 'POST', body: { reportId: b.id, status: 'dismissed' } })).statusCode, 200);
    assert.equal(a.status, 'reviewed');
    assert.equal(a.reviewed_by, 2);
    assert.ok(a.reviewed_at);
    assert.equal(JSON.stringify(db.rows('challenges')), before);
    const only = await admin(t, { query: { status: 'dismissed' } });
    assert.deepEqual(only.body.reports.map((x: any) => x.id), [b.id]);
    assert.equal(only.body.newCount, 0);
  });

  test('bad requests: 400, 404, 405', async () => {
    const t = adminToken(1, 'FOUNDER');
    for (const body of [{}, { reportId: 'x', status: 'reviewed' }, { reportId: MISSING_REPORT, status: 'new' }]) {
      assert.equal((await admin(t, { method: 'POST', body })).statusCode, 400);
    }
    assert.equal((await admin(t, { method: 'POST', body: { reportId: MISSING_REPORT, status: 'reviewed' } })).statusCode, 404);
    assert.equal((await admin(t, { method: 'DELETE' })).statusCode, 405);
  });
});

describe('the questions of the finished game', () => {
  const q = (id: number, extra: Row = {}) => ({ id, type: 'STANDARD', keyword: `س${id}`, verses: [{ id: '2-5', number: 5, surah: 'البقرة' }], ...extra });

  test('every question shown is listed once, whatever its source', () => {
    const list = reportableChallenges([
      q(1), q(1), q(2), null, undefined,
      q(98002, { type: 'COMPLETION', sourceKey: 'ayah:2:42', correctText: 'تتمة', verses: [{ id: 'gen-comp-0', number: 1, surah: 'البقرة' }] }),
      q(85000, { type: 'SURAH', sourceKey: 'ayah:2:42', correctText: '["البقرة"]' }),
      q(990001, { sourceKey: 'figh/tahara/1#4', correctText: 'جواب', verses: undefined }),
      defaultChallenges[0],
    ]);
    assert.deepEqual(list.map((x) => `${x.source} ${x.questionId}`), [
      'challenges 1', 'challenges 2', 'static ayah:2:42', 'static ayah:2:42:surah', 'static figh/tahara/1#4', 'static default:1',
    ]);
    assert.deepEqual(list[0], { source: 'challenges', questionId: '1', text: 'س1', place: 'سورة البقرة، آية 5' });
    assert.deepEqual(list[2], { source: 'static', questionId: 'ayah:2:42', text: 'س98002', place: 'سورة البقرة، آية 42', answer: 'تتمة' });
    assert.equal(list[3].answer, 'البقرة');
    assert.deepEqual([list[4].place, list[4].answer], ['الفقه الإسلامي', 'جواب']);
  });

  test('the reported room: two rows of the table and one generated ayah, all three listed', () => {
    const room = [q(3, { type: 'COMPLETION' }), q(4, { type: 'COMPLETION' }), q(98002, { type: 'COMPLETION', sourceKey: 'ayah:2:42' })];
    const shown = room.reduce((s, x, i) => recordShown(s, 'room:1', x, i === 0), NO_SHOWN_QUESTIONS);
    assert.deepEqual(reportableShown(shown, 'room:1').map((x) => x.questionId), ['3', '4', 'ayah:2:42']);
  });

  test('a surah question made from a mutashabihat row is sent with the id of the row, not 50000+id', () => {
    const [made] = getAvailableSurahChallenges([q(7)], {});
    assert.equal(made.id, 50007);
    const [item] = reportableChallenges([made]);
    assert.deepEqual([item.source, item.questionId], ['challenges', '7']);
    // Every place that makes a temporary id keeps the permanent one.
    const ctx = read('src/contexts/AppContext.tsx');
    assert.doesNotMatch(ctx, /50000 \+ /, 'made in JuzRepository.ts alone, tested above');
    assert.equal((ctx.match(/id: 9[789]000 \+ [^\n]*\n\s+sourceKey: [gc]\.sourceKey,/g) || []).length, (ctx.match(/id: 9[789]000 \+/g) || []).length);
  });

  test('the keys the code really makes are accepted by the server and by SQL 22', () => {
    const completion = generateCompletionChallenges(100000, { juzs: [1, 15, 29] });
    const islamic = getTargetedIslamicQuestions({ all: 100000 }, [1, 2, 3], ['all']).map((x: any) => x.sourceKey);
    const topics = Object.values(islamicCategoriesData).flatMap((c) => c.topics.map((t) => `${c.id}/${t.slug}/3#12`));
    const keys = [...completion.map((c) => c.sourceKey!), ...generateSurahChallenges(300).map((c) => `${c.sourceKey}:surah`), ...islamic, ...topics, 'default:1'];
    const sql = read('supabase/hotfix/22-question-reports.sql');
    const forms = [...sql.slice(sql.indexOf("'static' AND (\n")).matchAll(/question_id ~ '([^']+)'/g)].slice(0, 3).map((m) => new RegExp(m[1]));
    assert.equal(forms.length, 3);
    for (const k of keys) {
      assert.equal(cleanQuestionId('static', k), k);
      assert.ok(forms.some((f) => f.test(k)), k);
      if (!k.startsWith('default:')) assert.ok(staticPlace(k), k);
    }
  });

  const play = (session: string, ids: number[], from = NO_SHOWN_QUESTIONS) =>
    ids.reduce((s, id, i) => recordShown(s, session, q(id), i === 0), from);
  const ids = (s: typeof NO_SHOWN_QUESTIONS, session: string) => reportableShown(s, session).map((x) => x.questionId);

  test('the list holds only the questions shown in this session, not the rest of the bank or the room', () => {
    const bank = Array.from({ length: 40 }, (_, i) => q(i + 1));
    // A session of the 40, ended after three questions.
    const shown = [bank[4], bank[17], bank[2]].reduce((s, x, i) => recordShown(s, 'solo', x, i === 0), NO_SHOWN_QUESTIONS);
    assert.deepEqual(ids(shown, 'solo'), ['5', '18', '3']);
    assert.deepEqual(ids(NO_SHOWN_QUESTIONS, 'solo'), []);
    assert.deepEqual(ids(shown, 'daily'), []);
    assert.deepEqual(ids(shown, 'room:7'), []);
  });

  test('a skipped question stays listed; showing the same question again adds nothing', () => {
    const s = play('solo', [1, 2, 3]);
    assert.deepEqual(ids(s, 'solo'), ['1', '2', '3']);
    assert.equal(recordShown(s, 'solo', q(3), false), s);
    assert.doesNotMatch(read('src/contexts/AppContext.tsx'), /recordSkipped/);
  });

  test('a new game starts empty; coming back to the same room keeps its questions', () => {
    assert.deepEqual(ids(play('solo', [8, 9], play('solo', [1, 2])), 'solo'), ['8', '9']);
    assert.deepEqual(ids(play('daily', [4], play('solo', [1, 2])), 'daily'), ['4']);
    assert.deepEqual(ids(play('room:7', [3], play('room:7', [1, 2])), 'room:7'), ['1', '2', '3']);
    assert.deepEqual(ids(play('room:8', [3], play('room:7', [1, 2])), 'room:8'), ['3']);
    assert.equal(shownSession('daily', 7), 'daily');
    assert.equal(shownSession('normal', 7), 'room:7');
    assert.equal(shownSession('normal', null), 'solo');
  });

  test('the results screens take the list from the shown questions only, without a request', () => {
    const router = read('src/routes/AppRouter.tsx');
    assert.match(router, /reportQuestions=\{reportableShown\(app\.shownQuestions, 'solo'\)\}/);
    assert.match(router, /questions=\{reportableShown\(app\.shownQuestions, 'daily'\)\}/);
    assert.match(read('src/pages/GroupGameResultsPage.tsx'), /questions=\{reportableShown\(app\.shownQuestions, shownSession\('normal', room\?\.id\)\)\}/);
    const ctx = read('src/contexts/AppContext.tsx');
    // Written in one place, only while the challenge screen is open.
    assert.equal((ctx.match(/recordShown\(prev/g) || []).length, 1);
    assert.match(ctx, /if \(view !== 'challenge'\) \{[\s\S]{0,400}recordShown\(prev/);
    assert.equal((read('src/components/challenge/QuestionReport.tsx').match(/fetch\(/g) || []).length, 0);
  });

  test('"من أنا؟": the rounds this device showed, in order; not the ones it missed', () => {
    const other = '22222222-2222-4222-8222-222222222222';
    const list = reportableWhoAmI(
      [{ round_no: 2, question_id: other }, { round_no: 1, question_id: WHO_ID }, { round_no: 3, question_id: 'missed' }],
      new Map([[WHO_ID, { hint_1: 'تلميح', category: 'الصحابة' }], [other, { hint_1: 'ثان' }], ['another-room', { hint_1: 'س' }]])
    );
    assert.deepEqual(list.map((x) => [x.questionId, x.text, x.place]), [[WHO_ID, 'تلميح', 'الصحابة'], [other, 'ثان', '']]);
  });

  test('short label with the surah; the place of each kind of question', () => {
    const label = questionOptionLabel({ source: 'challenges', questionId: '1', text: 'ك'.repeat(80), place: 'سورة البقرة' }, 1);
    assert.equal(label, `2. ${'ك'.repeat(45)}... (سورة البقرة)`);
    assert.equal(questionPlace({ verses: [{ surah: 'البقرة' }, { surah: 'النساء' }, { surah: 'هود' }] }), 'سورة البقرة، سورة النساء وغيرها');
    assert.equal(questionPlace({ type: 'SURAH', verses: [], correctText: '["الفلق"]' }), 'سورة الفلق');
    assert.equal(questionPlace({ type: 'COMPLETION', verses: [], surah: 'سورة يس' }), 'سورة يس');
    assert.equal(questionPlace({}), '');
  });

  test('the request: one POST with the id and the source; a refused session has a clear message', async () => {
    const sent: any[] = [];
    const ok = async (url: any, init: any) => { sent.push([url, JSON.parse(init.body)]); return new Response('{"success":true}', { status: 200 }); };
    assert.equal((await reportQuestion({ source: 'challenges', questionId: '4' }, 'unclear', ' أ  ب ', ok as any)).ok, true);
    assert.deepEqual(sent, [['/api/friends?action=report-question', { action: 'report-question', source: 'challenges', questionId: '4', reason: 'unclear', note: 'أ ب' }]]);
    await reportQuestion({ source: 'static', questionId: 'ayah:2:42', text: 'نص', answer: 'تتمة' }, 'unclear', '', ok as any);
    assert.deepEqual([sent[1][1].source, sent[1][1].questionText, sent[1][1].answer], ['static', 'نص', 'تتمة']);
    const no = await reportQuestion({ source: 'challenges', questionId: '4' }, 'unclear', '', (async () => new Response('{}', { status: 401 })) as any);
    assert.deepEqual(no, { ok: false, message: 'سجّل الدخول أولاً لإرسال البلاغ' });
    const down = await reportQuestion({ source: 'challenges', questionId: '4' }, 'unclear', '', (async () => { throw new Error('x'); }) as any);
    assert.equal(down.ok, false);
  });
});

describe('the screens', () => {
  const questions = reportableChallenges([{ id: 1, type: 'STANDARD', keyword: 'نص', verses: [{ surah: 'البقرة', number: 5 }] }, { id: 2, type: 'STANDARD', keyword: 'نص آخر', verses: [] }]);

  test('the icon is hidden when nothing can be reported', () => {
    assert.equal(renderToStaticMarkup(React.createElement(QuestionReportButton, { questions: [] })), '');
    assert.match(renderToStaticMarkup(React.createElement(QuestionReportButton, { questions })), /<button[^>]*bg-\[#b91c1c\][^>]*>[\s\S]*<span>إبلاغ<\/span>/);
    assert.match(renderToStaticMarkup(React.createElement(QuestionReportButton, { questions: [], players: [{ id: 2, name: 'Bob' }] })), /إبلاغ/);
  });

  test('a room asks "player or question"; without players the question form opens at once', () => {
    const steps = (props: any) => renderToStaticMarkup(React.createElement(ReportSteps, { onClose: () => {}, questions, players: [], ...props }));
    const players = [{ id: 2, name: 'Bob', username: 'bob' }, { id: 3, name: 'Carol', username: 'carol' }];
    const both = steps({ players });
    assert.match(both, /إبلاغ عن لاعب[\s\S]*إبلاغ عن سؤال/);
    assert.ok(!both.includes('data-question-report-form'));
    assert.match(steps({}), /data-question-report-form/);
    assert.match(steps({ players, questions: [] }), /data-report-player="2"[\s\S]*Bob[\s\S]*data-report-player="3"/);
  });

  test('the listed players: the others of this room only, once each', () => {
    const room = [{ id: 1, name: 'Alice', username: 'alice' }, { id: 2, name: 'Bob', username: 'bob' }, { id: 2, name: 'Bob' }, { id: 'x', name: 'Guest' }, null];
    assert.deepEqual(reportablePlayers(room, { id: '1' }).map((p) => p.id), [2]);
    assert.deepEqual(reportablePlayers(room, { username: 'Alice' }).map((p) => p.id), [2]);
    assert.deepEqual(reportablePlayers(room, { id: 53, username: 'alice' }).map((p) => p.id), [2], 'stale id');
    assert.deepEqual(reportablePlayers(undefined, { id: 1 }), []);
    const page = read('src/pages/GroupGameResultsPage.tsx');
    assert.match(page, /reportablePlayers\(room\?\.participants,/);
    assert.match(page, /players=\{otherPlayers\}/);
    assert.match(page, /reportPlayers=\{otherPlayers\}/);
  });

  test('the sheet: list, 4 reasons, optional note with a 300 counter, send disabled at first', () => {
    const html = renderToStaticMarkup(React.createElement(QuestionReportForm, { questions, onClose: () => {} }));
    assert.match(html, /1\. نص \(سورة البقرة، آية 5\)/);
    assert.equal((html.match(/data-question-report-reason=/g) || []).length, 4);
    assert.match(html, /placeholder="اشرح الخطأ أو حدّد مكانه"/);
    assert.match(html, /maxLength="300"/i);
    assert.match(html, /0\/300/);
    assert.match(html, /<button[^>]*disabled=""[^>]*>[\s\S]*?إرسال البلاغ/);
  });

  test('only on the four results screens', () => {
    const solo = read('src/pages/SkillsResultsPage.tsx');
    const router = read('src/routes/AppRouter.tsx');
    const group = read('src/pages/GroupGameResultsPage.tsx');
    const who = read('src/components/WhoAmIGame.tsx');
    for (const f of [solo, router, group, who]) assert.equal((f.match(/<QuestionReportButton/g) || []).length, 1);
    assert.match(router, /key="daily-done"[\s\S]{0,300}<QuestionReportButton/);
    assert.match(group, /title="النتائج النهائية"[\s\S]{0,300}<QuestionReportButton/);
    assert.ok(who.indexOf('<QuestionReportButton') > who.indexOf('if (finished)'));
    assert.match(read('src/contexts/AppContext.tsx'), /dailyExitTimerRef\.current = setTimeout/);
  });

  test('the dashboard card: the question is a link to its edit screen; a deleted one is not', () => {
    const base: any = {
      id: 'r1', source: 'challenges', questionId: '1', questionText: 'نص', place: 'سورة البقرة', question: { id: 1, type: 'SURAH' },
      reason: 'spelling', note: 'ملاحظة', status: 'new', createdAt: '2026-12-01T00:00:00Z', reviewedAt: null, reporter: null,
    };
    const card = (r: any) => renderToStaticMarkup(React.createElement(QuestionReportCard, { report: r, busy: false, onStatus: () => {}, onOpenQuestion: () => {} }));
    const html = card(base);
    for (const s of ['data-question-report-link', 'اسم السورة - سورة البقرة', 'خطأ إملائي', 'ملاحظة', 'تمت المراجعة', 'رفض البلاغ']) assert.ok(html.includes(s), s);
    const deleted = card({ ...base, question: null });
    assert.ok(!deleted.includes('data-question-report-link') && deleted.includes('هذا السؤال محذوف'));
    const ayah = card({ ...base, source: 'static', questionId: 'ayah:2:42', question: null, answer: 'تتمة' });
    for (const s of ['هذا السؤال من الكود', 'تكملة الآية - سورة البقرة، آية 42', 'نص', 'تتمة']) assert.ok(ayah.includes(s), s);
    assert.ok(!ayah.includes('data-question-report-link') && !ayah.includes('data-question-report-deleted'));
    assert.match(card({ ...base, source: 'static', questionId: 'figh/tahara/1#4', question: null, answer: 'جواب' }), /الإجابة الصحيحة:<\/span> <span[^>]*>جواب<[\s\S]*سؤال إسلامي - الفقه الإسلامي/);
  });

  test('Quran text is shown in the Quran font of the challenge, right to left; other text is not', () => {
    const base: any = { id: 'r1', source: 'static', questionId: 'ayah:16:60', questionText: 'ٱلسَّوۡءِۖ', answer: 'ٱلۡأَعۡلَىٰۚ', question: null, reason: 'spelling', status: 'new', createdAt: '', reporter: null };
    const card = (r: any) => renderToStaticMarkup(React.createElement(QuestionReportCard, { report: { ...base, ...r }, busy: false, onStatus: () => {}, onOpenQuestion: () => {} }));
    const quran = /dir="rtl" class="quran-text [^"]*leading-loose[^"]*">/g;
    const ayah = card({});
    assert.equal((ayah.match(quran) || []).length, 2, 'text and answer');
    assert.ok(ayah.includes('ٱلسَّوۡءِۖ') && ayah.includes('ٱلۡأَعۡلَىٰۚ'));
    assert.equal((card({ source: 'challenges', questionId: '4', answer: null, question: { id: 4 } }).match(quran) || []).length, 1);
    assert.doesNotMatch(card({ questionId: 'figh/tahara/1#4' }), /quran-text/);
    assert.doesNotMatch(card({ source: 'who_am_i_questions', questionId: WHO_ID, question: {} }), /quran-text/);
    const form = renderToStaticMarkup(React.createElement(QuestionReportForm, { questions: [{ source: 'static', questionId: 'ayah:16:60', text: 'ٱلسَّوۡءِۖ', place: '' }], onClose: () => {} }));
    assert.match(form, /data-question-report-text="true" dir="rtl" class="quran-text [^"]*">ٱلسَّوۡءِۖ</);
    assert.match(read('src/components/challenge/CompleteChallengeUI.tsx'), /leading-loose[^`]*quran-text/);
  });

  test('the dashboard tab: same rule as the reports tab, and the link opens the existing edit screens', () => {
    const dash = read('src/components/Admin/AdminDashboard.tsx');
    assert.match(dash, /activeTab === 'question_reports' \? \(\s*canSeeSystemSection \?/);
    assert.match(dash, /const openReportedQuestion[\s\S]{0,900}startEdit\(q\)/);
    assert.match(dash, /<WhoAmIAdmin [^\n]*editQuestion=\{whoAmIEdit\}/);
    assert.equal(resolveActivityNavigationTarget({ targetType: 'question_report', targetId: 'r1' })?.tab, 'question_reports');
  });

  test('no new top-level api file, and no emoji', () => {
    assert.match(read('api/friends.ts'), /QUESTION_REPORT_ACTIONS\.has\(action\)/);
    for (const f of [
      'api/_lib/questionReports.ts', 'api/_lib/questionReportRules.ts', 'src/lib/questionReports.ts',
      'src/components/challenge/QuestionReport.tsx', 'src/components/Admin/QuestionReportsPanel.tsx',
    ]) assert.doesNotMatch(read(f), /\p{Extended_Pictographic}/u, f);
  });
});

describe('SQL 22', () => {
  const sql = read('supabase/hotfix/22-question-reports.sql');
  test('one transaction, runs twice, closed to the browser', () => {
    assert.equal((sql.match(/^BEGIN;$/gm) || []).length, 1);
    assert.equal((sql.match(/^COMMIT;$/gm) || []).length, 1);
    assert.doesNotMatch(sql, /CREATE (TABLE|INDEX) (?!IF NOT EXISTS)/);
    assert.match(sql, /ENABLE ROW LEVEL SECURITY/);
    assert.doesNotMatch(sql, /CREATE POLICY/);
    assert.match(sql, /REVOKE ALL ON public\.question_reports FROM PUBLIC;/);
    assert.match(sql, /REVOKE ALL ON public\.question_reports FROM anon, authenticated;/);
    assert.match(sql, /REFERENCES public\.players\(id\) ON DELETE SET NULL/);
    assert.match(sql, /REFERENCES public\.admins\(id\) ON DELETE SET NULL/);
  });
  test('the rollback drops only this table', () => {
    assert.deepEqual(read('supabase/hotfix/22-rollback.sql').match(/^DROP.*$/gm), ['DROP TABLE IF EXISTS public.question_reports;']);
  });
});
