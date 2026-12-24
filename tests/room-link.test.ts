/**
 * Room invite links survive the first page load, for players and for visitors (fix-room-links).
 *   node --import tsx --experimental-test-module-mocks --test tests/room-link.test.ts
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  PENDING_ROOM_CODE_KEY,
  isRoomId,
  peekPendingRoomCode,
  readRoomCode,
  saveRoomCodeFromLocation,
  takePendingRoomCode,
} from '../src/lib/roomLink.ts';

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k: string) => (map.has(k) ? map.get(k)! : null),
    setItem: (k: string, v: string) => void map.set(k, String(v)),
    removeItem: (k: string) => void map.delete(k),
  };
}

describe('readRoomCode', () => {
  test('reads /room/<code> and the query forms', () => {
    assert.equal(readRoomCode('/room/AB12CD', ''), 'AB12CD');
    assert.equal(readRoomCode('/room/AB12CD/', ''), 'AB12CD');
    assert.equal(readRoomCode('/', '?code=XY99'), 'XY99');
    assert.equal(readRoomCode('/', '?room=XY99'), 'XY99');
    const uuid = '8124fceb-53a9-4955-816a-6f0b83f83284';
    assert.equal(readRoomCode('/', `?roomId=${uuid}`), uuid);
    assert.equal(readRoomCode(`/room/${uuid}`, ''), uuid);
    assert.equal(readRoomCode('/room', '?code=XY99'), 'XY99');
  });

  test('no code, or a code that is not a room code', () => {
    assert.equal(readRoomCode('/', ''), null);
    assert.equal(readRoomCode('/library', ''), null);
    assert.equal(readRoomCode('/rooms/AB12', ''), null);
    assert.equal(readRoomCode('/', '?code='), null);
    assert.equal(readRoomCode('/', '?code=%3Cscript%3E'), null);
    assert.equal(readRoomCode('/room/a%20b', ''), null);
    assert.equal(readRoomCode('/', `?code=${'A'.repeat(13)}`), null, 'too long for a code');
    assert.equal(readRoomCode('/', '?code=AB1'), null, 'too short for a code');
    assert.equal(readRoomCode('/', '?code=AB_12'), null, 'letters and digits only');
    assert.equal(readRoomCode('/', '?code=AB-12'), null, 'a dash only inside a full room id');
    assert.equal(readRoomCode('/', '?code=بسم'), null);
  });
});

describe('isRoomId', () => {
  test('a room id (UUID) is joined by id, a code by code', () => {
    assert.equal(isRoomId('8124fceb-53a9-4955-816a-6f0b83f83284'), true);
    assert.equal(isRoomId('BYNYOL'), false);
    assert.equal(isRoomId('AB12CD'), false);
  });
});

describe('pending room code', () => {
  test('kept from the address, then taken once', () => {
    const store = memoryStorage();
    assert.equal(saveRoomCodeFromLocation({ pathname: '/room/AB12', search: '' }, store), 'AB12');
    assert.equal(store.map.get(PENDING_ROOM_CODE_KEY), 'AB12');
    assert.equal(peekPendingRoomCode(store), 'AB12');
    assert.equal(takePendingRoomCode(store), 'AB12');
    assert.equal(takePendingRoomCode(store), null);
  });

  test('an address without a code keeps the earlier invite', () => {
    const store = memoryStorage();
    saveRoomCodeFromLocation({ pathname: '/', search: '?code=KEEP1' }, store);
    assert.equal(saveRoomCodeFromLocation({ pathname: '/', search: '' }, store), null);
    assert.equal(peekPendingRoomCode(store), 'KEEP1');
  });

  test('no storage: nothing breaks', () => {
    assert.equal(saveRoomCodeFromLocation({ pathname: '/room/AB12', search: '' }, null), null);
    assert.equal(takePendingRoomCode(null), null);
  });
});

describe('AppContext uses the kept code', () => {
  const src = read('src/contexts/AppContext.tsx');

  test('the code is kept while the app first renders, before the address is rewritten', () => {
    const keep = src.indexOf('useState(() => saveRoomCodeFromLocation());');
    const rewrite = src.indexOf("window.history.replaceState({ view }, '', cleanPath);");
    assert.ok(keep > 0, 'kept in a state initializer');
    assert.ok(rewrite > 0);
    assert.ok(keep < rewrite, 'kept before the view sync that rewrites the address');
    assert.ok(keep < src.indexOf('const [view, setViewState]'), 'first thing in AppProvider');
  });

  test('joined once, after login', () => {
    assert.match(src, /const joinPendingRoom = \(\) => \{\s*if \(!playerName\) return;\s*const code = takePendingRoomCode\(\);[\s\S]{0,120}?if \(code\) handleJoinV1\(code, undefined, \{ byCode: !isRoomId\(code\) \}\);/);
    assert.match(src, /useEffect\(\(\) => \{\s*joinPendingRoom\(\);\s*\}, \[playerName\]\);/);
    // The old effect read the (already rewritten) address directly.
    assert.ok(!src.includes("// Check for 1v1 room ID in URL on mount"));
  });

  test('a join code is sent alone: the server looks up by id whenever roomId is sent', () => {
    assert.match(src, /const handleJoinV1 = async \(roomId: string, password\?: string, opts\?: \{ byCode\?: boolean; viaInvite\?: boolean \}\) => \{/);
    assert.match(src, /\.\.\.\(opts\?\.byCode \? \{ code: roomId \} : \{ roomId, code: roomId \}\),/);
    const api = read('api/1v1.ts');
    assert.match(api, /if \(targetId\) \{\s*query = query\.eq\('id', targetId\);\s*\} else \{\s*query = query\.ilike\('code', cleanCode\);/);
  });

  test('a /room/ address read at start goes through the kept code (no second join)', () => {
    const at = src.indexOf("if (rootSegment === 'room') {");
    const branch = src.slice(at, at + 900);
    assert.match(branch, /if \(typeof urlOrParams !== 'string'\) \{[\s\S]*?saveRoomCodeFromLocation\(\);[\s\S]*?joinPendingRoom\(\);\s*return;/);
    // In-app navigation (router.push('/room/<id>')) still joins directly.
    assert.match(branch, /handleJoinV1\(targetRoomId\)/);
  });
});
