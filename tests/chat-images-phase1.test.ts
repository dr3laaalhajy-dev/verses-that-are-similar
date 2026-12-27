/**
 * The images of the chat, stage 1 (docs/chat-images-design.md): the calls to B2, the encryption of an image, and the
 * check of its bytes. Offline: fetch is a small bucket in memory, and the keys are made up or the examples of AWS.
 * Run: node --import tsx --test tests/chat-images-phase1.test.ts
 */
import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { B2Error, EVIDENCE_PREFIX, LIVE_PREFIX, b2Ready, copyFile, deleteFile, getPart, putFile, signedHeaders } from '../api/_lib/b2Storage.js';
import { SEAL_BYTES, openImagePart, partRange, sealImage } from '../api/_lib/chatImageCrypto.js';
import { FULL_IMAGE, THUMB_IMAGE, cleanJpeg } from '../api/_lib/chatImageFile.js';

const signatureOf = (headers: Record<string, string>) => /Signature=([0-9a-f]{64})$/.exec(headers.Authorization)?.[1];

describe('the signature is the one of the examples AWS published', () => {
  const example = {
    host: 'examplebucket.s3.amazonaws.com', region: 'us-east-1', now: new Date('2013-05-24T00:00:00Z'),
    keyId: 'AKIAIOSFODNN7EXAMPLE', secret: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
  };
  test('GET with a range', () => {
    const headers = signedHeaders({ ...example, method: 'GET', path: '/test.txt', headers: { range: 'bytes=0-9' } });
    assert.equal(signatureOf(headers), 'f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41');
  });
  test('PUT with a body', () => {
    const headers = signedHeaders({
      ...example, method: 'PUT', path: '/test%24file.text', body: Buffer.from('Welcome to Amazon S3.'),
      headers: { date: 'Fri, 24 May 2013 00:00:00 GMT', 'x-amz-storage-class': 'REDUCED_REDUNDANCY' },
    });
    assert.equal(signatureOf(headers), '98ad721746da40c64f1a55b78f14c238d841ea1380cd77a1b5971af0ece108bd');
  });
  test('with a query', () => {
    const headers = signedHeaders({ ...example, method: 'GET', path: '/', query: { prefix: 'J', 'max-keys': '2' } });
    assert.equal(signatureOf(headers), '34b48302e7b5fa45bde8084f4b7868a86f0a534bc59db6670ed5711ef69dc6f7');
  });
});

