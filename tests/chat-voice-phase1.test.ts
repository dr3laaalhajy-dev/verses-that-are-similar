/**
 * The voice messages of the chat, stage 1 (docs/voice-messages-design.md): the check of the bytes of a recording, and its
 * encryption. Offline. The files are made in tests/helpers/voice-files.ts; scripts/voice-samples.ts tries the real ones of the devices.
 * Run: node --import tsx --test tests/chat-voice-phase1.test.ts
 */
import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { VOICE_LIMITS, cleanVoice, type CleanVoice } from '../api/_lib/chatVoiceFile.js';
import { opusSamples } from '../api/_lib/webmVoice.js';
import { openVoice, sealVoice } from '../api/_lib/chatVoiceCrypto.js';
import { SEAL_BYTES, openImagePart, sealImage } from '../api/_lib/chatImageCrypto.js';
import { box, el, mp4, opus20, webm } from './helpers/voice-files.js';

const good = (r: CleanVoice) => { assert.equal(r.ok, true, JSON.stringify(r.ok ? '' : r.reason)); return r as Extract<CleanVoice, { ok: true }>; };
const reason = (file: Buffer) => { const r = cleanVoice(file); return r.ok === true ? `ok ${r.ms}` : r.reason; };
const near = (ms: number, wanted: number) => assert.ok(Math.abs(ms - wanted) <= 45, `${ms} for ${wanted}`);
const SECRET = Buffer.from('31.9539,35.9106 a place and a name');

describe('a recording of a browser', () => {
  test('WebM with Opus: as Chrome leaves it open, with all the lengths, and with block groups', () => {
    for (const shape of [{}, { open: false }, { groups: true }]) {
      const file = webm({ seconds: 12.4, ...shape });
      const r = good(cleanVoice(file));
      assert.equal(r.kind, 'webm'); near(r.ms, 12_400); assert.equal(r.bytes.length, file.length);
    }
  });
  test('MP4 with AAC: in parts as it was recorded, and with one table; every rate a device uses', () => {
    for (const parted of [true, false]) for (const rate of [48000, 44100, 24000, 16000]) for (const channels of [1, 2]) {
      const r = good(cleanVoice(mp4({ seconds: 5, parted, rate, channels })));
      assert.equal(r.kind, 'mp4'); assert.ok(r.ms >= 5000 && r.ms <= 5070, `${r.ms}`);
    }
  });
  test('the bytes given stay as they are, and a clean file is clean again the same', () => {
    for (const file of [webm({ app: 'someone' }), mp4()]) {
      const before = Buffer.from(file); const once = good(cleanVoice(file));
      assert.deepEqual(file, before); assert.deepEqual(good(cleanVoice(once.bytes)).bytes, once.bytes);
    }
  });
  test('the length of an Opus packet, by the table of RFC 6716', () => {
    for (const [first, second, ms] of [[0x00, 0, 10], [0x18, 0, 60], [0x60, 0, 10], [0x68, 0, 20], [0x80, 0, 2.5], [0x98, 0, 20], [0x79, 0, 40], [0x7a, 0, 40], [0x7b, 3, 60], [0x9b, 0x86, 120]]) {
      assert.equal(opusSamples(Buffer.from([first, second])), ms * 48);
    }
    for (const bad of [[], [0x7b], [0x7b, 0], [0x1b, 3]]) assert.throws(() => opusSamples(Buffer.from(bad)));
  });
});

