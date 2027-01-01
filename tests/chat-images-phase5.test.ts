/**
 * The images of the chat, stages 5 and 6 (docs/chat-images-design.md): the app, between friends. Making an image small, sending
 * and opening it, every refusal in words, and nothing at all on the screen while the images are hidden. Offline.
 * The canvas of a browser is not here: sharp draws in its place, and the check of the server reads what comes out.
 * Run: node --import tsx --test tests/chat-images-phase5.test.ts
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import sharp from 'sharp';
import { FULL_IMAGE, THUMB_IMAGE, cleanJpeg } from '../api/_lib/chatImageFile.js';
import { IMAGE_BYTES, IMAGE_SIDE, IMAGE_TEXT, ImageError, THUMB_BYTES, THUMB_SIDE, WHOLE, fitInside, keepIn, prepareImage, shownSize, zoomAt, type OpenPicture } from '../src/lib/chatImage.ts';
import { createChatStore } from '../src/lib/chatStore.ts';
import { ChatImage } from '../src/components/chat/ChatImage.tsx';
import { ChatProfile } from '../src/components/chat/ChatProfile.tsx';
import { Composer } from '../src/components/chat/Composer.tsx';
import { ImagePreview } from '../src/components/chat/ImagePreview.tsx';
import { MessageBubble } from '../src/components/chat/MessageBubble.tsx';

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const html = (c: any, props: any) => renderToStaticMarkup(React.createElement(c, props));

/** As the browser does: turned by its orientation, drawn on white. */
const withSharp = async (file: Blob): Promise<OpenPicture> => {
  const upright = await sharp(Buffer.from(await file.arrayBuffer())).rotate().png().toBuffer();
  const { width, height } = await sharp(upright).metadata();
  return {
    width: width!, height: height!, close() {},
    draw: async (size, quality) => new Blob([new Uint8Array(await sharp(upright).resize(size.width, size.height, { fit: 'fill' }).flatten({ background: '#fff' }).jpeg({ quality: Math.round(quality * 100) }).toBuffer())], { type: 'image/jpeg' }),
  };
};
const blob = (b: Buffer) => new Blob([new Uint8Array(b)]);
const noise = (width: number, height: number) => sharp(randomBytes(width * height * 3), { raw: { width, height, channels: 3 } });
const plain = (width: number, height: number) => sharp({ create: { width, height, channels: 3, background: '#0a6' } });