describe('the calls to B2', () => {
  const ENV = { B2_S3_ENDPOINT: 's3.eu-central-003.backblazeb2.com', B2_BUCKET: 'made-up-test', B2_KEY_ID: 'made-up-id', B2_APPLICATION_KEY: 'made-up-secret' };
  const realFetch = globalThis.fetch;
  let files: Map<string, Buffer>;
  let calls: { method: string; url: URL; headers: Record<string, string> }[];
  /** What the next calls answer instead of the bucket. */
  let instead: (() => Response)[];
  const version = (n: number) => `4_z+${n}/a=`;

  beforeEach(() => {
    Object.assign(process.env, ENV);
    files = new Map(); calls = []; instead = [];
    globalThis.fetch = (async (address: string, init: any) => {
      const url = new URL(address);
      calls.push({ method: init.method, url, headers: init.headers });
      const other = instead.shift();
      if (other) return other();
      const name = url.pathname.replace('/made-up-test/', '');
      const id = `${name}@${url.searchParams.get('versionId')}`;
      const saved = (bytes: Buffer, body = '') => {
        files.set(`${name}@${version(files.size)}`, bytes);
        return new Response(body, { headers: { 'x-amz-version-id': version(files.size - 1) } });
      };
      if (init.method === 'PUT' && init.headers['x-amz-copy-source']) {
        const [from, v] = init.headers['x-amz-copy-source'].replace('/made-up-test/', '').split('?versionId=');
        return saved(files.get(`${from}@${decodeURIComponent(v)}`)!, '<CopyObjectResult/>');
      }
      if (init.method === 'PUT') return saved(Buffer.from(init.body));
      if (!files.has(id)) return new Response('', { status: 404 });
      if (init.method === 'DELETE') { files.delete(id); return new Response(null, { status: 204 }); }
      const [, start, end] = /^bytes=(\d+)-(\d+)$/.exec(init.headers.range)!;
      return new Response(new Uint8Array(files.get(id)!.subarray(Number(start), Number(end) + 1)), { status: 206 });
    }) as typeof fetch;
  });
  afterEach(() => { globalThis.fetch = realFetch; for (const name of Object.keys(ENV)) delete process.env[name]; });

  const live = () => LIVE_PREFIX + randomUUID();
  const failed = (kind: string) => (e: unknown) => e instanceof B2Error && e.kind === kind;

  test('put, read a part, copy, delete', async () => {
    const [name, copy, bytes] = [live(), EVIDENCE_PREFIX + randomUUID(), randomBytes(500)];
    const v = await putFile(name, bytes);
    assert.deepEqual(await getPart(name, v, 100, 50), bytes.subarray(100, 150));
    const copied = await copyFile(name, v, copy);
    await deleteFile(name, v);
    assert.deepEqual(await getPart(copy, copied, 0, 500), bytes);
    await assert.rejects(getPart(name, v, 0, 1), failed('missing'));
    assert.ok(calls.every((c) => c.url.host === ENV.B2_S3_ENDPOINT && c.headers.Authorization.includes('/eu-central-003/s3/')));
  });

  test('a delete always names the version, and a file that is gone is deleted', async () => {
    const name = live();
    await deleteFile(name, version(9));
    assert.equal(calls[0].url.searchParams.get('versionId'), version(9));
    await assert.rejects(deleteFile(name, ''));
    assert.equal(calls.length, 1);
  });

  test('B2 is busy: once more, then "try again later"', async () => {
    const busy = () => new Response('', { status: 503 });
    instead = [busy];
    assert.ok(await putFile(live(), Buffer.from('a')));
    instead = [busy, busy];
    await assert.rejects(putFile(live(), Buffer.from('a')), failed('unavailable'));
    assert.equal(calls.length, 4);
  });

  test('a broken connection is tried once more, a timeout is not', async () => {
    const broken = (name: string) => () => { throw Object.assign(new Error('x'), { name }); };
    instead = [broken('TypeError')];
    assert.ok(await putFile(live(), Buffer.from('a')));
    calls = [];
    instead = [broken('TimeoutError')];
    await assert.rejects(putFile(live(), Buffer.from('a')), failed('unavailable'));
    assert.equal(calls.length, 1);
  });

  test('refused is not tried again, and the error tells no name and no key', async () => {
    instead = [() => new Response('<Error><Code>AccessDenied</Code></Error>', { status: 403 })];
    const name = live();
    const error: any = await putFile(name, Buffer.from('a')).catch((e) => e);
    assert.equal(error.kind, 'refused');
    assert.equal(calls.length, 1);
    for (const secret of [name, ENV.B2_KEY_ID, ENV.B2_APPLICATION_KEY]) assert.ok(!String(error.stack).includes(secret));
  });

  test('an answer that is not enough is a failure', async () => {
    instead = [() => new Response('')];
    await assert.rejects(putFile(live(), Buffer.from('a')), failed('unavailable'), 'no version id');
    instead = [() => new Response('<Error/>', { headers: { 'x-amz-version-id': 'v' } })];
    await assert.rejects(copyFile(live(), 'v', live()), failed('unavailable'), 'a copy that failed with 200');
    instead = [() => new Response('abc', { status: 206 })];
    await assert.rejects(getPart(live(), 'v', 0, 10), failed('unavailable'), 'a short part');
  });

  test('without the environment, or with another address, nothing is sent', async () => {
    assert.equal(b2Ready(), true);
    process.env.B2_S3_ENDPOINT = 'https://example.com';
    assert.equal(b2Ready(), false);
    await assert.rejects(putFile(live(), Buffer.from('a')), failed('not_ready'));
    process.env.B2_S3_ENDPOINT = ENV.B2_S3_ENDPOINT;
    delete process.env.B2_APPLICATION_KEY;
    assert.equal(b2Ready(), false);
    process.env.B2_APPLICATION_KEY = ENV.B2_APPLICATION_KEY;
    await assert.rejects(putFile('live/../other', Buffer.from('a')));
    assert.equal(calls.length, 0);
  });
});

