import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  PLAYER_TOKEN_KEY,
  PLAYER_TOKEN_EXPIRES_KEY,
  SESSION_ENDED_NOTICE_KEY,
  SESSION_ENDED_MESSAGES,
  NATIVE_API_ORIGIN,
  savePlayerSession,
  replacePlayerSession,
  getPlayerToken,
  getPlayerTokenExpiresAt,
  hasPlayerToken,
  clearPlayerSession,
  logoutPlayerSession,
  endPlayerSessionLocally,
  takeSessionEndedMessage,
  readSessionEndCode,
  apiPathOf,
  withPlayerAuthorization,
  installApiFetch,
  __resetSessionEndingForTests,
  checkPlayerSession,
  startSessionChecks,
  SESSION_CHECK_MIN_INTERVAL_MS,
  __resetSessionCheckForTests,
  SESSION_END_PENDING_KEY,
  completePendingSessionEnd,
  setSessionEndedStateReset,
  isPlayerSessionEnding,
} from '../src/lib/playerSession.ts';

// A realistic-shaped fake token (43 base64url chars). Not a real credential.
const TOKEN = 'A'.repeat(20) + '_-' + 'b'.repeat(21);
const TOKEN_2 = 'Z'.repeat(43);
const EXPIRES = '2026-12-13T10:00:00.000Z';

class MemoryStorage {
  map = new Map<string, string>();
  getItem(k: string) {
    return this.map.has(k) ? this.map.get(k)! : null;
  }
  setItem(k: string, v: string) {
    this.map.set(k, String(v));
  }
  removeItem(k: string) {
    this.map.delete(k);
  }
  clear() {
    this.map.clear();
  }
}

// Capture everything written to the console so we can prove the token never appears.
const consoleMethods = ['log', 'info', 'warn', 'error', 'debug'] as const;
let consoleOutput: string[] = [];
const originals: Record<string, any> = {};
beforeEach(() => {
  consoleOutput = [];
  for (const m of consoleMethods) {
    originals[m] = (console as any)[m];
    (console as any)[m] = (...args: any[]) => {
      consoleOutput.push(args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' '));
    };
  }
  __resetSessionEndingForTests();
  __resetSessionCheckForTests();
});
afterEach(() => {
  for (const m of consoleMethods) (console as any)[m] = originals[m];
  for (const line of consoleOutput) {
    assert.ok(!line.includes(TOKEN) && !line.includes(TOKEN_2), 'token must never be printed to the console');
  }
});

function jsonResponse(status: number, body: any): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

function fakeTarget(responder: (url: string, init?: RequestInit) => Response | Promise<Response>) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const target: any = {
    location: { origin: 'https://preview.example.test' },
    fetch: async (input: any, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.href ?? input.url;
      calls.push({ url, init });
      return responder(url, init);
    },
  };
  return { target, calls };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

function authOf(init?: RequestInit): string | null {
  return new Headers(init?.headers ?? undefined).get('authorization');
}

describe('storage: save / read / clear', () => {
  it('saves token and expiry from a login/register response and reads them back', () => {
    const s = new MemoryStorage();
    assert.equal(savePlayerSession({ player: {}, playerToken: TOKEN, playerTokenExpiresAt: EXPIRES }, s), true);
    assert.equal(getPlayerToken(s), TOKEN);
    assert.equal(getPlayerTokenExpiresAt(s), EXPIRES);
    assert.equal(hasPlayerToken(s), true);
    assert.deepEqual([...s.map.keys()].sort(), [PLAYER_TOKEN_EXPIRES_KEY, PLAYER_TOKEN_KEY].sort());
  });

  it('ignores missing or malformed tokens', () => {
    const s = new MemoryStorage();
    for (const bad of [undefined, null, '', 'short', TOKEN + 'x', 'A'.repeat(42) + '=', 123, { t: TOKEN }]) {
      assert.equal(savePlayerSession({ playerToken: bad }, s), false);
    }
    assert.equal(s.map.size, 0);
    assert.equal(getPlayerToken(s), null);
  });

  it('drops an invalid expiry but keeps the token', () => {
    const s = new MemoryStorage();
    s.setItem(PLAYER_TOKEN_EXPIRES_KEY, EXPIRES);
    assert.equal(savePlayerSession({ playerToken: TOKEN, playerTokenExpiresAt: 'not a date' }, s), true);
    assert.equal(getPlayerTokenExpiresAt(s), null);
  });

  it('a corrupted stored value is not returned as a token', () => {
    const s = new MemoryStorage();
    s.setItem(PLAYER_TOKEN_KEY, 'garbage value');
    assert.equal(getPlayerToken(s), null);
  });

  it('clearPlayerSession removes only the token keys', () => {
    const s = new MemoryStorage();
    s.setItem('quran_player_name', 'x');
    savePlayerSession({ playerToken: TOKEN, playerTokenExpiresAt: EXPIRES }, s);
    clearPlayerSession(s);
    assert.equal(getPlayerToken(s), null);
    assert.equal(getPlayerTokenExpiresAt(s), null);
    assert.equal(s.getItem('quran_player_name'), 'x');
  });

  it('replacePlayerSession clears an old token when the server sent none', () => {
    const s = new MemoryStorage();
    savePlayerSession({ playerToken: TOKEN }, s);
    assert.equal(replacePlayerSession({ player: {} }, s), false);
    assert.equal(getPlayerToken(s), null);
    assert.equal(replacePlayerSession({ playerToken: TOKEN_2 }, s), true);
    assert.equal(getPlayerToken(s), TOKEN_2);
  });

  it('a storage that throws never breaks the app', () => {
    const throwing: any = {
      getItem() { throw new Error('denied'); },
      setItem() { throw new Error('denied'); },
      removeItem() { throw new Error('denied'); },
    };
    assert.equal(savePlayerSession({ playerToken: TOKEN }, throwing), false);
    assert.equal(getPlayerToken(throwing), null);
    assert.doesNotThrow(() => clearPlayerSession(throwing));
    assert.equal(getPlayerToken(null), null);
  });
});