describe('making it small', () => {
  test('the limits are the ones of the server', () => {
    assert.deepEqual([IMAGE_SIDE, IMAGE_BYTES, THUMB_SIDE, THUMB_BYTES], [FULL_IMAGE.maxSide, FULL_IMAGE.maxBytes, THUMB_IMAGE.maxSide, THUMB_IMAGE.maxBytes]);
  });
  /** The server takes both files, and the small one has the shape it asks for (sendImage in api/_lib/chatImages.ts). */
  async function accepted(file: Buffer) {
    const made = await prepareImage(blob(file), withSharp);
    const [full, thumb] = [cleanJpeg(Buffer.from(made.image, 'base64'), FULL_IMAGE), cleanJpeg(Buffer.from(made.thumb, 'base64'), THUMB_IMAGE)];
    assert.ok(full.ok && thumb.ok);
    assert.deepEqual([full.width, full.height], [made.width, made.height]);
    assert.ok(thumb.width <= full.width && Math.abs(thumb.width * full.height - thumb.height * full.width) <= full.width + full.height);
    return made;
  }
  test('a photo of a phone, lying on its side, with its place inside: upright, 1280 at most, and nothing beside the picture', async () => {
    const photo = await plain(4000, 3000).withExif({ IFD0: { Make: 'SecretPhone' }, IFD3: { GPSLatitude: '31/1 57/1 0/1' } }).withMetadata({ orientation: 6 }).jpeg().toBuffer();
    const made = await accepted(photo);
    assert.deepEqual([made.width, made.height], [960, 1280]);
    const { exif } = await sharp(Buffer.from(made.image, 'base64')).metadata();
    assert.equal(exif, undefined);
  });
  test('the hardest picture to make small still fits', async () => { const made = await accepted(await noise(2600, 2600).png().toBuffer()); assert.ok(made.width >= 640); });
  test('very long, very wide, tiny, and see-through', async () => {
    for (const [w, h] of [[4000, 30], [30, 4000], [1, 1], [321, 319], [1279, 853]]) await accepted(await plain(w, h).png().toBuffer());
    const clear = await sharp({ create: { width: 50, height: 50, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).png().toBuffer();
    const { channels } = await sharp(Buffer.from((await accepted(clear)).image, 'base64')).stats();
    assert.ok(channels.every((c) => c.mean > 250), 'white, not black');
  });
  test('not a picture, or of a kind the device cannot open: told in words, and always closed', async () => {
    const says = (words: string) => (e: unknown) => e instanceof ImageError && e.message === words;
    await assert.rejects(prepareImage(blob(Buffer.from('text')), withSharp), says(IMAGE_TEXT.unsupported));
    let closed = 0;
    const odd = (draw: OpenPicture['draw'], width = 100) => async () => ({ width, height: 100, draw, close: () => { closed += 1; } });
    await assert.rejects(prepareImage(blob(Buffer.alloc(1)), odd(async () => null, 0)), says(IMAGE_TEXT.unsupported));
    await assert.rejects(prepareImage(blob(Buffer.alloc(1)), odd(async () => null)), says(IMAGE_TEXT.unsupported));
    await assert.rejects(prepareImage(blob(Buffer.alloc(1)), odd(async () => new Blob(['x'], { type: 'image/png' }))), says(IMAGE_TEXT.unsupported));
    await assert.rejects(prepareImage(blob(Buffer.alloc(1)), odd(async () => new Blob([new Uint8Array(400_000)], { type: 'image/jpeg' }))), says(IMAGE_TEXT.tooLarge));
    assert.equal(closed, 4);
  });
  test('its room in the conversation, and the zoom', () => {
    assert.deepEqual(fitInside({ width: 100, height: 50 }, 1280), { width: 100, height: 50 }, 'never larger than it was');
    for (const size of [{ width: 1280, height: 10 }, { width: 10, height: 1280 }, { width: 900, height: 600 }]) {
      const { width, height } = shownSize(size); assert.ok(width >= 130 && width <= 240 && height >= 90 && height <= 300);
    }
    const size = { width: 400, height: 200 };
    const near = zoomAt(WHOLE, 2, { x: 100, y: 50 }, size);
    assert.deepEqual(near, { k: 2, x: -100, y: -50 }, 'the point under the finger stays');
    assert.equal(zoomAt(near, 100, { x: 0, y: 0 }, size).k, 4); assert.deepEqual(zoomAt(near, 0.1, { x: 9, y: 9 }, size), WHOLE);
    assert.deepEqual(keepIn({ k: 2, x: 999, y: -999 }, size), { k: 2, x: 200, y: -100 });
  });
});

const BOB = { id: 2, name: 'Bob', username: 'bob' };
const JPEG = Buffer.from('bytes');
const PICTURE = { width: 900, height: 600, image: Buffer.from('full').toString('base64'), thumb: Buffer.from('small').toString('base64') };
const settle = async () => { for (let i = 0; i < 60; i += 1) await Promise.resolve(); await new Promise((r) => setImmediate(r)); };
const HIDDEN = { status: 403, body: { code: 'CHAT_IMAGES_HIDDEN', error: 'الصور غير متاحة حالياً' } };

async function app({ images = true, friendOff = false } = {}) {
  const saved = new Map<string, string>();
  const env = { online: true, images, friendOff };
  const calls: { action: string; input: any }[] = [];
  const messages: any[] = [{ seq: 1, mine: false, body: 'صورة', createdAt: new Date().toISOString(), image: { width: 900, height: 600 } }];
  /** What the next request of an image answers instead. An error: no answer at all. */
  const instead: Record<string, ({ status: number; body: any } | Error)[]> = {};
  const deps = {
    fetch: async (url: string, init?: RequestInit) => {
      const input = init?.body ? JSON.parse(String(init.body)) : Object.fromEntries(new URL(url, 'http://x').searchParams);
      calls.push({ action: input.action, input });
      const json = (body: any, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
      const other = instead[input.action]?.shift();
      if (other instanceof Error) throw other;
      if (other) return json(other.body, other.status);
      if (input.action === 'chat-list') return json({ conversations: [{ conversationId: 7, player: BOB, lastMessage: messages.at(-1), unread: 0, otherDeliveredSeq: 0, otherReadSeq: 0 }], ...(env.images ? { images: true } : {}) });
      if (input.action === 'chat-messages') return json({ conversationId: 7, messages, hasMore: false, myReadSeq: 9, otherDeliveredSeq: 0, otherReadSeq: 0, canSend: true, ...(env.friendOff ? { imagesOff: true } : {}) });
      if (input.action === 'chat-image') return new Response(new Uint8Array(JPEG), { headers: { 'content-type': 'image/jpeg' } });
      if (input.action === 'chat-image-off') return json({ success: true, off: input.off });
      const message = { seq: messages.length + 1, mine: true, body: input.body ?? 'صورة', createdAt: new Date().toISOString(), ...(input.image ? { image: { width: 900, height: 600 } } : {}) };
      messages.push(message);
      return json({ conversationId: 7, message });
    },
    storage: () => ({ getItem: (k: string) => saved.get(k) ?? null, setItem: (k: string, v: string) => void saved.set(k, v), removeItem: (k: string) => void saved.delete(k) }),
    hasToken: () => true, isActive: () => true, isOnline: () => env.online,
  };
  const store = createChatStore(deps);
  store.allow(true); store.start(1); await settle(); store.openThread(BOB); await settle();
  const of = (action: string) => calls.filter((c) => c.action === action);
  return { store, env, calls, of, instead, saved, outbox: () => store.getState().outbox[2] ?? [], thread: () => store.getState().threads[2], end: () => store.start(null) };
}

describe('sending', () => {
  test('shown at once from the device, sent with its number, then opened without asking the server', async () => {
    const a = await app();
    const going = a.store.sendImage(2, PICTURE, { seq: 1, mine: false, body: 'صورة' });
    assert.deepEqual(a.outbox().map((m) => [m.body, m.state, m.image?.width, m.image?.src.startsWith('data:image/jpeg;base64,')]), [['صورة', 'sending', 900, true]]);
    await going; await settle();
    const [{ input }] = a.of('chat-image-send');
    assert.deepEqual([input.friendId, input.image, input.thumb, input.replyTo], [2, PICTURE.image, PICTURE.thumb, 1]); assert.match(input.clientId, /^[0-9a-f-]{36}$/);
    assert.equal(a.outbox().length, 0); assert.equal(a.thread().messages.at(-1)?.seq, 2);
    assert.equal(await (await a.store.openImage(2, 2, 'full')).blob?.text(), 'full'); assert.equal(await (await a.store.openImage(2, 2, 'thumb')).blob?.text(), 'small');
    assert.equal(a.of('chat-image').length, 0); a.end();
  });
  test('never kept on the device: only the texts beside it are', async () => {
    const a = await app(); a.env.online = false;
    void a.store.send(2, 'سلام'); void a.store.sendImage(2, PICTURE); await settle();
    assert.equal(a.outbox().length, 2);
    const kept = a.saved.get('matin_chat_outbox_1')!;
    assert.ok(kept.includes('سلام') && !kept.includes(PICTURE.image) && !kept.includes('image'));
    a.env.online = true; a.store.setOnline(); await settle(); await settle();
    assert.deepEqual([a.of('chat-send').length, a.of('chat-image-send').length, a.outbox().length], [1, 1, 0], 'both go when the connection is back');
    assert.equal(a.saved.has('matin_chat_outbox_1'), false); a.end();
  });
  test('every refusal of the server: its own words, no message, and the same number when it is tried again', async () => {
    const source = read('api/_lib/chatImages.ts');
    const words = [...source.slice(source.indexOf('IMAGE_MSG'), source.indexOf('REFUSALS')).matchAll(/^ {2}\w+: ['`]([^'`]+)/gm)].map((m) => m[1]);
    assert.ok(words.length >= 11);
    for (const [status, code] of [[403, 'IMAGES_OFF'], [429, 'IMAGE_DAY_FULL'], [429, 'IMAGE_APP_FULL'], [403, 'IMAGE_TOO_NEW'], [429, 'IMAGE_RATE_LIMIT'], [503, 'IMAGES_UNAVAILABLE'], [409, 'IMAGE_BUSY'], [413, 'IMAGE_TOO_LARGE'], [400, 'IMAGE_BAD_FILE'], [403, 'CHAT_NOT_ALLOWED']] as const) {
      const a = await app();
      const error = `سبب ${code}`;
      a.instead['chat-image-send'] = [{ status, body: { code, error } }];
      await a.store.sendImage(2, PICTURE); await settle();
      assert.deepEqual(a.outbox().map((m) => [m.state, m.error]), [['failed', error]], code);
      assert.equal(a.store.getState().visible, true); assert.equal(a.thread().messages.length, 1);
      if (code !== 'IMAGES_OFF') assert.notEqual(a.thread().imagesOff, true);
      await a.store.retry(2, a.outbox()[0].clientId); await settle();
      const sent = a.of('chat-image-send'); assert.equal(sent.length, 2); assert.equal(sent[0].input.clientId, sent[1].input.clientId); assert.equal(a.outbox().length, 0); a.end();
    }
  });
  test('the friend stopped my images: known before one is chosen, or from the refusal', async () => {
    const a = await app({ friendOff: true }); assert.equal(a.thread().imagesOff, true); a.end();
    const b = await app(); b.env.friendOff = true; b.instead['chat-image-send'] = [{ status: 403, body: { code: 'IMAGES_OFF', error: IMAGE_TEXT.friendOff } }];
    await b.store.sendImage(2, PICTURE); assert.equal(b.thread().imagesOff, true); b.end();
    assert.match(read('src/components/chat/ChatThread.tsx'), /if \(thread\.imagesOff\) toast\.info\(IMAGE_TEXT\.friendOff\); else chooser\.current\?\.click\(\)/);
  });
  test('the connection broke: not sent, tried again. Taken away: its picture goes too', async () => {
    const a = await app(); a.instead['chat-image-send'] = [new Error('network')];
    await a.store.sendImage(2, PICTURE); await settle(); const [item] = a.outbox(); assert.equal(item.state, 'failed');
    a.store.discard(2, item.clientId); assert.equal(a.outbox().length, 0); a.end();
  });
});

describe('opening', () => {
  test('asked for once, by the number of the message, also when two ask together', async () => {
    const a = await app();
    const both = await Promise.all([a.store.openImage(2, 1, 'thumb'), a.store.openImage(2, 1, 'thumb')]);
    assert.ok(both.every((x) => x.blob?.size === JPEG.length)); await a.store.openImage(2, 1, 'thumb');
    assert.deepEqual(a.of('chat-image').map((c) => c.input), [{ action: 'chat-image', conversationId: '7', seq: '1', part: 'thumb' }]);
    await a.store.openImage(2, 1, 'full'); assert.equal(a.of('chat-image').length, 2); a.end();
  });
  test('why not, in words, and again on demand. One that is gone is not asked for again', async () => {
    const a = await app();
    a.instead['chat-image'] = [
      { status: 429, body: { code: 'IMAGE_READS_FULL', error: 'ستظهر غداً' } }, { status: 503, body: { code: 'IMAGES_UNAVAILABLE', error: 'غير متاحة الآن' } },
      { status: 404, body: { code: 'IMAGE_NOT_FOUND', error: 'الصورة غير موجودة' } }, new Error('network'), { status: 200, body: { not: 'an image' } }, { status: 502, body: '<html>' },
    ];
    const next = () => a.store.openImage(2, 1, 'thumb');
    assert.deepEqual([await next(), await next(), await next()], [{ error: 'ستظهر غداً' }, { error: 'غير متاحة الآن' }, { error: 'الصورة غير موجودة', gone: true }]);
    assert.deepEqual(await next(), { error: IMAGE_TEXT.notShown }); assert.deepEqual(await next(), { error: IMAGE_TEXT.notShown }); assert.ok((await next()).error);
    assert.ok((await next()).blob); a.end();
  });
  test('another player on this device finds none of them', async () => {
    const a = await app(); await a.store.openImage(2, 1, 'thumb');
    a.store.start(3); await settle(); a.store.openThread(BOB); await settle(); await a.store.openImage(2, 1, 'thumb');
    assert.equal(a.of('chat-image').length, 2); a.end();
  });
});

describe('the choice for one friend', () => {
  test('saved by the server, then shown. A failure changes nothing', async () => {
    const a = await app();
    a.instead['chat-image-off'] = [{ status: 503, body: { error: 'تعذر' } }];
    assert.equal(await a.store.setImagesOff(2, true), 'تعذر'); assert.deepEqual(a.store.getState().imagesOffIds, []);
    assert.equal(await a.store.setImagesOff(2, true), null); assert.deepEqual(a.store.getState().imagesOffIds, [2]);
    assert.equal(await a.store.setImagesOff(2, false), null); assert.deepEqual(a.store.getState().imagesOffIds, []);
    assert.deepEqual(a.of('chat-image-off').map((c) => c.input.off), [true, true, false]); a.end();
  });
  test('a switch with a short word of what it does, only while the images are shown', () => {
    const show = (over: object) => html(ChatProfile, { player: BOB, muted: false, pinned: false, canSetPrefs: true, hasMessages: true, blocked: false, theme: 'mint', onTheme() {}, ...over });
    assert.ok(!show({}).includes('صوراً'));
    const on = show({ onImagesOff: async () => {}, imagesOff: true });
    assert.match(on, /role="switch" aria-checked="true"/); assert.ok(on.includes('لا أستقبل صوراً من هذا الصديق') && on.includes('الصور السابقة تبقى'));
    assert.match(show({ onImagesOff: async () => {} }), /role="switch" aria-checked="false"/);
  });
});

describe('while the images are hidden', () => {
  test('nothing is sent or asked for, and the chat goes on', async () => {
    const a = await app({ images: false });
    assert.equal(a.store.getState().images, false);
    await a.store.sendImage(2, PICTURE); assert.ok((await a.store.openImage(2, 1, 'thumb')).error); await a.store.send(2, 'سلام'); await settle();
    assert.equal(a.calls.filter((c) => c.action.includes('image')).length, 0); assert.equal(a.of('chat-send').length, 1); a.end();
  });
  test('turned off while the app is open: from any answer about an image, or with the next list. The chat stays', async () => {
    const a = await app(); a.instead['chat-image'] = [HIDDEN]; await a.store.openImage(2, 1, 'thumb');
    assert.deepEqual([a.store.getState().images, a.store.getState().visible], [false, true]); a.end();
    const b = await app(); b.instead['chat-image-send'] = [HIDDEN]; await b.store.sendImage(2, PICTURE);
    assert.deepEqual([b.store.getState().images, b.store.getState().visible, b.outbox()[0].error], [false, true, HIDDEN.body.error]); b.end();
    const c = await app(); c.env.images = false; c.store.openList(); await settle(); assert.equal(c.store.getState().images, false); c.end();
  });
  test('the screen: no button, no chooser of files, and an old image is a word', () => {
    const box = (over: object) => html(Composer, { friendId: 2, name: 'Bob', onSent() {}, onAyah() {}, ...over });
    assert.ok(!box({}).includes('صورة')); assert.ok(box({ onImage() {} }).includes('aria-label="إرسال صورة"'));
    const bubble = (over: object) => html(MessageBubble, { id: '1', body: 'صورة', mine: false, time: '1', joined: false, onMenu() {}, ...over });
    assert.ok(!bubble({}).includes('data-chat-image')); assert.ok(bubble({}).includes('>صورة</p>'));
    const screen = read('src/components/chat/ChatThread.tsx');
    for (const guard of ['onImage={images ? attachImage : undefined}', '{images && !readOnly && (', '{images && picked && !readOnly && (', '{images && viewing && messages.some(', 'image={images ? item.image : undefined}', 'onImagesOff={images && ']) assert.ok(screen.includes(guard), guard);
  });
});

describe('the report (stage 6)', () => {
  test('of an image: its two reasons and "other"; of words: as before; of a deleted one: all of them', async () => {
    const { ReportMessageSheet } = await import('../src/components/profile/PlayerSafetySheets.tsx');
    const reasons = (about?: string) => [...html(ReportMessageSheet, { target: BOB, text: 'صورة', about, submit: async () => ({}), onClose() {} }).matchAll(/data-report-reason="(\w+)"/g)].map((m) => m[1]);
    assert.deepEqual(reasons(), ['offensive_behavior', 'other']); assert.deepEqual(reasons('image'), ['indecent_image', 'child_danger', 'other']); assert.deepEqual(reasons('either'), ['offensive_behavior', 'indecent_image', 'child_danger', 'other']);
    assert.ok(html(ReportMessageSheet, { target: BOB, text: 'صورة', about: 'image', onClose() {} }).includes('هذه الصورة وحدها'));
    const { IMAGE_REASON_OPTIONS } = await import('../src/lib/playerBlocks.ts'); assert.deepEqual(IMAGE_REASON_OPTIONS.map((o) => o.value), [...read('api/_lib/playerSafety.ts').match(/IMAGE_REPORT_REASONS = \[(.*?)\]/)![1].matchAll(/'(\w+)'/g)].map((m) => m[1]));
    const screen = read('src/components/chat/ChatThread.tsx'); assert.ok(screen.includes('about: aboutOf(item, Boolean(images), Boolean(voice))'));
    const { aboutOf } = await import('../src/components/profile/PlayerSafetySheets.tsx'); const [picture, words, gone, sound] = [{ image: {} }, {}, { deleted: true }, { voice: {} }];
    assert.deepEqual([picture, words, gone, sound].map((m) => aboutOf(m, true, false)), ['image', undefined, 'either', undefined], 'the voice hidden: as before'); assert.deepEqual([picture, words, gone, sound].map((m) => aboutOf(m, false, false)), Array(4).fill(undefined), 'hidden: as before');
    assert.deepEqual([picture, words, gone, sound].map((m) => aboutOf(m, true, true)), ['image', undefined, 'any', 'voice']); assert.equal(aboutOf(gone, false, true), 'eitherVoice'); assert.ok(screen.includes("body: 'صورة', about: 'image'"));
  });
  const REPORT = { id: 'r1', reason: 'child_danger', note: null, status: 'new', createdAt: '', reviewedAt: null, reporter: null, reported: { ...BOB }, message: { body: 'صورة', sentAt: null, image: { width: 900, height: 600 } } };
  test('for the admin: covered, a warning, and a button that stops the images. No link to save it', async () => {
    const { ReportCard } = await import('../src/components/Admin/ReportsPanel.tsx');
    const card = (report: object, more: object = {}) => html(ReportCard, { report: { ...REPORT, ...report }, canManageUsers: false, busy: false, onReply() {}, onBlock() {}, onImagesStop() {}, token: 't', ...more });
    const out = card({}); assert.ok(out.includes('data-reported-image="covered"') && out.includes('صورة مغطاة') && !out.includes('<img')); assert.ok(out.includes('data-report-urgent') && out.includes('لا تنسخ الصورة') && out.includes('خطر على طفل') && out.includes('إيقاف الصور'));
    const read_only = card({}, { canHandle: false }); assert.ok(!read_only.includes('images-stop') && read_only.includes('covered'));
    assert.ok(card({ reported: { ...BOB, imagesStopped: 'admin' } }).includes('السماح بالصور')); const auto = card({ reported: { ...BOB, imagesStopped: 'auto' } }); assert.ok(auto.includes('تلقائياً حتى المراجعة') && auto.includes('إيقاف الصور'));
    const words = card({ reason: 'other', message: { body: 'سلام', sentAt: null } }); assert.ok(!words.includes('images-stop') && !words.includes('data-reported-image') && !words.includes('data-report-urgent'));
    assert.ok(!/download|href=/.test(read('src/components/Admin/ReportedImage.tsx')));
  });
  test('an open report about a child comes first', async () => {
    const { isUrgent } = await import('../src/components/Admin/ReportsPanel.tsx');
    assert.deepEqual([isUrgent({ reason: 'child_danger', status: 'new' }), isUrgent({ reason: 'child_danger', status: 'reviewed' }), isUrgent({ reason: 'indecent_image', status: 'new' })], [true, false, false]);
  });
  test('in "my reports" the reason is in words', () => assert.match(read('src/components/Settings/MyReportsPage.tsx'), /\[\.\.\.REPORT_REASON_OPTIONS, \.\.\.IMAGE_REASON_OPTIONS, \.\.\.VOICE_REASON_OPTIONS\]/));
});

describe('what is on the screen', () => {
  const picture = { size: { width: 900, height: 600 }, mine: true };
  test('in the conversation: its room from the start, a spinner while it loads or goes, and the picture', () => {
    const waiting = html(ChatImage, { ...picture, seq: 5 }); assert.match(waiting, /aspect-ratio:240 \/ 160/); assert.ok(waiting.includes('جاري تحميل الصورة'));
    const going = html(ChatImage, { ...picture, seq: null, local: 'data:x', sending: true }); assert.ok(going.includes('جاري إرسال الصورة') && going.includes('src="data:x"')); assert.match(going, /disabled=""/);
  });
  test('not sent: the reason and "again" under it', () => {
    const out = html(MessageBubble, { id: 'x-1', body: 'صورة', mine: true, time: '1', joined: false, onMenu() {}, status: 'failed', error: 'أرسلت 20 صورة اليوم', image: picture.size, imageSrc: 'data:x' });
    assert.ok(out.includes('data-chat-image') && out.includes('أرسلت 20 صورة اليوم · إعادة المحاولة')); assert.ok(!out.includes('جاري إرسال'));
  });
  test('deleted for both: as any deleted message', () => assert.ok(!html(MessageBubble, { id: '1', body: '', mine: false, deleted: true, time: '1', joined: false, onMenu() {}, image: picture.size }).includes('data-chat-image')));
  test('the preview: to whom, a reminder, cancel and send', () => {
    const out = html(ImagePreview, { file: new Blob(), name: 'Bob', onSend() {}, onClose() {}, ready: PICTURE });
    for (const words of ['صورة إلى Bob', 'لا ترسل صورة فيها عنوانك أو مدرستك', 'إلغاء', 'إرسال']) assert.ok(out.includes(words), words);
    const failed = html(ImagePreview, { file: new Blob(), name: 'Bob', onSend() {}, onClose() {}, failed: IMAGE_TEXT.unsupported }); assert.ok(failed.includes(IMAGE_TEXT.unsupported) && !failed.includes('إرسال'));
  });
  test('an image is neither copied nor forwarded; back closes the full view alone', () => {
    const screen = read('src/components/chat/ChatThread.tsx');
    assert.ok(screen.includes("!item.deleted && !item.image && !item.imageRemoved && !item.voice && !item.voiceRemoved) list.push({ label: 'نسخ'") && /!item\.image && !item\.voiceRemoved && !item\.imageRemoved && !readChallenge\(item\.body\)\) list\.push\(\{ label: 'إعادة توجيه'/.test(screen));
    assert.match(read('src/components/chat/ImageViewer.tsx'), /useBackLayer\(true, onClose\)/);
  });
  test('the usual chooser of the system, no new package', () => {
    assert.ok(read('src/components/chat/ChatThread.tsx').includes('type="file" accept="image/*"')); assert.ok(!/@capacitor\/(camera|filesystem)/.test(read('package.json')));
  });
});