describe('what is hidden in it goes, and the sound stays', () => {
  test('WebM: tags, attachments, titles, names of programs, and what a cluster has besides', () => {
    const extras = { before: [el(0xec, SECRET), el(0x114d9b74, SECRET)], after: [el(0x1254c367, [el(0x7373, SECRET)]), el(0x1941a469, SECRET), el(0x1c53bb6b, SECRET)], inTrack: [el(0x536e, SECRET), el(0x22b59c, 'ar')], inCluster: [el(0xa7, SECRET), el(0xbf, [1, 2, 3, 4])], app: SECRET.toString() };
    for (const open of [true, false]) {
      const file = webm({ ...extras, open }); assert.ok(file.includes(SECRET));
      const r = good(cleanVoice(file)); assert.ok(!r.bytes.includes(SECRET)); near(r.ms, 3000);
      assert.equal(r.bytes.toString('latin1').split(opus20().toString('latin1')).length - 1, 150, 'every packet');
    }
  });
  test('a blank of every length fits its place', () => {
    for (const size of [0, 1, 117, 118, 119, 120, 121, 16_370, 16_371, 16_372, 16_373, 16_374, 16_375]) near(good(cleanVoice(webm({ after: [el(0x1254c367, Buffer.alloc(size, 65))] }))).ms, 3000);
  });
  test('MP4: udta, meta, uuid, the name of the handler, bytes of mdat that are no sound, and what comes after', () => {
    for (const parted of [true, false]) {
      const file = mp4({ parted, inMoov: [box('udta', box('name', SECRET))], inTrak: [box('meta', SECRET)], after: [box('uuid', SECRET), box('free', SECRET)], hidden: SECRET });
      assert.ok(file.includes(SECRET)); const r = good(cleanVoice(file));
      assert.ok(!r.bytes.includes(SECRET) && !r.bytes.includes('A program')); assert.equal(r.bytes.length, file.length);
      assert.equal(r.bytes.filter((b) => b === 0x5a).length, Math.ceil(3 * 48000 / 1024) * 120, 'all of the sound');
    }
  });
});

describe('refused', () => {
  test('not a recording at all, whatever it is called', () => {
    for (const file of [Buffer.alloc(0), Buffer.from('RIFF....WAVEfmt '), Buffer.from('OggS and more of it'), Buffer.from('<svg onload=x></svg>'), Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0, 0, 0, 0, 0, 0, 0]), Buffer.from('ID3 an mp3 file, long enough')]) assert.equal(reason(file), 'type');
    assert.equal(reason(webm({ docType: 'matroska' })), 'broken');
  });
  test('a picture, another sound, or more than one track', () => {
    for (const file of [webm({ type: 1, codec: 'V_VP8' }), webm({ codec: 'A_VORBIS' }), webm({ tracks: 2 }), webm({ head: Buffer.from('not a head of Opus.') }),
      mp4({ handler: 'vide' }), mp4({ sound: 'alac' }), mp4({ sound: 'enca' }), mp4({ sound: 'Opus' }), mp4({ tracks: 2 }), mp4({ objectType: 5 }), mp4({ channels: 6 })]) assert.equal(reason(file), 'codec');
  });
  test('the length is counted, not believed: too short, too long, and one minute with its second passes', () => {
    for (const make of [webm, mp4]) {
      assert.equal(reason(make({ seconds: 0.9 })), 'short'); good(cleanVoice(make({ seconds: 1.05 }))); good(cleanVoice(make({ seconds: 60.4 }))); assert.equal(reason(make({ seconds: 61.5 })), 'long');
    }
    // A few packets that say they are hours apart, and times that say a second for much more
    assert.equal(reason(webm({ time: (c) => c * 3_600_000 })), 'long'); assert.equal(reason(mp4({ delta: 1024 * 40 })), 'long'); assert.equal(reason(mp4({ start: 48000 * 3600 })), 'long');
    assert.equal(reason(webm({ seconds: 90, time: () => 0 })), 'long'); for (const parted of [true, false]) assert.equal(reason(mp4({ seconds: 90, size: 60, delta: 1, parted })), 'long');
  });
  test('too large, or too much for its length', () => {
    assert.equal(reason(webm({ seconds: 10, packet: opus20(420) })), 'rate'); assert.equal(reason(mp4({ seconds: 10, size: 500 })), 'rate');
    assert.equal(reason(webm({ seconds: 60, packet: opus20(200) })), 'bytes'); assert.equal(reason(Buffer.concat([webm(), Buffer.alloc(VOICE_LIMITS.maxBytes)])), 'bytes');
  });
  test('compressed, with another track in a block, several packets in one, an address outside, or pieces outside the sound', () => {
    for (const file of [webm({ inTrack: [el(0x6d80, 'x')] }), webm({ blockTrack: 2 }), webm({ lacing: 2 }), webm({ lacing: 6 }), webm({ scale: 0 }),
      mp4({ dref: box('dref', Buffer.from([0, 0, 0, 0, 0, 0, 0, 1]), box('url ', [0, 0, 0, 0], 'http://a.example/x\0')) }), mp4({ shift: 5 }), mp4({ shift: -9, parted: false }), mp4({ shift: 1e6 })]) assert.equal(reason(file), 'broken');
  });
  test('cut anywhere: refused, or still a whole recording; never an error of ours', () => {
    for (const file of [webm({ seconds: 2 }), webm({ seconds: 2, open: false }), mp4({ seconds: 2 }), mp4({ seconds: 2, parted: false })]) {
      for (let end = 0; end < file.length; end += 7) { const r = cleanVoice(file.subarray(0, end)); if (r.ok) assert.ok(r.ms <= 2100); }
    }
  });
  test('changed by chance, thousands of times: an answer every time, and soon', () => {
    let seed = 7; const next = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
    const start = Date.now();
    for (const base of [webm({ seconds: 2 }), mp4({ seconds: 2 }), mp4({ seconds: 2, parted: false })]) {
      for (let i = 0; i < 2000; i += 1) {
        const file = Buffer.from(base); const wide = i % 2 ? file.length : 900;
        for (let k = 0; k <= next(4); k += 1) file[next(Math.min(wide, file.length))] = [0, 1, 0x7f, 0xff, next(256)][next(5)];
        const r = cleanVoice(file); if (r.ok) assert.ok(r.ms >= VOICE_LIMITS.minMs && r.ms <= VOICE_LIMITS.maxMs && r.bytes.length === file.length);
      }
    }
    assert.ok(Date.now() - start < 20_000);
  });
});