describe('fetch wrapper helpers', () => {
  it('apiPathOf accepts only the app API', () => {
    const origin = 'https://preview.example.test';
    assert.equal(apiPathOf('/api/player-score', origin), '/api/player-score');
    assert.equal(apiPathOf(`${origin}/api/x?y=1`, origin), '/api/x?y=1');
    assert.equal(apiPathOf(`${NATIVE_API_ORIGIN}/api/x`, origin), '/api/x');
    assert.equal(apiPathOf('https://api.alquran.cloud/v1/ayah/1', origin), null);
    assert.equal(apiPathOf('https://evil.test/api/x', origin), null);
    assert.equal(apiPathOf('/apix', origin), null);
    assert.equal(apiPathOf('/assets/a.png', origin), null);
  });

  it('withPlayerAuthorization adds the Bearer header and keeps other headers', () => {
    const { init, attached } = withPlayerAuthorization(
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' },
      TOKEN
    );
    assert.equal(attached, true);
    assert.equal(authOf(init), `Bearer ${TOKEN}`);
    assert.equal(new Headers(init!.headers).get('content-type'), 'application/json');
    assert.equal(init!.method, 'POST');
    assert.equal(init!.body, '{}');
    assert.ok(!(init!.headers instanceof Headers), 'headers are a plain object (CapacitorHttp friendly)');
  });

  it('never overrides an Authorization header set by the caller (admin token)', () => {
    const own = { headers: { Authorization: 'Bearer admin-jwt' } };
    const r1 = withPlayerAuthorization(own, TOKEN);
    assert.equal(r1.attached, false);
    assert.equal(r1.init, own);
    const r2 = withPlayerAuthorization({ headers: new Headers({ authorization: 'Bearer admin-jwt' }) }, TOKEN);
    assert.equal(r2.attached, false);
  });

  it('no token: request unchanged', () => {
    const init = { method: 'GET' };
    assert.deepEqual(withPlayerAuthorization(init, null), { init, attached: false });
    assert.deepEqual(withPlayerAuthorization(undefined, null), { init: undefined, attached: false });
  });

  it('readSessionEndCode only recognises the two codes on a 401', async () => {
    assert.equal(await readSessionEndCode(jsonResponse(401, { code: 'SESSION_REPLACED' })), 'SESSION_REPLACED');
    assert.equal(await readSessionEndCode(jsonResponse(401, { code: 'SESSION_INVALID' })), 'SESSION_INVALID');
    assert.equal(await readSessionEndCode(jsonResponse(401, { message: 'Invalid token' })), null);
    assert.equal(await readSessionEndCode(jsonResponse(403, { code: 'SESSION_INVALID' })), null);
    assert.equal(await readSessionEndCode(new Response('not json', { status: 401 })), null);
  });
});

