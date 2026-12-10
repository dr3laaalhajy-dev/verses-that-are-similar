/**
 * Rooms created one after another with the same settings: with the creator's "last seen" history
 * the questions repeat far less, and a small pool never runs dry (it recycles the oldest seen).
 *   node --import tsx --experimental-test-module-mocks --test tests/room-repeat-rate.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getTargetedIslamicQuestions } from '../src/utils/islamicChallengeHelper.ts';
import { islamicCategoriesData } from '../src/data/islamicCategories/index.ts';
import { pickUnseen, readSeenQuestions, recordSeenQuestions } from '../src/lib/seenQuestions.ts';

const memory = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); } }; };
const topic = islamicCategoriesData.akida.topics[0];

/** Creates `rooms` rooms in a row; with history, as handleCreateV1 picks and the host records at start. */
function playRooms(rooms: number, alloc: Record<string, number>, levels: (1 | 2 | 3)[], withHistory: boolean): string[][] {
  const storage = memory();
  const out: string[][] = [];
  for (let r = 0; r < rooms; r++) {
    const seen = readSeenQuestions(storage);
    const qs = withHistory
      ? getTargetedIslamicQuestions(alloc, levels, ['akida'], (pool, n) => pickUnseen(pool, n, seen.islamic))
      : getTargetedIslamicQuestions(alloc, levels, ['akida']);
    if (withHistory) recordSeenQuestions(qs, storage);
    out.push(qs.map((q) => q.sourceKey!)); // keys: a few topics hold the same text at two levels
  }
  return out;
}
const overlapWithPrevious = (rooms: string[][]) => {
  let total = 0;
  for (let r = 1; r < rooms.length; r++) total += rooms[r].filter((q) => rooms[r - 1].includes(q)).length / rooms[r].length;
  return total / (rooms.length - 1);
};
const seenEarlier = (rooms: string[][], r: number) => {
  const before = new Set(rooms.slice(0, r).flat());
  return rooms[r].filter((q) => before.has(q)).length / rooms[r].length;
};
const average = (trials: number, f: () => number) => { let s = 0; for (let t = 0; t < trials; t++) s += f(); return s / trials; };

test('small topic (20 questions, level 1), 5 rooms of 10: repeats vs the previous room drop from ~50% to 0%', () => {
  const alloc = { [topic.name]: 10 };
  const before = average(200, () => overlapWithPrevious(playRooms(5, alloc, [1], false)));
  const after = average(200, () => overlapWithPrevious(playRooms(5, alloc, [1], true)));
  assert.ok(before > 0.4, `without history ${before}`);
  assert.equal(after, 0, `with history ${after}`);
});

test('topic with 60 questions (levels 1-3), 5 rooms of 10: no question repeats at all (was ~50% by room 5)', () => {
  const alloc = { [topic.name]: 10 };
  const before = average(200, () => seenEarlier(playRooms(5, alloc, [1, 2, 3], false), 4));
  assert.ok(before > 0.35, `without history, room 5 had ${before} already seen`);
  for (let t = 0; t < 50; t++) {
    const rooms = playRooms(5, alloc, [1, 2, 3], true);
    assert.equal(new Set(rooms.flat()).size, 50);
  }
});

test('a small pool never runs dry: every room is full, and it recycles the oldest seen first', () => {
  const alloc = { [topic.name]: 10 };
  for (let t = 0; t < 20; t++) {
    const rooms = playRooms(20, alloc, [1], true);
    for (const room of rooms) { assert.equal(room.length, 10); assert.equal(new Set(room).size, 10); }
    assert.deepEqual(new Set(rooms[2]), new Set(rooms[0])); // room 3 = the oldest seen (room 1)
  }
  const whole = playRooms(6, { [topic.name]: 20 }, [1], true); // asking for the whole pool every time
  for (const room of whole) assert.equal(room.length, 20);
});

test('database pools behave the same (surah questions keyed db:<id>)', () => {
  const pool = Array.from({ length: 30 }, (_, i) => ({ id: i + 1, type: 'SURAH' }));
  const storage = memory();
  const rooms: number[][] = [];
  for (let r = 0; r < 3; r++) {
    const picked = pickUnseen(pool, 10, readSeenQuestions(storage).surah);
    recordSeenQuestions(picked, storage);
    rooms.push(picked.map((q) => q.id));
  }
  assert.equal(new Set(rooms.flat()).size, 30);
});