describe('the encryption of an image', () => {
  const owner = { id: randomUUID(), senderId: 7 };
  const [thumb, full] = [randomBytes(2000), randomBytes(9000)];
  beforeEach(() => { process.env.CHAT_ENCRYPTION_KEY = 'ab'.repeat(32); });
  afterEach(() => { delete process.env.CHAT_ENCRYPTION_KEY; });
  const cut = (file: Buffer, { start, length }: { start: number; length: number }) => file.subarray(start, start + length);

  test('each part opens alone, and the file shows nothing of them', () => {
    const { file, thumbBytes, fullBytes } = sealImage(thumb, full, owner);
    assert.equal(file.length, thumb.length + full.length + 2 * SEAL_BYTES);
    assert.deepEqual(openImagePart(cut(file, partRange('thumb', thumbBytes, fullBytes)), owner, 'thumb'), thumb);
    assert.deepEqual(openImagePart(cut(file, partRange('full', thumbBytes, fullBytes)), owner, 'full'), full);
    assert.ok(!file.includes(thumb.subarray(0, 16)) && !file.includes(full.subarray(0, 16)));
    assert.notDeepEqual(sealImage(thumb, full, owner).file, file);
  });
  test('not as another image, sender or part, nor changed, nor with another key', () => {
    const { file, thumbBytes } = sealImage(thumb, full, owner);
    const part = file.subarray(0, thumbBytes);
    assert.equal(openImagePart(part, { ...owner, id: randomUUID() }, 'thumb'), null);
    assert.equal(openImagePart(part, { ...owner, senderId: 8 }, 'thumb'), null);
    assert.equal(openImagePart(part, owner, 'full'), null);
    for (const at of [0, 5, 20, part.length - 1]) {
      const changed = Buffer.from(part);
      changed[at] ^= 1;
      assert.equal(openImagePart(changed, owner, 'thumb'), null);
    }
    assert.equal(openImagePart(part.subarray(0, 10), owner, 'thumb'), null);
    process.env.CHAT_ENCRYPTION_KEY = 'cd'.repeat(32);
    assert.equal(openImagePart(part, owner, 'thumb'), null);
  });
  test('without a key it throws, and saves nothing plain', () => {
    delete process.env.CHAT_ENCRYPTION_KEY;
    assert.throws(() => sealImage(thumb, full, owner));
  });
});