describe('installApiFetch', () => {
  it('sends the token to /api/* only', async () => {
    const s = new MemoryStorage();
    savePlayerSession({ playerToken: TOKEN }, s);
    const { target, calls } = fakeTarget(() => jsonResponse(200, { ok: true }));
    installApiFetch(target, { storage: s, onSessionEnded: () => assert.fail('must not end') });

    await target.fetch('/api/player-score', { method: 'POST', headers: { 'Content-Type': 'application/json' } });
    await target.fetch('https://api.alquran.cloud/v1/ayah/1');
    await target.fetch(new URL('https://preview.example.test/api/settings'));

    assert.equal(authOf(calls[0].init), `Bearer ${TOKEN}`);
    assert.equal(new Headers(calls[0].init!.headers).get('content-type'), 'application/json');
    assert.equal(authOf(calls[1].init), null, 'external sites never get the token');
    assert.equal(authOf(calls[2].init), `Bearer ${TOKEN}`);
    for (const c of calls) assert.ok(!c.url.includes(TOKEN), 'token never in the URL');
  });

  it('native app: /api/* goes to the live server, with the token', async () => {
    const s = new MemoryStorage();
    savePlayerSession({ playerToken: TOKEN }, s);
    const { target, calls } = fakeTarget(() => jsonResponse(200, {}));
    installApiFetch(target, { storage: s, isNative: () => true });
    await target.fetch('/api/friends?action=list');
    assert.equal(calls[0].url, `${NATIVE_API_ORIGIN}/api/friends?action=list`);
    assert.equal(authOf(calls[0].init), `Bearer ${TOKEN}`);
  });

  it('web: /api/* stays relative', async () => {
    const { target, calls } = fakeTarget(() => jsonResponse(200, {}));
    installApiFetch(target, { storage: new MemoryStorage(), isNative: () => false });
    await target.fetch('/api/settings');
    assert.equal(calls[0].url, '/api/settings');
  });

  it('old app version (no token): no header, and a 401 never logs the player out', async () => {
    let ended = 0;
    const { target, calls } = fakeTarget(() => jsonResponse(401, { code: 'SESSION_INVALID' }));
    installApiFetch(target, { storage: new MemoryStorage(), onSessionEnded: () => ended++ });
    const res = await target.fetch('/api/player-score');
    await flush();
    assert.equal(authOf(calls[0].init), null);
    assert.equal(res.status, 401);
    assert.equal(ended, 0);
  });

  it('signed-in player without a token: the tokenRequired 401 ends the session', async () => {
    const s = new MemoryStorage();
    s.setItem('quran_player_id', '42');
    const ended: string[] = [];
    const { target, calls } = fakeTarget(() => jsonResponse(401, { code: 'SESSION_INVALID', tokenRequired: true }));
    installApiFetch(target, { storage: s, onSessionEnded: (c) => ended.push(c) });
    const res = await target.fetch('/api/player-score');
    await flush();
    assert.equal(authOf(calls[0].init), null);
    assert.equal(res.status, 401);
    assert.deepEqual(ended, ['SESSION_INVALID']);
  });

  it('signed-in player without a token: a plain SESSION_INVALID (switch off) never ends the session', async () => {
    const s = new MemoryStorage();
    s.setItem('quran_unique_player_id', 'p-1');
    let ended = 0;
    let next: Response = jsonResponse(200, {});
    const { target } = fakeTarget(() => next);
    installApiFetch(target, { storage: s, onSessionEnded: () => ended++ });
    await target.fetch('/api/player-score');
    next = jsonResponse(401, { code: 'SESSION_INVALID' });
    await target.fetch('/api/notifications?action=sync-preferences');
    next = jsonResponse(401, { message: 'Invalid token' });
    await target.fetch('/api/player-score');
    next = jsonResponse(401, { code: 'SESSION_REPLACED', tokenRequired: true });
    await target.fetch('/api/player-score');
    next = jsonResponse(401, { code: 'SESSION_INVALID', tokenRequired: true });
    await target.fetch('/api/admin?action=reports', { headers: { Authorization: 'Bearer admin-token' } });
    await flush();
    assert.equal(ended, 0);
  });

  it('tokenless refusal that arrives after another tab signed in does not end the new session', async () => {
    const s = new MemoryStorage();
    s.setItem('quran_player_id', '42');
    let ended = 0;
    const { target } = fakeTarget(() => {
      savePlayerSession({ playerToken: TOKEN }, s); // another tab signs in meanwhile
      return jsonResponse(401, { code: 'SESSION_INVALID', tokenRequired: true });
    });
    installApiFetch(target, { storage: s, onSessionEnded: () => ended++ });
    await target.fetch('/api/player-score');
    await flush();
    assert.equal(ended, 0);
    assert.equal(getPlayerToken(s), TOKEN);
  });

  it('a no-player visitor without a token is never signed out', async () => {
    let ended = 0;
    const { target } = fakeTarget(() => jsonResponse(401, { code: 'SESSION_INVALID', tokenRequired: true }));
    installApiFetch(target, { storage: new MemoryStorage(), onSessionEnded: () => ended++ });
    await target.fetch('/api/player-score');
    await flush();
    assert.equal(ended, 0);
  });

  for (const code of ['SESSION_REPLACED', 'SESSION_INVALID'] as const) {
    it(`401 ${code} with a token ends the session, and the caller can still read the body`, async () => {
      const s = new MemoryStorage();
      savePlayerSession({ playerToken: TOKEN }, s);
      const ended: string[] = [];
      const { target } = fakeTarget(() => jsonResponse(401, { code }));
      installApiFetch(target, { storage: s, onSessionEnded: (c) => ended.push(c) });
      const res = await target.fetch('/api/player-score');
      assert.deepEqual(await res.json(), { code });
      await flush();
      assert.deepEqual(ended, [code]);
    });
  }

  it('other 401s (wrong password, admin token) do not end the player session', async () => {
    const s = new MemoryStorage();
    savePlayerSession({ playerToken: TOKEN }, s);
    let ended = 0;
    const { target } = fakeTarget(() => jsonResponse(401, { message: 'Invalid token' }));
    installApiFetch(target, { storage: s, onSessionEnded: () => ended++ });
    await target.fetch('/api/player-register', { method: 'POST', body: '{}' });
    await target.fetch('/api/admin?action=me', { headers: { Authorization: 'Bearer admin-jwt' } });
    await flush();
    assert.equal(ended, 0);
  });

  it('a 401 with a session code on an admin request (own header) is ignored', async () => {
    const s = new MemoryStorage();
    savePlayerSession({ playerToken: TOKEN }, s);
    let ended = 0;
    const { target, calls } = fakeTarget(() => jsonResponse(401, { code: 'SESSION_INVALID' }));
    installApiFetch(target, { storage: s, onSessionEnded: () => ended++ });
    await target.fetch('/api/admin?action=me', { headers: { Authorization: 'Bearer admin-jwt' } });
    await flush();
    assert.equal(authOf(calls[0].init), 'Bearer admin-jwt');
    assert.equal(ended, 0);
  });

  it('installs only once', async () => {
    const s = new MemoryStorage();
    savePlayerSession({ playerToken: TOKEN }, s);
    const { target, calls } = fakeTarget(() => jsonResponse(200, {}));
    installApiFetch(target, { storage: s, isNative: () => true });
    installApiFetch(target, { storage: s, isNative: () => true });
    await target.fetch('/api/x');
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, `${NATIVE_API_ORIGIN}/api/x`);
  });

  it('network errors are passed to the caller unchanged', async () => {
    const { target } = fakeTarget(() => Promise.reject(new TypeError('offline')));
    installApiFetch(target, { storage: new MemoryStorage() });
    await assert.rejects(target.fetch('/api/x'), /offline/);
  });
});

