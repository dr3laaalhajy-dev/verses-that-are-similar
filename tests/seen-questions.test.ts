/**
 * Room "last seen" history (src/lib/seenQuestions.ts): keys, storage, limits, picking.
 *   node --import tsx --experimental-test-module-mocks --test tests/seen-questions.test.ts
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SEEN_PER_TYPE, SEEN_STORAGE_KEY, pickUnseen, readSeenQuestions, recordSeenQuestions, seenFamily, seenKey } from '../src/lib/seenQuestions.ts';
import { getTargetedIslamicQuestions } from '../src/utils/islamicChallengeHelper.ts';
import { generateCompletionChallenges, generateSurahChallenges } from '../src/services/challengeGenerator.ts';

const memory = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, m }; };

describe('keys', () => {
  test('Islamic questions carry category/topic/level#n, stable between builds', () => {
    const a = getTargetedIslamicQuestions({ all: 30 }, [1, 2, 3], ['akida']);
    assert.equal(a.length, 30);
    for (const q of a) assert.match(q.sourceKey!, /^akida\/[^/]+\/[123]#\d+$/);
    const b = getTargetedIslamicQuestions({ all: 780 }, [1, 2, 3], ['akida']);
    const byKey = new Map(b.map((q) => [q.sourceKey, q.keyword]));
    for (const q of a) assert.equal(byKey.get(q.sourceKey), q.keyword);
    assert.equal(seenFamily(a[0]), 'islamic');
  });
  test('general and seerah questions are keyed too', () => {
    for (const cat of ['general', 'seerah']) {
      const qs = getTargetedIslamicQuestions({ all: 5 }, [1, 2, 3], [cat]);
      for (const q of qs) assert.match(q.sourceKey!, new RegExp(`^${cat}/all/(easy|hard)#\\d+$`));
    }
  });
  test('database questions use db:<id>; generated ones the ayah', () => {
    assert.equal(seenKey({ id: 42, type: 'SURAH' }), 'db:42');
    assert.equal(seenFamily({ id: 42, type: 'SURAH' }), 'surah');
    assert.equal(seenFamily({ id: 7, type: 'COMPLETION' }), 'complete');
    assert.equal(seenFamily({ id: 7, type: 'STANDARD' }), 'audio');
    const [c] = generateCompletionChallenges(1, { juzs: [30] });
    assert.match(c.sourceKey!, /^ayah:\d+:\d+$/);
    const [s] = generateSurahChallenges(1);
    assert.match(s.sourceKey!, /^ayah:\d+:\d+$/);
    assert.equal(seenFamily(s), 'surah');
    assert.equal(seenKey({ id: 85000, verses: [{ id: 'gen-surah-1-2-0' }] }), null);
    assert.equal(seenKey({ id: 990001, keyword: 'old Islamic question' }), null);
  });
});

describe('storage', () => {
  test('recording keeps order (newest last), moves a repeat to the end, and splits by type', () => {
    const s = memory();
    recordSeenQuestions([{ id: 1, type: 'SURAH' }, { id: 2, type: 'SURAH' }, { sourceKey: 'akida/x/1#0' }], s);
    recordSeenQuestions([{ id: 1, type: 'SURAH' }], s);
    assert.deepEqual(readSeenQuestions(s), { islamic: ['akida/x/1#0'], surah: ['db:2', 'db:1'] });
  });
  test(`keeps only the last ${SEEN_PER_TYPE} per type`, () => {
    const s = memory();
    recordSeenQuestions(Array.from({ length: 350 }, (_, i) => ({ sourceKey: `figh/t/1#${i}` })), s);
    const list = readSeenQuestions(s).islamic!;
    assert.equal(list.length, SEEN_PER_TYPE);
    assert.equal(list[0], 'figh/t/1#50');
    assert.equal(list.at(-1), 'figh/t/1#349');
  });
  test('broken or blocked storage never throws', () => {
    const broken = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('full'); } };
    assert.deepEqual(readSeenQuestions(broken), {});
    assert.doesNotThrow(() => recordSeenQuestions([{ id: 1 }], broken));
    const junk = memory(); junk.setItem(SEEN_STORAGE_KEY, '{not json');
    assert.deepEqual(readSeenQuestions(junk), {});
    assert.deepEqual(readSeenQuestions(null), {});
  });
});

describe('pickUnseen', () => {
  const pool = Array.from({ length: 20 }, (_, i) => ({ sourceKey: `k#${i}` }));
  test('questions not seen lately come first', () => {
    const seen = pool.slice(0, 10).map((q) => q.sourceKey);
    for (let r = 0; r < 50; r++) {
      const picked = pickUnseen(pool, 10, seen).map((q) => q.sourceKey);
      assert.equal(new Set(picked).size, 10);
      assert.ok(picked.every((k) => !seen.includes(k)), picked.join(','));
    }
  });
  test('at most 70% of the pool counts as seen; the rest is filled with the oldest seen', () => {
    const seen = pool.map((q) => q.sourceKey); // all 20 seen, k#0 oldest
    const picked = pickUnseen(pool, 10, seen).map((q) => q.sourceKey);
    assert.equal(picked.length, 10);
    // the 6 oldest (beyond the 14 most recent) are treated as new; then the 4 oldest of the recent 14
    assert.deepEqual(new Set(picked.slice(0, 6)), new Set(['k#0', 'k#1', 'k#2', 'k#3', 'k#4', 'k#5']));
    assert.deepEqual(picked.slice(6), ['k#6', 'k#7', 'k#8', 'k#9']);
  });
  test('never returns fewer than asked when the pool is big enough, nor more than the pool', () => {
    assert.equal(pickUnseen(pool, 20, pool.map((q) => q.sourceKey)).length, 20);
    assert.equal(pickUnseen(pool, 30, []).length, 20);
    assert.equal(pickUnseen([], 5, ['x']).length, 0);
  });
  test('questions without a key are always treated as new', () => {
    const mixed = [{ id: 990001 }, { id: 990002 }, { sourceKey: 'a' }];
    assert.equal(pickUnseen(mixed, 3, ['a']).length, 3);
  });
});

test('AppContext: creation and settings use the creator history; the host records at start', () => {
  const app = readFileSync('src/contexts/AppContext.tsx', 'utf8');
  for (const fn of ['const handleCreateV1 = async', 'const handleUpdateRoomSettings = async']) {
    const start = app.indexOf(fn);
    const body = app.slice(start, app.indexOf('\n  const handle', start + 10));
    assert.ok(body.includes('const seenStore = readSeenQuestions();'), fn);
    for (const t of ['seenStore.audio', 'seenStore.complete', 'seenStore.surah', 'seenStore.islamic', 'sourceKey: g.sourceKey']) assert.ok(body.includes(t), `${fn}: ${t}`);
  }
  const start = app.indexOf('const handleStartRoomV1 = async');
  const body = app.slice(start, app.indexOf('\n  const handle', start + 10));
  assert.ok(/setChallenges\(mapped\);\s*recordSeenQuestions\(mapped\);/.test(body));
});
