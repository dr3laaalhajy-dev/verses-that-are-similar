/** The stone footsteps come from a private bucket through the server, and never lie in the repository. */
import { before, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');
let stored: Blob | null = null;
const asked: string[] = [];
let handler: any;

before(async () => {
  mock.module(new URL('../api/_lib/supabaseAdmin.ts', import.meta.url).href, {
    namedExports: {
      supabaseAdmin: { storage: { from: (bucket: string) => ({ download: async (file: string) => { asked.push(`${bucket}/${file}`); return stored ? { data: stored, error: null } : { data: null, error: { message: 'Object not found' } }; } }) } },
    },
  });
  handler = (await import('../api/settings.ts')).default;
});

const call = async (method = 'GET') => {
  const out: any = { headers: {}, statusCode: 0, body: null };
  const res: any = {
    setHeader(name: string, value: string) { out.headers[name] = value; },
    status(code: number) { this.statusCode = code; return this; },
    json(body: any) { out.body = body; return this; },
    end(body: any) { out.body = body; },
  };
  await handler({ method, query: { target: 'sound' }, headers: {} }, res);
  return { ...out, statusCode: res.statusCode };
};

describe('the stone footsteps', () => {
  it('are sent as they were stored, and kept by the CDN', async () => {
    stored = new Blob([Buffer.from('RIFF1234')]);
    const { statusCode, headers, body } = await call();
    assert.equal(statusCode, 200);
    assert.equal(headers['Content-Type'], 'audio/wav');
    assert.match(headers['Cache-Control'], /public.*s-maxage/);
    assert.equal(body.toString(), 'RIFF1234');
    assert.deepEqual(asked, ['game-sounds/stone_steps.wav']);
  });

  it('a missing file is a 404 that nobody keeps; only GET', async () => {
    stored = null;
    const missing = await call();
    assert.deepEqual([missing.statusCode, missing.headers['Cache-Control']], [404, 'no-store']);
    assert.equal((await call('POST')).statusCode, 405);
  });

  it('are not in the repository, and the scene asks the server for them', () => {
    assert.ok(!existsSync(join(root, 'public/durub-al-fajr/assets/audio/stone_steps.wav')));
    assert.match(readFileSync(join(root, '.gitignore'), 'utf8'), /^stone_steps\.wav$/m);
    assert.match(readFileSync(join(root, 'public/durub-al-fajr/js/game.js'), 'utf8'), /o==="stone_steps"\?fetch\("\/api\/settings\?target=sound"\)/);
  });
});