describe('forced logout on this device', () => {
  it('clears the token and local player data, remembers the message and goes to /login', () => {
    const local = new MemoryStorage();
    const session = new MemoryStorage();
    savePlayerSession({ playerToken: TOKEN }, local);
    local.setItem('quran_player_name', 'لاعب');
    session.setItem('something', '1');
    const redirects: string[] = [];

    assert.equal(endPlayerSessionLocally('SESSION_REPLACED', { local, session, redirect: (p) => redirects.push(p) }), true);
    assert.equal(getPlayerToken(local), null);
    assert.equal(local.map.size, 0);
    assert.deepEqual(
      [...session.map.entries()].sort(),
      [[SESSION_ENDED_NOTICE_KEY, 'SESSION_REPLACED'], [SESSION_END_PENDING_KEY, '1']].sort()
    );
    assert.deepEqual(redirects, ['/login']);
  });

  it('runs only once even if several requests fail together', () => {
    const redirects: string[] = [];
    const deps = { local: new MemoryStorage(), session: new MemoryStorage(), redirect: (p: string) => redirects.push(p) };
    endPlayerSessionLocally('SESSION_INVALID', deps);
    assert.equal(endPlayerSessionLocally('SESSION_REPLACED', deps), false);
    assert.deepEqual(redirects, ['/login']);
    assert.equal(deps.session.getItem(SESSION_ENDED_NOTICE_KEY), 'SESSION_INVALID');
  });

  it('shows the exact Arabic message once', () => {
    const session = new MemoryStorage();
    session.setItem(SESSION_ENDED_NOTICE_KEY, 'SESSION_REPLACED');
    assert.equal(takeSessionEndedMessage(session), 'تم تسجيل دخولك من جهاز آخر، لذلك تم تسجيل خروجك من هذا الجهاز.');
    assert.equal(takeSessionEndedMessage(session), null);

    session.setItem(SESSION_ENDED_NOTICE_KEY, 'SESSION_INVALID');
    assert.equal(takeSessionEndedMessage(session), 'انتهت جلستك، الرجاء تسجيل الدخول من جديد.');

    session.setItem(SESSION_ENDED_NOTICE_KEY, 'whatever');
    assert.equal(takeSessionEndedMessage(session), null);
    assert.equal(session.getItem(SESSION_ENDED_NOTICE_KEY), null);
    assert.equal(SESSION_ENDED_MESSAGES.SESSION_INVALID, 'انتهت جلستك، الرجاء تسجيل الدخول من جديد.');
  });

  it('unknown codes do nothing', () => {
    const local = new MemoryStorage();
    savePlayerSession({ playerToken: TOKEN }, local);
    assert.equal(endPlayerSessionLocally('NOPE' as any, { local, session: new MemoryStorage(), redirect: () => assert.fail() }), false);
    assert.equal(getPlayerToken(local), TOKEN);
  });

  it('end to end: wrapper + 401 SESSION_REPLACED + default handler', async () => {
    const local = new MemoryStorage();
    const session = new MemoryStorage();
    savePlayerSession({ playerToken: TOKEN }, local);
    const redirects: string[] = [];
    const { target } = fakeTarget(() => jsonResponse(401, { code: 'SESSION_REPLACED' }));
    installApiFetch(target, {
      storage: local,
      onSessionEnded: (code) => endPlayerSessionLocally(code, { local, session, redirect: (p) => redirects.push(p) }),
    });
    await target.fetch('/api/player-score');
    await flush();
    assert.equal(getPlayerToken(local), null);
    assert.deepEqual(redirects, ['/login']);
    assert.equal(takeSessionEndedMessage(session), SESSION_ENDED_MESSAGES.SESSION_REPLACED);
  });
});

