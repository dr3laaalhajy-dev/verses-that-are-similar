/**
 * The images of the chat, stage 3 (docs/chat-images-design.md): the daily deletion. The database and B2 are small ones in memory.
 * What is due is decided inside SQL 52: scripts/chat-images-trial.ts tries it for real, on matin-test and the trial bucket.
 * Run: node --import tsx --test tests/chat-images-phase3.test.ts
 */
import { afterEach, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';

process.env.SUPABASE_URL ||= 'https://made-up.supabase.co';
process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'made-up';
const { purgeChatImages } = await import('../api/_lib/chatImageCleanup.js');

const DAY = 24 * 60 * 60 * 1000;
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
type Row = Record<string, any>;
const ENV: Record<string, string> = { B2_S3_ENDPOINT: 's3.made-up-001.backblazeb2.com', B2_BUCKET: 'made-up-test', B2_KEY_ID: 'made-up-id', B2_APPLICATION_KEY: 'made-up-secret' };
const real = { fetch: globalThis.fetch, error: console.error, env: { ...process.env } };

let images: Row[];
let usage: Row[];
/** name -> version */
let files: Map<string, string>;
/** What was done, in order: B2 and the rows. */
let steps: string[];
let lines: string[];
let broken: { b2?: (method: string, name: string) => number | undefined; db?: (what: string) => string | undefined };

/** Only what the cleanup uses. due: true on a row says that chat_images_take gives it. */
const db: any = {
  from(table: string) {
    const rows = () => (table === 'chat_images' ? images : usage);
    const tests: ((r: Row) => boolean)[] = [];
    let remove = false;
    let limit = Infinity;
    const q: any = {
      select: () => q, delete: () => { remove = true; return q; }, order: () => q, limit: (n: number) => { limit = n; return q; },
      eq: (c: string, v: any) => { tests.push((r) => r[c] === v); return q; }, is: (c: string, v: any) => q.eq(c, v), in: (c: string, v: any[]) => { tests.push((r) => v.includes(r[c])); return q; },
      gte: (c: string, v: any) => { tests.push((r) => r[c] >= v); return q; }, lt: (c: string, v: any) => { tests.push((r) => r[c] < v); return q; },
      then: (ok: any, no: any) => Promise.resolve().then(() => {
        const code = broken.db?.(`${remove ? 'delete' : 'select'} ${table}`);
        if (code) return { data: null, error: { code } };
        const found = rows().filter((r) => tests.every((t) => t(r))).slice(0, limit);
        if (remove) for (const r of found) { rows().splice(rows().indexOf(r), 1); if (r.id) steps.push(`row ${r.id}`); }
        return { data: remove ? null : found, error: null };
      }).then(ok, no),
    };
    return q;
  },
  async rpc(name: string, args: Row) {
    const code = broken.db?.(name);
    if (code) return { data: null, error: { code } };
    if (name === 'chat_images_take') {
      const due = images.filter((i) => i.due && !i.taken).slice(0, args.p_limit);
      for (const i of due) { i.taken = true; i.dropped = true; }
      return { data: due.map((i) => ({ ...i })), error: null };
    }
    assert.equal(name, 'chat_image_kept');
    const copy = images.find((i) => i.id === args.p_evidence && i.kind === 'evidence');
    if (copy) copy.version_id = args.p_version;
    return { data: Boolean(copy), error: null };
  },
};
const image = (over: Row = {}): Row => {
  const row = { id: randomUUID(), kind: 'live', version_id: 'v1', source_id: null, dropped: false, created_at: new Date().toISOString(), due: false, taken: false, ...over };
  images.push(row);
  if (row.version_id) files.set(`${row.kind}/${row.id}`, row.version_id);
  return row;
};

beforeEach(() => {
  [images, usage, files, steps, lines, broken] = [[], [], new Map(), [], [], {}];
  Object.assign(process.env, ENV);
  console.error = (...a: any[]) => { lines.push(a.join(' ')); };
  let copies = 0;
  globalThis.fetch = (async (input: any, init: any) => {
    const url = new URL(String(input));
    const name = url.pathname.replace(`/${ENV.B2_BUCKET}/`, '');
    const status = broken.b2?.(init.method, name);
    if (status) return new Response('', { status });
    if (init.method === 'DELETE') {
      steps.push(`file ${name.split('/')[1]}`);
      if (files.get(name) !== url.searchParams.get('versionId')) return new Response('', { status: 404 });
      files.delete(name);
      return new Response(null, { status: 204 });
    }
    const [, from, version] = /^\/[^/]+\/(.+)\?versionId=(.+)$/.exec(init.headers['x-amz-copy-source'])!;
    if (files.get(from) !== version) return new Response('', { status: 404 });
    copies += 1;
    files.set(name, `copy${copies}`);
    return new Response('<CopyObjectResult/>', { status: 200, headers: { 'x-amz-version-id': `copy${copies}` } });
  }) as any;
});
afterEach(() => {
  globalThis.fetch = real.fetch;
  console.error = real.error;
  for (const name of Object.keys(ENV)) { if (real.env[name] === undefined) delete process.env[name]; else process.env[name] = real.env[name]; }
});

describe('the daily deletion of the images', () => {
  test('the file first, then its row. What is not due stays', async () => {
    const [due, evidence, stays] = [image({ due: true }), image({ due: true, kind: 'evidence' }), image()];
    assert.deepEqual(await purgeChatImages(db), { deleted: 2, left: 0, copied: 0, failed: [] });
    for (const { id } of [due, evidence]) assert.ok(steps.indexOf(`file ${id}`) !== -1 && steps.indexOf(`file ${id}`) < steps.indexOf(`row ${id}`));
    assert.deepEqual(images.map((i) => i.id), [stays.id]);
    assert.deepEqual([...files.keys()], [`live/${stays.id}`]);
    assert.deepEqual(lines, []);
  });

  test('an upload that never finished has no file: only its row goes. A file that is gone already counts as deleted', async () => {
    const empty = image({ due: true, version_id: null });
    const lost = image({ due: true });
    files.clear();
    assert.equal((await purgeChatImages(db)).deleted, 2);
    assert.deepEqual([images.length, steps.includes(`file ${empty.id}`), steps.includes(`file ${lost.id}`)], [0, false, true]);
  });

  test('one file B2 refuses keeps its row, and stops no other. The next night it goes', async () => {
    const [bad, good] = [image({ due: true }), image({ due: true })];
    broken.b2 = (_m, name) => (name.endsWith(bad.id) ? 403 : undefined);
    assert.deepEqual(await purgeChatImages(db), { deleted: 1, left: 1, copied: 0, failed: ['files'] });
    assert.deepEqual(images.map((i) => i.id), [bad.id]);
    assert.ok(!files.has(`live/${good.id}`));
    broken = {}; bad.taken = false;
    assert.deepEqual(await purgeChatImages(db), { deleted: 1, left: 0, copied: 0, failed: [] });
    assert.deepEqual([images.length, files.size], [0, 0]);
  });

  test('the file went but its row did not: the next night finishes it', async () => {
    const row = image({ due: true });
    broken.db = (what) => (what === 'delete chat_images' ? '57014' : undefined);
    assert.deepEqual((await purgeChatImages(db)).left, 1);
    assert.deepEqual([files.size, images.length], [0, 1]);
    broken = {}; row.taken = false;
    assert.equal((await purgeChatImages(db)).deleted, 1);
  });

  test('many: in batches, all of them. With B2 down: one batch only, and one line in the log without a name or a version', async () => {
    for (let i = 0; i < 120; i += 1) image({ due: true });
    assert.deepEqual(await purgeChatImages(db), { deleted: 120, left: 0, copied: 0, failed: [] });
    const made = Array.from({ length: 120 }, () => image({ due: true, version_id: 'secret-version' }));
    broken.b2 = () => 503;
    assert.deepEqual(await purgeChatImages(db), { deleted: 0, left: 50, copied: 0, failed: ['files'] });
    assert.deepEqual(lines, ['[chatImages] files: 50 failed (b2 unavailable 503)']);
    assert.ok(!made.some((i) => lines.join().includes(i.id)));
  });

  test('without the variables of B2 nothing is lost', async () => {
    delete process.env.B2_KEY_ID;
    image({ due: true });
    assert.deepEqual(await purgeChatImages(db), { deleted: 0, left: 1, copied: 0, failed: ['files'] });
    assert.equal(images.length, 1);
  });

  test('before SQL 52: in silence. Another failure of the database is told, and never thrown', async () => {
    broken.db = (what) => (what.startsWith('chat_') ? 'PGRST202' : 'PGRST205');
    assert.deepEqual(await purgeChatImages(db), { deleted: 0, left: 0, copied: 0, failed: [] });
    assert.deepEqual(lines, []);
    broken.db = () => '57014';
    assert.deepEqual((await purgeChatImages(db)).failed, ['report copies', 'files', 'evidence of a year', 'daily counts']);
  });

  test('the daily counts are kept 60 days', async () => {
    const day = (n: number) => new Date(Date.now() - n * DAY).toISOString().slice(0, 10);
    usage = [{ day: day(0) }, { day: day(60) }, { day: day(61) }];
    await purgeChatImages(db);
    assert.deepEqual(usage.map((u) => u.day), [day(0), day(60)]);
  });
});

describe('the copy of a reported image that failed when it was reported', () => {
  const reported = (source: Row = {}, copy: Row = {}) => {
    const from = image(source);
    return { from, copy: image({ kind: 'evidence', version_id: null, source_id: from.id, ...copy }) };
  };
  test('is made at night, and its version is kept', async () => {
    const { from, copy } = reported();
    assert.deepEqual(await purgeChatImages(db), { deleted: 0, left: 0, copied: 1, failed: [] });
    assert.deepEqual([copy.version_id, files.get(`evidence/${copy.id}`), files.has(`live/${from.id}`)], ['copy1', 'copy1', true]);
  });
  test('B2 fails: it waits for the next night. A source that is deleted or was never uploaded is not asked for', async () => {
    const { copy } = reported();
    reported({ dropped: true }); reported({ version_id: null }); reported({}, { created_at: new Date(Date.now() - 61 * DAY).toISOString() });
    broken.b2 = () => 503;
    assert.deepEqual((await purgeChatImages(db)).failed, ['report copies']);
    assert.equal(copy.version_id, null);
    assert.match(lines[0], /report copies: 1 failed/);
    broken = {};
    assert.equal((await purgeChatImages(db)).copied, 1);
  });
  test('a copy whose version was not saved is deleted again: nothing would ever delete it', async () => {
    const { copy } = reported();
    broken.db = (what) => (what === 'chat_image_kept' ? '57014' : undefined);
    assert.deepEqual(await purgeChatImages(db), { deleted: 0, left: 0, copied: 0, failed: ['report copies'] });
    assert.deepEqual([copy.version_id, files.has(`evidence/${copy.id}`)], [null, false]);
  });
});

test('in cleanup-deleted it comes after the messages and the groups, and no switch stops it', () => {
  assert.match(read('api/notifications.ts'), /const oldImages = Promise\.all\(\[oldChat, oldGroups\]\)\.then\(\(\) => purgeChatImages\(supabaseAdmin\)\);/);
  assert.doesNotMatch(read('api/_lib/chatImageCleanup.ts'), /system_settings|chatImagesVisible/);
});
