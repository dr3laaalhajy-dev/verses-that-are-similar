import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { shuffled } from '../src/lib/shuffle.ts';

test('shuffled returns a new array with the same items', () => {
  const list = [1, 2, 3, 4, 5];
  const out = shuffled(list);
  assert.notEqual(out, list);
  assert.deepEqual([...out].sort(), list);
  assert.deepEqual(list, [1, 2, 3, 4, 5]);
  assert.deepEqual(shuffled([]), []);
});

test('shuffled: taking 10 of 200 picks every item about equally (5% each)', () => {
  const n = 200, take = 10, runs = 20000;
  const hits = new Array(n).fill(0);
  const items = Array.from({ length: n }, (_, i) => i);
  for (let r = 0; r < runs; r++) for (const x of shuffled(items).slice(0, take)) hits[x]++;
  const expected = runs * take / n; // 1000
  for (const h of hits) assert.ok(Math.abs(h - expected) < expected * 0.2, `item picked ${h} times, expected about ${expected}`);
  const firstQuarter = hits.slice(0, n / 4).reduce((a, b) => a + b, 0) / (runs * take);
  assert.ok(Math.abs(firstQuarter - 0.25) < 0.02, `first quarter got ${firstQuarter}`);
});

test('shuffled: every position equally likely for each item (3 items, 6 orders)', () => {
  const counts = new Map<string, number>();
  for (let r = 0; r < 30000; r++) { const k = shuffled(['a', 'b', 'c']).join(''); counts.set(k, (counts.get(k) || 0) + 1); }
  assert.equal(counts.size, 6);
  for (const c of counts.values()) assert.ok(Math.abs(c - 5000) < 500, `order seen ${c} times`);
});

test('room question picking no longer uses sort(() => Math.random() - 0.5)', () => {
  const bad = /sort\(\(\) => (Math\.random\(\) - 0\.5|0\.5 - Math\.random\(\))\)/;
  for (const f of ['src/utils/islamicChallengeHelper.ts', 'src/services/challengeGenerator.ts']) {
    assert.ok(!bad.test(readFileSync(f, 'utf8')), f);
  }
  const app = readFileSync('src/contexts/AppContext.tsx', 'utf8');
  for (const fn of ['const handleCreateV1 = async', 'const handleUpdateRoomSettings = async']) {
    const start = app.indexOf(fn);
    const body = app.slice(start, app.indexOf('\n  const handle', start + 10));
    assert.ok(start > 0 && !bad.test(body), fn);
    assert.ok(body.includes('shuffleList('), fn);
  }
});