describe('forced logout keeps the device id and the offline queue', () => {
  beforeEach(() => __resetSessionEndingForTests());

  it('both cleanup passes keep matin_login_device and quran_offline_sync_queue', () => {
    const local = new MemoryStorage();
    const session = new MemoryStorage();
    const queue = JSON.stringify([{ id: 'sync_1', type: 'CERTIFICATE', payload: { user_id: 'p-1' } }]);
    local.setItem('matin_login_device', '123e4567-e89b-42d3-a456-426614174000');
    local.setItem('quran_offline_sync_queue', queue);
    local.setItem('quran_player_id', '42');
    savePlayerSession({ playerToken: TOKEN }, local);

    endPlayerSessionLocally('SESSION_INVALID', { local, session, redirect: () => {} });
    assert.equal(local.getItem('quran_player_id'), null);
    assert.equal(getPlayerToken(local), null);
    assert.equal(local.getItem('matin_login_device'), '123e4567-e89b-42d3-a456-426614174000');
    assert.equal(local.getItem('quran_offline_sync_queue'), queue);

    local.setItem('quran_player_id', '42'); // late write from the old page
    assert.equal(completePendingSessionEnd(local, session), true);
    assert.equal(local.getItem('quran_player_id'), null);
    assert.equal(local.getItem('matin_login_device'), '123e4567-e89b-42d3-a456-426614174000');
    assert.equal(local.getItem('quran_offline_sync_queue'), queue);
  });
});

describe('logout', () => {
  it("calls action 'logout' with the token, then clears it", async () => {
    const s = new MemoryStorage();
    savePlayerSession({ playerToken: TOKEN, playerTokenExpiresAt: EXPIRES }, s);
    const calls: { url: string; init: any }[] = [];
    await logoutPlayerSession({
      storage: s,
      fetchImpl: (async (url: any, init: any) => {
        calls.push({ url, init });
        return jsonResponse(200, { success: true });
      }) as any,
    });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, '/api/player-register');
    assert.equal(calls[0].init.method, 'POST');
    assert.deepEqual(JSON.parse(calls[0].init.body), { action: 'logout' });
    assert.equal(authOf(calls[0].init), `Bearer ${TOKEN}`);
    assert.ok(!calls[0].init.body.includes(TOKEN), 'token only in the header');
    assert.equal(getPlayerToken(s), null);
    assert.equal(getPlayerTokenExpiresAt(s), null);
  });

  it('clears the token even if the request fails', async () => {
    const s = new MemoryStorage();
    savePlayerSession({ playerToken: TOKEN }, s);
    await logoutPlayerSession({ storage: s, fetchImpl: (async () => { throw new TypeError('offline'); }) as any });
    assert.equal(getPlayerToken(s), null);
  });

  it('clears the token even if the server answers with an error', async () => {
    const s = new MemoryStorage();
    savePlayerSession({ playerToken: TOKEN }, s);
    await logoutPlayerSession({ storage: s, fetchImpl: (async () => jsonResponse(500, {})) as any });
    assert.equal(getPlayerToken(s), null);
  });

  it('gives up after the timeout and still clears', async () => {
    const s = new MemoryStorage();
    savePlayerSession({ playerToken: TOKEN }, s);
    const hang = ((_u: any, init: any) =>
      new Promise((_r, reject) => init.signal.addEventListener('abort', () => reject(new Error('aborted'))))) as any;
    await logoutPlayerSession({ storage: s, fetchImpl: hang, timeoutMs: 20 });
    assert.equal(getPlayerToken(s), null);
  });

  it('no token (old app version): no request', async () => {
    let called = 0;
    await logoutPlayerSession({ storage: new MemoryStorage(), fetchImpl: (async () => { called++; return jsonResponse(200, {}); }) as any });
    assert.equal(called, 0);
  });
});