describe('the encryption of a recording', () => {
  const saved = process.env.CHAT_ENCRYPTION_KEY;
  beforeEach(() => { process.env.CHAT_ENCRYPTION_KEY = 'ab'.repeat(32); });
  afterEach(() => { if (saved === undefined) delete process.env.CHAT_ENCRYPTION_KEY; else process.env.CHAT_ENCRYPTION_KEY = saved; });
  const owner = { id: randomUUID(), senderId: 7 };
  const sound = randomBytes(5000);
  test('opens as itself, is not the same twice, and nothing of it is plain', () => {
    const sealed = sealVoice(sound, owner);
    assert.deepEqual(openVoice(sealed, owner), sound); assert.equal(sealed.length, sound.length + SEAL_BYTES); assert.notDeepEqual(sealVoice(sound, owner), sealed); assert.ok(!sealed.includes(sound.subarray(0, 16)));
  });
  test('not with another message, sender or key, not changed, and not without a key', () => {
    const sealed = sealVoice(sound, owner);
    assert.equal(openVoice(sealed, { ...owner, id: randomUUID() }), null); assert.equal(openVoice(sealed, { ...owner, senderId: 8 }), null);
    for (const at of [0, 1, 20, sealed.length - 1]) { const changed = Buffer.from(sealed); changed[at] ^= 1; assert.equal(openVoice(changed, owner), null); }
    assert.equal(openVoice(sealed.subarray(0, 12), owner), null);
    process.env.CHAT_ENCRYPTION_KEY = 'cd'.repeat(32); assert.equal(openVoice(sealed, owner), null);
    delete process.env.CHAT_ENCRYPTION_KEY; assert.equal(openVoice(sealed, owner), null); assert.throws(() => sealVoice(sound, owner));
  });
  test('never as an image, nor an image as a recording', () => {
    const { file, thumbBytes } = sealImage(sound, sound, owner);
    assert.equal(openVoice(file.subarray(0, thumbBytes), owner), null);
    for (const part of ['thumb', 'full'] as const) assert.equal(openImagePart(sealVoice(sound, owner), owner, part), null);
  });
  test('an image sealed before the encryption was shared with the voice still opens', () => {
    const file = Buffer.from('AcRNBhkNm6a6z6WbBG6Lpf2lFhEfLM27Wo40hop2DdsOuQGAvxn2mRTRAOHS1C0h/4buxXIDpQqwn4JiA0JVlMeZRrpDBKpDIZdh', 'base64'); const of = { id: '00000000-0000-4000-8000-000000000001', senderId: 7 };
    assert.equal(openImagePart(file.subarray(0, 34), of, 'thumb')?.toString(), 'small'); assert.equal(openImagePart(file.subarray(34), of, 'full')?.toString(), 'the full one');
  });
});

test('no library, no log and no top-level function for it', () => {
  for (const name of ['chatVoiceFile', 'chatVoiceCrypto', 'webmVoice', 'mp4Voice', 'voiceError']) {
    const code = readFileSync(new URL(`../api/_lib/${name}.ts`, import.meta.url), 'utf8');
    for (const [, from] of code.matchAll(/from '([^']+)'/g)) assert.match(from, /^\.\//); assert.doesNotMatch(code, /console\./);
  }
});