describe('the check of the file', () => {
  const draw = (width = 600, height = 400) => sharp({ create: { width, height, channels: 3, background: '#0a6' } })
    .composite([{ input: Buffer.from(`<svg width="${width}" height="${height}"><circle cx="${width / 2}" cy="${height / 2}" r="${height / 3}" fill="#fc3"/></svg>`) }]);
  const pixels = (file: Buffer) => sharp(file).raw().toBuffer();
  const reason = (file: Buffer, limits = FULL_IMAGE) => { const r = cleanJpeg(file, limits); return r.ok === true ? 'ok' : r.reason; };
  const piece = (marker: number, data: Buffer) => {
    const head = Buffer.from([0xff, marker, 0, 0]);
    head.writeUInt16BE(data.length + 2, 2);
    return Buffer.concat([head, data]);
  };
  const after2 = (file: Buffer, more: Buffer) => Buffer.concat([file.subarray(0, 2), more, file.subarray(2)]);

  for (const [name, options] of [['ordinary', {}], ['progressive', { progressive: true }], ['without subsampling', { chromaSubsampling: '4:4:4' }]] as const) {
    test(`${name}: the same points, and its size`, async () => {
      const file = await draw().jpeg(options).toBuffer();
      const clean = cleanJpeg(file, FULL_IMAGE);
      assert.ok(clean.ok);
      assert.deepEqual([clean.width, clean.height], [600, 400]);
      assert.deepEqual(await pixels(clean.bytes), await pixels(file));
      assert.deepEqual(cleanJpeg(clean.bytes, FULL_IMAGE), clean, 'cleaning again changes nothing');
    });
  }
  test('grey, and with restart markers in the points', async () => {
    const grey = await draw().greyscale().toColourspace('b-w').jpeg().toBuffer();
    assert.equal(reason(grey), 'ok');
    const file = await draw().jpeg().toBuffer();
    const scan = file.lastIndexOf(Buffer.from([0xff, 0xda]));
    assert.equal(reason(Buffer.concat([file.subarray(0, scan + 30), Buffer.from([0xff, 0xd0]), file.subarray(scan + 30)])), 'ok');
  });

  test('the place, the phone, a comment and what comes after the end are gone', async () => {
    const withPlace = await draw().withExif({ IFD0: { Make: 'SecretPhone' }, IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '31/1 46/1 0/1' } }).withIccProfile('p3').jpeg().toBuffer();
    assert.ok((await sharp(withPlace).metadata()).exif?.includes('SecretPhone'));
    const file = Buffer.concat([after2(withPlace, piece(0xfe, Buffer.from('a secret comment'))), Buffer.from('PK hidden file')]);
    const clean = cleanJpeg(file, FULL_IMAGE);
    assert.ok(clean.ok);
    const found = await sharp(clean.bytes).metadata();
    assert.equal(found.exif ?? found.icc ?? found.xmp, undefined);
    for (const word of ['Secret', 'secret', 'Exif', 'ICC_PROFILE', 'hidden']) assert.ok(!clean.bytes.includes(word), word);
  });

  test('other files are refused, whatever they are called', async () => {
    const others = [
      await draw().png().toBuffer(), await draw().webp().toBuffer(), await draw().gif().toBuffer(),
      Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'), Buffer.from('%PDF-1.7'), Buffer.from('<html>'), Buffer.alloc(0), Buffer.from([0xff, 0xd8]),
    ];
    for (const file of others) assert.equal(reason(file), 'type');
  });

  test('too many bytes, and a side too long', async () => {
    assert.equal(reason(await draw(1281, 300).jpeg().toBuffer()), 'side');
    assert.equal(reason(await draw(1280, 300).jpeg().toBuffer()), 'ok');
    assert.equal(reason(await draw(321, 200).jpeg().toBuffer(), THUMB_IMAGE), 'side');
    const file = await draw().jpeg().toBuffer();
    assert.equal(reason(file, { maxBytes: file.length - 1, maxSide: 1280 }), 'bytes');
  });

  test('a damaged file never passes, and never throws', async () => {
    const file = await draw(64, 48).jpeg().toBuffer();
    for (let n = 3; n < file.length; n += 1) assert.notEqual(reason(file.subarray(0, n)), 'ok', `cut at ${n}`);
    for (let n = 0; n < 3000; n += 1) {
      const changed = Buffer.from(file);
      for (let i = 0; i < 3; i += 1) changed[Math.floor(Math.random() * changed.length)] = Math.floor(Math.random() * 256);
      cleanJpeg(changed, FULL_IMAGE);
    }
  });

  test('nothing is hidden in the pieces that stay', async () => {
    const file = await draw(64, 48).jpeg().toBuffer();
    const at = file.indexOf(Buffer.from([0xff, 0xdb]));
    const table = file.subarray(at + 4, at + 2 + file.readUInt16BE(at + 2));
    assert.equal(reason(after2(file, piece(0xdb, Buffer.concat([table, Buffer.from('hidden')])))), 'broken');
    assert.equal(reason(after2(file, piece(0xc9, Buffer.from('arithmetic')))), 'broken');
    const frame = file.indexOf(Buffer.from([0xff, 0xc0]));
    assert.equal(reason(Buffer.concat([file.subarray(0, frame), file.subarray(frame, frame + 19), file.subarray(frame)])), 'broken', 'two frames');
  });

  test('four colours (CMYK) are refused', async () => {
    assert.equal(reason(await draw().toColourspace('cmyk').jpeg().toBuffer()), 'broken');
  });
});