describe('the token stays in one place', () => {
  it('only src/lib/playerSession.ts touches the token storage keys', async () => {
    const { readFileSync, readdirSync, statSync } = await import('node:fs');
    const { join } = await import('node:path');
    const { fileURLToPath } = await import('node:url');
    const root = fileURLToPath(new URL('../src', import.meta.url));
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const p = join(dir, name);
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.(ts|tsx)$/.test(name) && !p.endsWith(join('lib', 'playerSession.ts'))) {
          const text = readFileSync(p, 'utf8');
          if (text.includes(PLAYER_TOKEN_KEY) || /playerToken\b/.test(text)) offenders.push(p);
        }
      }
    };
    walk(root);
    assert.deepEqual(offenders, []);
  });

  it('the helper never calls console', async () => {
    const { readFileSync } = await import('node:fs');
    const { fileURLToPath } = await import('node:url');
    const src = readFileSync(fileURLToPath(new URL('../src/lib/playerSession.ts', import.meta.url)), 'utf8');
    assert.equal(/console\./.test(src), false);
  });
});

describe('check-session (client)', () => {
  function setup(responder: (url: string, init?: RequestInit) => Response | Promise<Response>) {
    const local = new MemoryStorage();
    const session = new MemoryStorage();
    savePlayerSession({ playerToken: TOKEN }, local);
    const ended: string[] = [];
    const { target, calls } = fakeTarget(responder);
    installApiFetch(target, {
      storage: local,
      onSessionEnded: (code) => {
        ended.push(code);
        endPlayerSessionLocally(code, { local, session, redirect: () => {} });
      },
    });
    let clock = 1_000_000;
    const deps = { fetchImpl: (u: string, i?: RequestInit) => target.fetch(u, i), storage: local, now: () => clock };
    return { local, session, ended, calls, deps, advance: (ms: number) => (clock += ms) };
  }

  it('sends action check-session through the wrapper, with the token in the header', async () => {
    const t = setup(() => jsonResponse(200, { ok: true }));
    assert.equal(await checkPlayerSession(t.deps), 'ok');
    assert.equal(t.calls.length, 1);
    assert.equal(t.calls[0].url, '/api/player-register');
    assert.equal(t.calls[0].init!.method, 'POST');
    assert.deepEqual(JSON.parse(String(t.calls[0].init!.body)), { action: 'check-session' });
    assert.equal(authOf(t.calls[0].init), `Bearer ${TOKEN}`);
    assert.deepEqual(t.ended, []);
    assert.equal(getPlayerToken(t.local), TOKEN);
  });

  for (const code of ['SESSION_REPLACED', 'SESSION_INVALID'] as const) {
    it(`401 ${code}: the player is logged out with the matching message`, async () => {
      const t = setup(() => jsonResponse(401, { code }));
      assert.equal(await checkPlayerSession(t.deps), 'ended');
      await flush();
      assert.deepEqual(t.ended, [code]);
      assert.equal(getPlayerToken(t.local), null);
      assert.equal(takeSessionEndedMessage(t.session), SESSION_ENDED_MESSAGES[code]);
    });
  }

  it('network failure never logs the player out', async () => {
    const t = setup(() => Promise.reject(new TypeError('Failed to fetch')));
    assert.equal(await checkPlayerSession(t.deps), 'error');
    await flush();
    assert.deepEqual(t.ended, []);
    assert.equal(getPlayerToken(t.local), TOKEN);
  });

  it('server errors and other 401s never log the player out', async () => {
    for (const res of [jsonResponse(500, { error: 'x' }), jsonResponse(401, { message: 'nope' }), new Response('<html>', { status: 502 })]) {
      __resetSessionCheckForTests();
      const t = setup(() => res);
      assert.equal(await checkPlayerSession(t.deps), 'error');
      await flush();
      assert.deepEqual(t.ended, []);
      assert.equal(getPlayerToken(t.local), TOKEN);
    }
  });

  it('no stored token (old app): no request at all', async () => {
    let called = 0;
    const r = await checkPlayerSession({
      storage: new MemoryStorage(),
      fetchImpl: async () => { called++; return jsonResponse(200, {}); },
    });
    assert.equal(r, 'skipped');
    assert.equal(called, 0);
  });

  it('at most one call per 30 seconds (also after a failure)', async () => {
    assert.equal(SESSION_CHECK_MIN_INTERVAL_MS, 30_000);
    let fail = true;
    const t = setup(() => (fail ? Promise.reject(new TypeError('offline')) : jsonResponse(200, { ok: true })));
    assert.equal(await checkPlayerSession(t.deps), 'error');
    fail = false;
    assert.equal(await checkPlayerSession(t.deps), 'skipped');
    t.advance(29_999);
    assert.equal(await checkPlayerSession(t.deps), 'skipped');
    t.advance(1);
    assert.equal(await checkPlayerSession(t.deps), 'ok');
    assert.equal(await checkPlayerSession(t.deps), 'skipped');
    assert.equal(t.calls.length, 2);
  });
});

describe('startSessionChecks', () => {
  function fakeWindow(withAppPlugin = false) {
    const listeners: Record<string, Function[]> = {};
    const appListeners: Function[] = [];
    const doc: any = {
      visibilityState: 'visible',
      addEventListener: (name: string, fn: Function) => (listeners[name] ||= []).push(fn),
    };
    const win: any = { document: doc };
    if (withAppPlugin) {
      win.Capacitor = { Plugins: { App: { addListener: (name: string, fn: Function) => name === 'appStateChange' && appListeners.push(fn) } } };
    }
    const fire = (name: string) => (listeners[name] || []).forEach((fn) => fn());
    return { win, doc, fire, appListeners };
  }

  it('checks once at start, then only when the app becomes visible / resumes', () => {
    const { win, doc, fire } = fakeWindow();
    let runs = 0;
    startSessionChecks(win, async () => { runs++; });
    assert.equal(runs, 1, 'at start');
    doc.visibilityState = 'hidden';
    fire('visibilitychange');
    assert.equal(runs, 1, 'going to background does not check');
    doc.visibilityState = 'visible';
    fire('visibilitychange');
    assert.equal(runs, 2);
    fire('resume');
    assert.equal(runs, 3, 'Capacitor native resume event');
  });

  it('uses the Capacitor App plugin appStateChange when available', () => {
    const { win, appListeners } = fakeWindow(true);
    let runs = 0;
    startSessionChecks(win, async () => { runs++; });
    assert.equal(appListeners.length, 1);
    appListeners[0]({ isActive: false });
    assert.equal(runs, 1);
    appListeners[0]({ isActive: true });
    assert.equal(runs, 2);
  });

  it('installs listeners only once and never polls', async () => {
    const { win, fire } = fakeWindow();
    let runs = 0;
    startSessionChecks(win, async () => { runs++; });
    startSessionChecks(win, async () => { runs += 100; });
    await new Promise((r) => setTimeout(r, 50));
    assert.equal(runs, 1);
    fire('resume');
    assert.equal(runs, 2);
  });

  it('a failing check never throws out of the listener', () => {
    const { win, fire } = fakeWindow();
    startSessionChecks(win, () => Promise.reject(new Error('boom')));
    assert.doesNotThrow(() => fire('resume'));
  });

  it('the helper has no timers for session checks (no polling)', async () => {
    const { readFileSync } = await import('node:fs');
    const { fileURLToPath } = await import('node:url');
    const src = readFileSync(fileURLToPath(new URL('../src/lib/playerSession.ts', import.meta.url)), 'utf8');
    assert.equal(/setInterval/.test(src), false);
  });
});

describe('regression: forced logout must not leave the player signed in', () => {
  // Preview bug: after SESSION_REPLACED the message appeared but the player stayed in the app.
  // Cause: code still running on the old page (e.g. refreshUserProfile resolving late) wrote
  // quran_player_name back after the wipe, and the next page load read it.

  for (const code of ['SESSION_REPLACED', 'SESSION_INVALID'] as const) {
    it(`${code}: late writes from the old page are wiped on the next load; message shown once`, () => {
      const local = new MemoryStorage();
      const session = new MemoryStorage();
      savePlayerSession({ playerToken: TOKEN }, local);
      local.setItem('quran_player_name', 'لاعب');
      local.setItem('quran_player_username', 'player1');

      endPlayerSessionLocally(code, { local, session, redirect: () => {} });
      assert.equal(local.map.size, 0);

      // The old page is still alive for a moment and writes the player back:
      local.setItem('quran_player_name', 'لاعب');
      local.setItem('quran_player_username', 'player1');
      local.setItem('quran_player_id', '7');

      // Next page load (/login), before React reads storage:
      assert.equal(completePendingSessionEnd(local, session), true);
      assert.equal(local.getItem('quran_player_name'), null);
      assert.equal(local.getItem('quran_player_username'), null);
      assert.equal(local.map.size, 0);
      assert.equal(getPlayerToken(local), null);

      // The message is still there for AppContext, exactly once:
      assert.equal(takeSessionEndedMessage(session), SESSION_ENDED_MESSAGES[code]);
      assert.equal(takeSessionEndedMessage(session), null);
    });
  }

  it('the wipe happens only once: a new login after that is kept', () => {
    const local = new MemoryStorage();
    const session = new MemoryStorage();
    endPlayerSessionLocally('SESSION_REPLACED', { local, session, redirect: () => {} });
    completePendingSessionEnd(local, session);
    // The player logs in again on this page, then reloads:
    savePlayerSession({ playerToken: TOKEN_2 }, local);
    local.setItem('quran_player_name', 'لاعب');
    assert.equal(completePendingSessionEnd(local, session), false);
    assert.equal(getPlayerToken(local), TOKEN_2);
    assert.equal(local.getItem('quran_player_name'), 'لاعب');
  });

  it('a normal start (no forced logout) never wipes anything', () => {
    const local = new MemoryStorage();
    local.setItem('quran_player_name', 'لاعب');
    savePlayerSession({ playerToken: TOKEN }, local);
    assert.equal(completePendingSessionEnd(local, new MemoryStorage()), false);
    assert.equal(local.getItem('quran_player_name'), 'لاعب');
    assert.equal(getPlayerToken(local), TOKEN);
  });

  it('resets the app state (registered by AppContext) once, before redirecting', () => {
    const order: string[] = [];
    const unregister = setSessionEndedStateReset(() => order.push('reset-state'));
    endPlayerSessionLocally('SESSION_INVALID', {
      local: new MemoryStorage(),
      session: new MemoryStorage(),
      redirect: (p) => order.push(`redirect:${p}`),
    });
    endPlayerSessionLocally('SESSION_INVALID', { local: new MemoryStorage(), session: new MemoryStorage(), redirect: () => order.push('again') });
    assert.deepEqual(order, ['reset-state', 'redirect:/login']);
    assert.equal(isPlayerSessionEnding(), true);
    unregister();
  });

  it('a failing state reset still clears storage and redirects', () => {
    setSessionEndedStateReset(() => { throw new Error('boom'); });
    const local = new MemoryStorage();
    savePlayerSession({ playerToken: TOKEN }, local);
    const redirects: string[] = [];
    endPlayerSessionLocally('SESSION_REPLACED', { local, session: new MemoryStorage(), redirect: (p) => redirects.push(p) });
    assert.equal(getPlayerToken(local), null);
    assert.deepEqual(redirects, ['/login']);
  });

  it('unregister only removes its own reset', () => {
    const calls: string[] = [];
    const off1 = setSessionEndedStateReset(() => calls.push('first'));
    setSessionEndedStateReset(() => calls.push('second'));
    off1(); // stale unregister (e.g. React re-ran the effect) must not remove the newer one
    endPlayerSessionLocally('SESSION_REPLACED', { local: new MemoryStorage(), session: new MemoryStorage(), redirect: () => {} });
    assert.deepEqual(calls, ['second']);
  });

  it('wiring: main.tsx wipes before rendering; AppContext registers its state reset', async () => {
    const { readFileSync } = await import('node:fs');
    const { fileURLToPath } = await import('node:url');
    const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');
    const main = read('../src/main.tsx');
    const wipeAt = main.indexOf('completePendingSessionEnd();');
    assert.ok(wipeAt > 0, 'main.tsx calls completePendingSessionEnd()');
    assert.ok(wipeAt < main.indexOf('createRoot('), 'before React renders');
    assert.ok(wipeAt < main.indexOf('startSessionChecks(window)'), 'before session checks start');
    const ctx = read('../src/contexts/AppContext.tsx');
    assert.match(ctx, /setSessionEndedStateReset\(resetPlayerState\)/);
    assert.match(ctx, /const handlePlayerLogout = useCallback\(async \(\) => \{[\s\S]{0,300}resetPlayerState\(\);/);
  });
});
