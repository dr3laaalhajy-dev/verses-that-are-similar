/**
 * The voice messages of the chat, stage 5 (docs/voice-messages-design.md): recording, playing and sending on the device, and what is
 * on the screen. Offline: the microphone, the recorder, the clock and the sound are made here. The devices themselves are tried by hand.
 * Run: node --experimental-test-module-mocks --import tsx --test tests/chat-voice-phase5.test.ts
 */
import { afterEach, beforeEach, describe, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { VOICE_LIMITS } from '../api/_lib/chatVoiceFile.ts';
import { packContent, readBars, readContent } from '../api/_lib/chatContent.ts';
import { VOICE_BITS, VOICE_BYTES, VOICE_MAX_MS, VOICE_MIN_MS, VOICE_TEXT, barHeights, canRecord, kindOf, recorderOptions, toBars, toBase64, voiceClock, type ReadyVoice } from '../src/lib/chatVoice.ts';
import { holdPress, refuseGestures } from '../src/lib/holdPress.ts';
import { createVoiceRecorder, type MicDeps } from '../src/lib/voiceRecorder.ts';
import { TOUCH_LOG } from '../src/lib/touchLog.ts';
import { createVoicePlayer, voicePlayer } from '../src/lib/voicePlayer.ts';
import { createChatStore } from '../src/lib/chatStore.ts';
import { ChatProfile } from '../src/components/chat/ChatProfile.tsx';
import { Composer } from '../src/components/chat/Composer.tsx';
import { MessageBubble } from '../src/components/chat/MessageBubble.tsx';
import { VoiceNote } from '../src/components/chat/VoiceNote.tsx';
import ReportedVoice, { reportedVoice } from '../src/components/Admin/ReportedVoice.tsx';
import { ReportCard } from '../src/components/Admin/ReportsPanel.tsx';
import { MESSAGE_REPORT_REASONS } from '../src/components/profile/PlayerSafetySheets.tsx';
import { VoiceStrip } from '../src/components/chat/VoiceStrip.tsx';

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const html = (c: any, props: any) => renderToStaticMarkup(React.createElement(c, props));
const flush = async () => { for (let i = 0; i < 40; i += 1) await Promise.resolve(); };
const BARS = '0123456789abcdef'.repeat(2) + '01234567';

describe('small things', () => {
  test('the limits agree with the server', () => {
    assert.equal(VOICE_BYTES, VOICE_LIMITS.maxBytes); assert.ok(VOICE_MAX_MS < VOICE_LIMITS.maxMs && VOICE_MIN_MS > VOICE_LIMITS.minMs); assert.equal(VOICE_BITS, 32_000);
  });
  test('the message: its form comes back whole, and any other is not one', () => {
    const voice = { id: '11111111-2222-3333-4444-555555555555', kind: 'mp4' as const, ms: 60_400, bars: BARS };
    const packed = packContent({ text: 'x', voice }); assert.deepEqual(readContent(packed), { text: 'رسالة صوتية', voice });
    for (const [a, b] of [[':m:', ':x:'], ['60400', '6'], ['60400', '604000'], [BARS, BARS.slice(1)], [BARS, BARS.toUpperCase()]]) assert.equal(readContent(packed.replace(a, b)), null, b);
  });
  test('forty bars from any number of levels', () => {
    for (const n of [0, 1, 7, 40, 41, 1200]) assert.equal(readBars(toBars(Array.from({ length: n }, (_, i) => (i % 9) / 9)))?.length, 40, String(n));
    assert.equal(toBars(Array(80).fill(0)), '0'.repeat(40)); assert.equal(toBars(Array(80).fill(0.2)), 'f'.repeat(40), 'a low voice is as tall');
    assert.deepEqual(barHeights('0f'), [0, 1]); assert.deepEqual([0, 999, 12_400, 60_000].map(voiceClock), ['0:00', '0:00', '0:12', '1:00']);
  });
  const supports = (...types: string[]) => ({ isTypeSupported: (t: string) => types.includes(t) });
  test('each device in its own way: MP4 is never asked for, and only who makes Ogg is asked for WebM', () => {
    const webm = 'audio/webm;codecs=opus';
    for (const media of [supports(webm, 'audio/mp4'), supports('audio/mp4')]) assert.deepEqual(recorderOptions(media), { audioBitsPerSecond: 32_000 });
    assert.deepEqual(recorderOptions(supports(webm, 'audio/ogg;codecs=opus')), { audioBitsPerSecond: 32_000, mimeType: webm });
    const mic = { getUserMedia: async () => ({}) as any };
    assert.equal(canRecord(supports(webm), mic), true); assert.equal(canRecord(supports('audio/ogg;codecs=opus'), mic), false);
    assert.equal(canRecord(undefined, mic), false); assert.equal(canRecord(supports(webm), undefined), false, 'a page that is not https');
    assert.deepEqual(['audio/webm;codecs=opus', 'audio/mp4', 'audio/mp4; codecs=mp4a.40.2', 'audio/ogg', ''].map(kindOf), ['webm', 'mp4', 'mp4', null, null]);
  });
  test('base64 of a long one', async () => { const b = Buffer.alloc(100_001, 7); assert.equal(await toBase64(new Blob([new Uint8Array(b)])), b.toString('base64')); });
});

describe('recording', () => {
  beforeEach(() => mock.timers.enable({ apis: ['setTimeout', 'setInterval'] }));
  afterEach(() => mock.timers.reset());
  function mic(over: Partial<MicDeps> & { level?: number | null; type?: string; size?: number } = {}) {
    const log = { told: [] as [string, string][], tracks: 0, meters: 0, asked: 0 };
    let clock = 0; let open: (() => void)[] = []; let recorders: any[] = [];
    const deps: MicDeps = {
      open: () => { log.asked += 1; return new Promise((done) => { open.push(() => { log.tracks += 1; let on = true; const track = { stop() { if (on) { on = false; log.tracks -= 1; } }, onended: null }; done({ getTracks: () => [track] } as any); }); }); },
      recorder: () => {
        const r: any = { state: 'inactive', mimeType: over.type ?? 'audio/webm;codecs=opus', start() { r.state = 'recording'; }, stop() { r.state = 'inactive'; r.wantsStop = true; } };
        recorders.push(r); return r;
      },
      meter: () => { log.meters += 1; return { level: () => (over.level === undefined ? 0.3 : over.level), close: () => { log.meters -= 1; } }; },
      permission: async () => 'prompt', inApp: () => false, now: () => clock, ...over,
    };
    const recorder = createVoiceRecorder((text, kind) => log.told.push([text, kind]), deps);
    const pass = (ms: number) => { for (let left = ms; left > 0; left -= 50) { clock += Math.min(50, left); mock.timers.tick(Math.min(50, left)); } };
    /** The browser: the microphone woke, the recorder began, and what it had after stop(). */
    const wake = async () => { open.shift()!(); await flush(); recorders.at(-1)?.onstart?.(); };
    const finish = (n = recorders.length - 1) => { recorders[n].state = 'inactive'; recorders[n].ondataavailable({ data: new Blob([new Uint8Array(over.size ?? 100)]) }); recorders[n].onstop(); };
    return { recorder, log, pass, wake, finish, recorders, phase: () => recorder.getState().phase, closed: () => assert.deepEqual([log.tracks, log.meters], [0, 0], 'the microphone is closed') };
  }

  test('held, then lifted: it waits for the player, and nothing is sent', async () => {
    const m = mic(); m.recorder.press(); assert.equal(m.phase(), 'opening');
    m.pass(700); await m.wake(); assert.equal(m.phase(), 'recording'); assert.equal(m.recorder.look().ms, 0, 'the clock starts with the sound, not the touch');
    m.pass(12_400); assert.equal(m.recorder.look().ms, 12_400); assert.equal(m.recorder.look().levels.length, 40);
    m.recorder.release(); assert.equal(m.phase(), 'finishing'); assert.equal(m.recorder.look().ms, 12_400); m.finish();
    const { phase, ready } = m.recorder.getState(); assert.equal(phase, 'ready'); assert.deepEqual([ready!.kind, ready!.ms, ready!.blob.type, ready!.blob.size], ['webm', 12_400, 'audio/webm', 100]); assert.ok(readBars(ready!.bars));
    m.closed(); assert.deepEqual(m.log.told, []);
    m.recorder.press(); assert.equal(m.phase(), 'ready', 'a press does not lose it'); m.recorder.clear(); assert.deepEqual(m.recorder.getState(), { phase: 'idle', ready: null });
  });
  test('at sixty seconds it stops by itself, with the finger still down', async () => {
    const m = mic({ type: 'audio/mp4' }); m.recorder.press(); await m.wake(); m.pass(59_950); assert.equal(m.phase(), 'recording'); m.pass(50); assert.equal(m.phase(), 'finishing'); m.finish();
    const { ready } = m.recorder.getState(); assert.deepEqual([ready!.ms, ready!.kind], [60_000, 'mp4']); m.recorder.release(); assert.equal(m.phase(), 'ready'); m.closed();
  });
  test('under a second: ignored, with a short word. One second is enough', async () => {
    const m = mic(); m.recorder.press(); await m.wake(); m.pass(950); m.recorder.release(); m.finish(); assert.equal(m.phase(), 'idle'); assert.deepEqual(m.log.told, [[VOICE_TEXT.hold, 'hint']]); m.closed();
    m.recorder.press(); await m.wake(); m.pass(1000); m.recorder.release(); m.finish(); assert.equal(m.phase(), 'ready');
  });
  test('lifted while the permission was asked, or the microphone was waking: it does not start by itself', async () => {
    const m = mic(); m.recorder.press(); m.recorder.release(); assert.equal(m.phase(), 'opening'); await m.wake();
    assert.equal(m.phase(), 'idle'); assert.equal(m.recorders.length, 0); assert.deepEqual(m.log.told, [[VOICE_TEXT.hold, 'hint']]); m.closed();
  });
  test('refused, refused for good, and no microphone: its own words, and the next press asks again', async () => {
    const no = (name: string, over: Partial<MicDeps> = {}, took = 2000) => {
      let t = 0; return mic({ open: async () => { t += took; throw Object.assign(new Error(), { name }); }, now: () => t, ...over });
    };
    for (const [m, words] of [
      [no('NotAllowedError'), VOICE_TEXT.refused], [no('NotAllowedError', { permission: async () => 'denied' }), VOICE_TEXT.closedInBrowser], [no('NotAllowedError', { permission: async () => null, inApp: () => true }, 20), VOICE_TEXT.closedInApp],
      [no('NotFoundError'), VOICE_TEXT.noMic], [no('NotReadableError'), VOICE_TEXT.noMic],
    ] as const) { for (const n of [1, 2]) { m.recorder.press(); await flush(); assert.equal(m.phase(), 'idle'); assert.equal(m.log.told.length, n); assert.deepEqual(m.log.told[n - 1], [words, 'error']); } }
  });
  test('the microphone was taken by a call: what was recorded stays', async () => {
    const m = mic(); m.recorder.press(); await m.wake(); m.pass(4000); m.finish(); assert.equal(m.phase(), 'ready'); assert.equal(m.recorder.getState().ready!.ms, 4000); m.closed();
  });
  test('the conversation was left at any moment: nothing stays, and the microphone closes', async () => {
    const waking = mic(); waking.recorder.press(); waking.recorder.clear(); await waking.wake(); waking.closed(); assert.equal(waking.phase(), 'idle');
    const m = mic(); m.recorder.press(); await m.wake(); m.pass(3000); m.recorder.clear(); m.closed(); assert.equal(m.phase(), 'idle');
    // The end of the first comes after a second one began: it is not touched
    m.recorder.press(); await m.wake(); m.finish(0); assert.equal(m.phase(), 'recording'); assert.deepEqual([m.log.tracks, m.log.meters], [1, 1]); m.pass(2000); m.recorder.release(); m.finish(); assert.equal(m.phase(), 'ready'); m.closed(); assert.deepEqual(m.log.told, []);
  });
  test('an unknown kind, or too large: told, not kept', async () => {
    for (const over of [{ type: 'audio/ogg' }, { size: VOICE_BYTES + 1 }]) { const m = mic(over); m.recorder.press(); await m.wake(); m.pass(2000); m.recorder.release(); m.finish(); assert.equal(m.phase(), 'idle'); assert.deepEqual(m.log.told, [[VOICE_TEXT.failed, 'error']]); m.closed(); }
  });
  test('the finger was taken by the system: it goes on, locked, and the button stops it', async () => {
    const m = mic(); m.recorder.press(); await m.wake(); m.pass(3000); m.recorder.lock(); m.recorder.lock(); assert.deepEqual(m.recorder.getState(), { phase: 'recording', ready: null, locked: true });
    m.pass(5000); assert.equal(m.recorder.look().ms, 8000); m.recorder.release(); m.finish(); assert.equal(m.phase(), 'ready'); assert.equal(m.recorder.getState().ready!.ms, 8000); assert.equal(m.recorder.getState().locked, undefined); m.closed();
    m.recorder.lock(); assert.equal(m.phase(), 'ready'); m.recorder.clear(); m.recorder.lock(); assert.equal(m.phase(), 'idle');
  });
  test('locked, it still stops at sixty seconds, and under a second it is ignored', async () => {
    const m = mic(); m.recorder.press(); await m.wake(); m.recorder.lock(); m.pass(60_000); m.finish(); assert.equal(m.recorder.getState().ready!.ms, 60_000); m.recorder.clear();
    m.recorder.press(); await m.wake(); m.recorder.lock(); m.pass(500); m.recorder.release(); m.finish(); assert.equal(m.phase(), 'idle'); assert.deepEqual(m.log.told, [[VOICE_TEXT.hold, 'hint']]);
  });
  test('taken while the microphone wakes or its permission is asked: it does not start by itself', async () => {
    const m = mic(); m.recorder.press(); m.recorder.lock(); await m.wake(); assert.equal(m.phase(), 'idle'); assert.equal(m.recorders.length, 0); m.closed();
  });
  test('three silent seconds are told; a level that is not known is not called silence', async () => {
    for (const [level, silent] of [[0, true], [0.3, false], [null, false]] as const) { const m = mic({ level }); m.recorder.press(); await m.wake(); m.pass(2900); assert.equal(m.recorder.look().silent, false); m.pass(200); assert.equal(m.recorder.look().silent, silent); m.recorder.clear(); }
  });
});

describe('the finger', () => {
  const finger = (type: string, pointerId: number) => Object.assign(new Event(type, { cancelable: true }), { pointerId });
  const press = (capture: () => void = () => {}) => { const win = new EventTarget() as any; const button = Object.assign(new EventTarget(), { setPointerCapture: capture }) as any; const log = { ends: 0, taken: 0 }; const forget = holdPress({ pointerId: 7, currentTarget: button }, { onLift: () => { log.ends += 1; }, onCancel: () => { log.taken += 1; } }, win); return { win, button, log, forget }; };
  test('leaving the button, moving, or a second finger: it goes on. Only its own lift ends it, once', () => {
    const { win, log } = press();
    for (const type of ['pointerleave', 'pointerout', 'pointermove', 'lostpointercapture']) win.dispatchEvent(finger(type, 7));
    win.dispatchEvent(finger('pointerup', 8)); win.dispatchEvent(finger('pointercancel', 8)); assert.deepEqual(log, { ends: 0, taken: 0 });
    win.dispatchEvent(finger('pointerup', 7)); win.dispatchEvent(finger('pointerup', 7)); assert.equal(log.ends, 1);
  });
  test('taken by the system: not a lift, and none after it counts. Without capture it still hears the lift, and after leaving the screen nothing', () => {
    const a = press(); a.win.dispatchEvent(finger('pointercancel', 7)); a.win.dispatchEvent(finger('pointerup', 7)); assert.deepEqual(a.log, { ends: 0, taken: 1 });
    const t = press(); t.button.dispatchEvent(new Event('touchcancel')); t.win.dispatchEvent(finger('pointerup', 7)); t.button.dispatchEvent(new Event('touchcancel')); assert.deepEqual(t.log, { ends: 1, taken: 1 }, 'a real lift after it still ends it');
    const b = press(() => { throw new Error('gone'); }); b.win.dispatchEvent(finger('pointerup', 7)); assert.equal(b.log.ends, 1);
    const c = press(); c.forget(); c.win.dispatchEvent(finger('pointerup', 7)); assert.equal(c.log.ends, 0);
  });
  test('the button refuses the scroll, the "back" and the selection from their first touch, and nothing after it is gone', () => {
    const button = new EventTarget() as any; const forget = refuseGestures(button)!;
    const refused = (type: string) => { const e = new Event(type, { cancelable: true }); button.dispatchEvent(e); return e.defaultPrevented; };
    assert.deepEqual(['touchstart', 'touchmove', 'touchend', 'click'].map(refused), [true, true, false, false]); forget(); assert.equal(refused('touchstart'), false); assert.equal(refuseGestures(null), undefined);
    const box = read('src/components/chat/Composer.tsx'); for (const part of ['ref={refuseGestures}', "onLift: () => recorder.release('lifted'), onCancel: () => recorder.lock(", "const blur = () => recorder.lock('blur')", "if (document.hidden) recorder.release('hidden')", 'touch-none select-none [-webkit-touch-callout:none]', 'onContextMenu={(e) => e.preventDefault()}']) assert.ok(box.includes(part), part);
    assert.ok(!/onPointer(Leave|Out|Up|Cancel)|onLostPointerCapture/.test(box));
  });
});

describe('playing', () => {
  function player() {
    const log = { quiet: 0, urls: 0, played: [] as string[] }; const refuse: string[] = [];
    const sound: any = { src: '', currentTime: 0, pause() { sound.onpause?.(); }, play: async () => { log.played.push(sound.src); const name = !sound.src.startsWith('data:') && refuse.shift(); if (name) throw Object.assign(new Error(), { name }); } };
    const p = createVoicePlayer({ audio: () => sound, url: () => { log.urls += 1; return `blob:${log.played.length}`; }, drop: () => { log.urls -= 1; }, quiet: () => { log.quiet += 1; } });
    return { p, sound, log, refuse, now: () => [p.getState().key, p.getState().phase] };
  }
  const blob = async () => ({ blob: new Blob(['x']) });
  test('one at a time; pause, go on, and the end. The touch itself starts a sound, before the bytes come', async () => {
    const a = player(); let come!: (v: any) => void;
    const first = a.p.toggle('1', () => new Promise((r) => { come = r; })); assert.deepEqual(a.now(), ['1', 'loading']); assert.match(a.log.played[0], /^data:audio\/wav/); assert.equal(a.log.quiet, 1);
    const wav = Buffer.from(a.log.played[0].split(',')[1], 'base64'); assert.equal(wav.toString('latin1', 0, 4) + wav.toString('latin1', 8, 12), 'RIFFWAVE'); assert.equal(wav.readUInt32LE(4), wav.length - 8); assert.equal(wav.readUInt32LE(40), wav.length - 44);
    come(await blob()); await first; assert.deepEqual(a.now(), ['1', 'playing']);
    a.sound.currentTime = 2.5; a.sound.ontimeupdate(); assert.equal(a.p.getState().at, 2500);
    await a.p.toggle('1', blob); assert.deepEqual(a.now(), ['1', 'paused']); await a.p.toggle('1', async () => { throw new Error('asked again'); }); assert.deepEqual(a.now(), ['1', 'playing']); assert.equal(a.p.getState().at, 2500);
    await a.p.toggle('2', blob); assert.deepEqual(a.now(), ['2', 'playing']); assert.equal(a.log.urls, 1);
    a.sound.onended(); assert.deepEqual(a.now(), [null, 'stopped']); assert.equal(a.log.urls, 0);
  });
  test('stopped while its bytes were coming: it does not start', async () => {
    const a = player(); let come!: (v: any) => void; const work = a.p.toggle('1', () => new Promise((r) => { come = r; })); a.p.stop(); come(await blob()); await work; assert.deepEqual(a.now(), [null, 'stopped']); assert.equal(a.log.played.length, 1);
  });
  test('not found, a broken file, and a touch that was too long ago', async () => {
    const a = player(); await a.p.toggle('1', async () => ({ error: 'x', gone: true })); assert.deepEqual(a.p.getState(), { key: '1', phase: 'failed', at: 0, error: 'x', gone: true });
    a.refuse.push('NotSupportedError'); await a.p.toggle('1', blob); assert.deepEqual([...a.now(), a.p.getState().error], ['1', 'failed', VOICE_TEXT.notPlayed]);
    a.refuse.push('NotAllowedError'); await a.p.toggle('1', blob); assert.deepEqual(a.now(), ['1', 'paused']); await a.p.toggle('1', async () => { throw new Error('asked again'); }); assert.deepEqual(a.now(), ['1', 'playing']);
  });
});

const BOB = { id: 2, name: 'Bob', username: 'bob' };
const SHAPE = { kind: 'webm' as const, ms: 12_000, bars: BARS };
const READY: ReadyVoice = { ...SHAPE, blob: new Blob(['recorded'], { type: 'audio/webm' }) };
const settle = async () => { await flush(); await new Promise((r) => setImmediate(r)); await flush(); };
const HIDDEN = { status: 403, body: { code: 'CHAT_VOICE_HIDDEN', error: 'غير متاحة' } };
async function app({ voice = true, friendOff = false } = {}) {
  const saved = new Map<string, string>(); const env = { online: true, voice, friendOff }; const calls: { action: string; input: any }[] = [];
  const messages: any[] = [{ seq: 1, mine: false, body: 'رسالة صوتية', createdAt: new Date().toISOString(), voice: SHAPE }];
  const instead: Record<string, ({ status: number; body: any } | Error)[]> = {};
  const store = createChatStore({
    fetch: async (url, init) => {
      const input = init?.body ? JSON.parse(String(init.body)) : Object.fromEntries(new URL(url, 'http://x').searchParams); calls.push({ action: input.action, input });
      const json = (body: any, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
      const other = instead[input.action]?.shift(); if (other instanceof Error) throw other; if (other) return json(other.body, other.status);
      if (input.action === 'chat-list') return json({ conversations: [{ conversationId: 7, player: BOB, lastMessage: messages.at(-1), unread: 0, otherDeliveredSeq: 0, otherReadSeq: 0 }], ...(env.voice ? { voice: true } : {}) });
      if (input.action === 'chat-messages') return json({ conversationId: 7, messages, hasMore: false, myReadSeq: 9, otherDeliveredSeq: 0, otherReadSeq: 0, canSend: true, ...(env.friendOff ? { voiceOff: true } : {}) });
      if (input.action === 'chat-voice') return new Response('theirs', { headers: { 'content-type': 'audio/webm' } });
      if (input.action === 'chat-voice-off') return json({ success: true });
      const message = { seq: messages.length + 1, mine: true, body: input.body ?? 'رسالة صوتية', createdAt: new Date().toISOString(), ...(input.voice ? { voice: { ...SHAPE, ms: 11_980 } } : {}) }; messages.push(message);
      return json({ conversationId: 7, message });
    },
    storage: () => ({ getItem: (k: string) => saved.get(k) ?? null, setItem: (k: string, v: string) => void saved.set(k, v), removeItem: (k: string) => void saved.delete(k) }),
    hasToken: () => true, isActive: () => true, isOnline: () => env.online,
  });
  store.allow(true); store.start(1); await settle(); store.openThread(BOB); await settle();
  return { store, env, calls, instead, saved, of: (action: string) => calls.filter((c) => c.action === action), outbox: () => store.getState().outbox[2] ?? [], thread: () => store.getState().threads[2], end: () => store.start(null) };
}

describe('sending and hearing', () => {
  test('sent with its bars and the reply; its sender hears it without asking the server, before and after', async () => {
    const a = await app(); a.instead['chat-voice-send'] = [new Error('network')];
    await a.store.sendVoice(2, READY, { seq: 1, mine: false, body: 'x' }); await settle(); const [item] = a.outbox();
    assert.deepEqual([item.state, item.body, item.voice], ['failed', 'رسالة صوتية', SHAPE]); assert.equal(await (await a.store.openVoice(2, item.clientId)).blob!.text(), 'recorded');
    await a.store.retry(2, item.clientId); await settle(); const [first, again] = a.of('chat-voice-send').map((c) => c.input);
    assert.deepEqual(first, again, 'the same number: never twice'); assert.deepEqual([first.friendId, Buffer.from(first.voice, 'base64').toString(), first.bars, first.replyTo], [2, 'recorded', BARS, 1]);
    assert.equal(a.outbox().length, 0); assert.equal(a.thread().messages.at(-1)!.voice!.ms, 11_980); assert.equal(await (await a.store.openVoice(2, '2')).blob!.text(), 'recorded'); assert.equal(a.of('chat-voice').length, 0); a.end();
  });
  test('the other\'s: asked for once, by its number, only when played', async () => {
    const a = await app(); assert.equal(a.of('chat-voice').length, 0); assert.equal(await (await a.store.openVoice(2, '1')).blob!.text(), 'theirs'); await a.store.openVoice(2, '1');
    assert.deepEqual(a.of('chat-voice').map((c) => c.input), [{ action: 'chat-voice', conversationId: '7', seq: '1' }]);
    a.store.start(3); await settle(); a.store.openThread(BOB); await settle(); await a.store.openVoice(2, '1'); assert.equal(a.of('chat-voice').length, 2, 'another player finds none of them'); a.end();
  });
  test('refused: the words of the server. Not there: no second try', async () => {
    const a = await app(); a.instead['chat-voice'] = [{ status: 429, body: { code: 'VOICE_READS_FULL', error: 'حاول غداً' } }, { status: 404, body: { code: 'VOICE_NOT_FOUND', error: 'غير موجودة' } }, new Error('x')];
    assert.deepEqual(await a.store.openVoice(2, '1'), { error: 'حاول غداً' }); assert.deepEqual(await a.store.openVoice(2, '1'), { error: 'غير موجودة', gone: true }); assert.deepEqual(await a.store.openVoice(2, '1'), { error: VOICE_TEXT.notPlayed }); a.end();
  });
  test('never kept on the device, and without a connection it waits', async () => {
    const a = await app(); a.env.online = false; void a.store.send(2, 'سلام'); void a.store.sendVoice(2, READY); await settle();
    const kept = a.saved.get('matin_chat_outbox_1')!; assert.ok(kept.includes('سلام') && !kept.includes('voice') && !kept.includes('صوتية')); a.env.online = true; a.store.setOnline(); await settle(); await settle();
    assert.deepEqual([a.of('chat-voice-send').length, a.outbox().length], [1, 0]); a.end();
  });
  test('the friend receives none: known before, or from the refusal. The choice is mine for each friend', async () => {
    const a = await app({ friendOff: true }); assert.equal(a.thread().voiceOff, true); a.end();
    const b = await app(); b.env.friendOff = true; b.instead['chat-voice-send'] = [{ status: 403, body: { code: 'VOICE_OFF', error: VOICE_TEXT.friendOff } }]; await b.store.sendVoice(2, READY); await settle(); assert.equal(b.thread().voiceOff, true);
    assert.equal(await b.store.setVoiceOff(2, true), null); assert.deepEqual(b.store.getState().voiceOffIds, [2]); assert.deepEqual(b.store.getState().imagesOffIds, []); await b.store.setVoiceOff(2, false); assert.deepEqual(b.store.getState().voiceOffIds, []); b.end();
  });
  test('the server names no voice, as when row 17 is not there: the app has none, neither the microphone nor the guide nor the settings', async () => {
    const a = await app({ voice: false }); assert.deepEqual([a.store.getState().visible, a.store.getState().voice, a.store.getState().voiceOffIds], [true, false, []]); a.end();
    const src = (p: string) => readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8');
    assert.match(src('lib/chatStore.ts'), /voice: answer\.body\.voice === true/); assert.match(src('components/chat/GroupThread.tsx'), /const canVoice = voice && info\?\.canVoice === true/);
    assert.match(src('components/guide/GuideModal.tsx'), /'chat-voice': voice/); assert.match(src('components/chat/GroupGuide.tsx'), /const voice = useChatVoice\(\)/);
  });
  test('hidden: nothing is sent or asked for. Turned off meanwhile: from any answer, and the chat stays', async () => {
    const a = await app({ voice: false }); await a.store.sendVoice(2, READY); assert.ok((await a.store.openVoice(2, '1')).error); assert.equal(a.calls.filter((c) => c.action.includes('voice')).length, 0); a.end();
    const b = await app(); b.instead['chat-voice'] = [HIDDEN]; await b.store.openVoice(2, '1'); assert.deepEqual([b.store.getState().voice, b.store.getState().visible], [false, true]); b.end();
  });
});

describe('on the screen', () => {
  const box = (over: object = {}) => html(Composer, { friendId: 2, name: 'Bob', onSent() {}, store: { getDraft: () => '', setDraft() {}, send() {} }, ...over });
  /** A device that records. */
  const able = (work: () => void) => {
    const had = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { mediaDevices: { getUserMedia() {} } } }); (globalThis as any).MediaRecorder = supportsAll;
    try { work(); } finally { delete (globalThis as any).MediaRecorder; if (had) Object.defineProperty(globalThis, 'navigator', had); else delete (globalThis as any).navigator; }
  };
  const supportsAll = { isTypeSupported: (t: string) => !t.includes('ogg') };
  const draft = (text: string) => ({ getDraft: () => text, setDraft() {}, send() {} });
  test('the microphone in the place of "send" while nothing is written; spaces are nothing', () => able(() => {
    for (const text of ['', '   ']) { const out = box({ onVoice() {}, store: draft(text) }); assert.ok(out.includes('data-chat-mic') && !out.includes('type="submit"') && !out.includes('data-chat-voice-strip')); }
    const written = box({ onVoice() {}, store: draft('سلام') }); assert.ok(!written.includes('data-chat-mic') && written.includes('type="submit"'));
  }));
  test('hidden, or on a device that does not record: the faint "send", as before', () => {
    able(() => assert.ok(!box().includes('data-chat-mic') && box().includes('type="submit"'))); assert.ok(!box({ onVoice() {} }).includes('data-chat-mic'));
  });
  test('while recording: the clock, then what is left; ready: delete, play, and its length', () => {
    const strip = (ms: number, over: object = {}) => html(VoiceStrip, { recorder: { look: () => ({ ms, levels: [0.1], silent: false, ...over }) }, phase: 'recording', ready: null, onDelete() {} });
    assert.ok(strip(12_000).includes('0:12')); assert.ok(strip(51_000).includes('بقي 9')); assert.ok(strip(4000, { silent: true }).includes(VOICE_TEXT.silent)); assert.match(strip(1), /motion-reduce/);
    const ready = html(VoiceStrip, { recorder: {}, phase: 'ready', ready: READY, onDelete() {} }); assert.ok(['حذف التسجيل', 'تشغيل التسجيل، 12 ثانية', '0:12'].every((w) => ready.includes(w)));
  });
  test('in the conversation: its bars and length with nothing downloaded; a device that cannot play it is told', () => {
    const note = (over: object = {}) => html(VoiceNote, { id: '1', voice: SHAPE, mine: false, onDark: false, load: async () => ({}), playable: true, ...over });
    assert.ok(note().includes('aria-label="تشغيل رسالة صوتية، 12 ثانية"') && note().includes('0:12')); assert.equal(note().split('border-radius').length + note().split('height:').length - 2, 40);
    const old = note({ playable: false }); assert.ok(old.includes(VOICE_TEXT.update) && old.includes('disabled=""')); assert.match(note({ load: undefined }), /disabled=""/);
  });
  test('hidden: an old one is a word. Deleted: as any other', () => {
    const bubble = (over: object) => html(MessageBubble, { id: '1', body: 'رسالة صوتية', mine: false, time: '1', joined: false, onMenu() {}, ...over });
    assert.ok(bubble({}).includes('>رسالة صوتية</p>') && !bubble({}).includes('data-chat-voice')); assert.ok(bubble({ voice: SHAPE }).includes('data-chat-voice')); assert.ok(!bubble({ voice: SHAPE, deleted: true, body: '' }).includes('data-chat-voice'));
    assert.ok(bubble({ voice: SHAPE, mine: true, status: 'failed', error: 'لم تُرسل' }).includes('لم تُرسل · إعادة المحاولة'));
  });
  test('the choice for one friend, apart from the images', () => {
    const show = (over: object) => html(ChatProfile, { player: BOB, muted: false, pinned: false, canSetPrefs: true, hasMessages: true, blocked: false, theme: 'mint', onTheme() {}, ...over });
    assert.ok(!show({ onImagesOff: async () => {} }).includes('صوتية')); const on = show({ onVoiceOff: async () => {}, voiceOff: true }); assert.ok(on.includes('لا أستقبل رسائل صوتية من هذا الصديق') && on.includes('data-chat-voice-off') && !on.includes('data-chat-images-off')); assert.match(on, /role="switch" aria-checked="true"/);
  });
  test('the guards of the conversation: nothing while hidden, asked before recording, neither copied nor forwarded', () => {
    const screen = read('src/components/chat/ChatThread.tsx');
    for (const guard of ['onVoice={voice ? ', 'voice={voice ? item.voice : undefined}', 'onVoiceOff={voice && ', 'mayRecord={mayRecord}', 'if (thread.voiceOff)', '!item.imageRemoved && !item.voice && !item.voiceRemoved) list.push({ label: \'نسخ\'', 'item.seq !== null && !item.deleted && !item.voice && ', 'voicePlayer.stop()']) assert.ok(screen.includes(guard), guard);
    assert.equal(voicePlayer.getState().phase, 'stopped');
  });
  test('locked: told beside the square. The button is 56 pixels to touch, and out of the edges of a phone', () => {
    const strip = html(VoiceStrip, { recorder: { look: () => ({ ms: 4000, levels: [0.1], silent: false }) }, phase: 'recording', locked: true, ready: null, onDelete() {} }); assert.ok(strip.includes(VOICE_TEXT.locked) && strip.includes('0:04'));
    able(() => {
      const out = box({ onVoice() {} }); for (const part of ['w-11 h-11', 'before:-top-3 before:-right-3', 'pl-[calc(1.25rem+env(safe-area-inset-left))]', 'pb-[calc(1.25rem+env(safe-area-inset-bottom))]']) assert.ok(out.includes(part), part);
      assert.ok(!box().includes('pl-[calc(1.25rem'), 'nothing moves while the voice messages are hidden'); assert.ok(!out.includes('data-touch-log'));
    });
  });
  test('the log of touches is of the trial alone', () => {
    assert.match(read('vite.config.ts'), /__MATIN_TOUCH_LOG__: JSON\.stringify\(command === 'serve' && Boolean\(TRIAL_HTTPS\)\)/); assert.ok(read('src/components/chat/Composer.tsx').includes("TOUCH_LOG ? lazy(() => import('./TouchLog')) : null")); assert.equal(TOUCH_LOG, false);
    const recorder = read('src/lib/voiceRecorder.ts').split('\n').filter((l) => /\bnote\(/.test(l)); assert.ok(recorder.length >= 5); for (const l of recorder) assert.match(l, /if \(TOUCH_LOG/);
  });
  test('no new package, no native change, and icons only', () => {
    assert.ok(!/voice-recorder|ffmpeg|lamejs|opus/.test(read('package.json')));
    for (const file of ['src/lib/chatVoice.ts', 'src/lib/voiceRecorder.ts', 'src/lib/voicePlayer.ts', 'src/components/chat/VoiceNote.tsx', 'src/components/chat/VoiceStrip.tsx', 'src/components/chat/Composer.tsx', 'api/_lib/chatVoice.ts']) assert.ok(!/\p{Extended_Pictographic}/u.test(read(file)), file);
  });
});

describe('its report (stage 6)', () => {
  test('the player: its own reasons beside "other", and each kind only when it is shown', () => {
    const values = (about: keyof typeof MESSAGE_REPORT_REASONS) => MESSAGE_REPORT_REASONS[about].map((r) => r.value);
    assert.deepEqual(values('voice'), ['indecent_voice', 'child_danger', 'other']); assert.deepEqual(values('image'), ['indecent_image', 'child_danger', 'other']); assert.deepEqual(values('either'), ['offensive_behavior', 'indecent_image', 'child_danger', 'other']);
    assert.deepEqual(values('eitherVoice'), ['offensive_behavior', 'indecent_voice', 'child_danger', 'other']); assert.deepEqual(values('any'), ['offensive_behavior', 'indecent_image', 'indecent_voice', 'child_danger', 'other']);
  });
  test('the admin: covered, with its length, and nothing to save it with or an address', () => {
    const out = html(ReportedVoice, { reportId: 'r1', voice: SHAPE, token: 'secret', playable: true });
    assert.ok(out.includes('رسالة صوتية، 0:12. اضغط للاستماع') && out.includes('يُسجَّل الاستماع باسمك')); assert.ok(!/<audio|<a |href|download|src=|secret|autoplay/i.test(out));
    assert.ok(html(ReportedVoice, { reportId: 'r1', voice: SHAPE, token: '', playable: false }).includes('disabled=""'));
  });
  test('asked for once, with the token in the header, and played again from memory; a refusal is not kept', async () => {
    const asked: any[] = []; let ok = false;
    const load = reportedVoice('r 1', 'secret', (async (url: string, init: any) => { asked.push([url, init.headers.Authorization]); return ok ? new Response('sound', { headers: { 'content-type': 'audio/webm' } }) : new Response('{"message":"لا"}', { status: 410, headers: { 'content-type': 'application/json' } }); }) as any);
    assert.deepEqual([asked.length, await load()], [0, { error: 'لا' }]); ok = true; const first = await load(); assert.ok(first.blob); assert.equal((await load()).blob, first.blob);
    assert.deepEqual(asked, Array(2).fill(['/api/admin?action=reports&view=voice&reportId=r%201', 'Bearer secret']));
  });
  test('the card of the report: listen, delete the sound, and one button for images and sound', () => {
    const card = (voice: object, over: object = {}) => html(ReportCard, { report: { id: 'r1', reason: 'indecent_voice', note: null, status: 'new', createdAt: new Date().toISOString(), reviewedAt: null, reporter: null, reported: { id: 1, name: 'A', username: 'a' }, message: { body: 'رسالة صوتية', sentAt: null, voice } }, canManageUsers: false, busy: false, onReply() {}, onBlock() {}, onImagesStop() {}, onVoiceDelete() {}, ...over });
    const out = card(SHAPE); assert.ok(['صوت غير لائق', 'data-reported-voice', 'حذف الصوت', 'إيقاف الصور والصوت'].every((w) => out.includes(w)));
    const gone = card({ ...SHAPE, removed: true }); assert.ok(gone.includes('data-voice-gone') && !gone.includes('حذف الصوت')); assert.ok(!card(SHAPE, { canHandle: false }).includes('data-report-action'));
  });
  test('the automatic stop: said, with one button that lifts it, and none for who only reads', () => {
    const card = (over: object = {}) => html(ReportCard, { report: { id: 'r1', reason: 'child_danger', note: null, status: 'new', createdAt: new Date().toISOString(), reviewedAt: null, reporter: null, reported: { id: 1, name: 'A', username: 'a', imagesStopped: 'auto' }, message: { body: 'رسالة صوتية', sentAt: null, voice: SHAPE } }, canManageUsers: false, busy: false, onReply() {}, onBlock() {}, onImagesStop() {}, onAutoLift() {}, ...over });
    const out = card(); assert.ok(out.includes('موقوفة تلقائياً حتى المراجعة') && out.includes('رفع الإيقاف التلقائي') && out.includes('لا تنسخ الصورة أو الصوت')); assert.ok(!card({ canHandle: false }).includes('auto-stop-lift'));
    const panel = read('src/components/Admin/GroupReportsPanel.tsx'); assert.ok(panel.includes('data-group-action="auto-stop-lift"') && panel.includes('onAutoLift={liftAuto}'));
  });
  test('the automatic stop after a confirmed violation, the two answers to a report about a child, and an account that is leaving', () => {
    const card = (over: object = {}, props: object = {}) => html(ReportCard, { report: { id: 'r1', reason: 'child_danger', note: null, status: 'new', createdAt: new Date().toISOString(), reviewedAt: null, reporter: null, reported: { id: 1, name: 'A', username: 'a', imagesStopped: 'kept' }, message: { body: 'سلام', sentAt: null }, ...over }, canManageUsers: false, busy: false, onReply() {}, onBlock() {}, onImagesStop() {}, onAutoLift() {}, ...props });
    const out = card({ status: 'reviewed' }); for (const words of ['بعد مخالفة مؤكدة', 'إيقاف دائم', 'رفع الإيقاف التلقائي']) assert.ok(out.includes(words), words); assert.ok(!out.includes('data-report-deletion'));
    const open = card(); assert.ok(open.includes('مخالفة صحيحة') && open.includes('بلاغ غير صحيح')); const other = card({ reason: 'indecent_voice' }); assert.ok(other.includes('تمت المراجعة') && !other.includes('بلاغ غير صحيح'));
    const leaving = card({ deletion: { daysLeft: 12, closed: true } }); assert.ok(leaving.includes('عاجل: صاحبه طلب حذف حسابه') && leaving.includes('باقٍ 12 يوماً') && leaving.includes('فوراً')); assert.ok(card({ deletion: { daysLeft: 5, closed: false } }).includes('باقٍ 5 أيام'));
    const panel = read('src/components/Admin/GroupReportsPanel.tsx'); assert.ok(panel.includes('<DeletionNotice deletion={r.deletion} evidenceUntil={r.evidenceUntil} />') && panel.includes("verdict={report.reason === 'child_danger' ? childVerdict(report) : undefined}"));
  });
  test('a report about a child: each answer says what becomes of the evidence, for an account that stays, that leaves, and that waits for other reports', async () => {
    const { childVerdict, DeletionNotice, KeptEvidenceList } = await import('../src/components/Admin/ReportsPanel.tsx'); const evidenceUntil = new Date(Date.now() + 300 * 864e5).toISOString();
    const now = childVerdict({ evidenceUntil, deletion: { daysLeft: 5, closed: true } }); assert.match(now.reviewed, /^يُحذف الحساب فوراً، ويبقى الدليل حتى .*المؤسس/); assert.match(now.dismissed, /^يُحذف الحساب فوراً، ومعه الدليل/);
    assert.match(childVerdict({ evidenceUntil, deletion: { daysLeft: 32, closed: false } }).reviewed, /عند انتهاء مهلته، ويبقى/); assert.match(childVerdict({ evidenceUntil, deletion: { daysLeft: 5, closed: true, others: true } }).dismissed, /آخر بلاغ/);
    const stays = childVerdict({ evidenceUntil }); assert.match(stays.reviewed, /^يبقى الدليل حتى .*سنة من تاريخ البلاغ، ولو حُذف الحساب/); assert.ok(!stays.reviewed.includes('6 أشهر')); assert.match(childVerdict({ evidenceUntil: '2020-01-01T00:00:00Z' }).reviewed, /تنظيف الليلة/); assert.match(stays.dismissed, /6 أشهر.*حُذف معه/); assert.match(childVerdict({ deletion: { daysLeft: 5, closed: true } }).reviewed, /فوراً، ومعه الدليل/, 'before SQL 62');
    assert.ok(html(DeletionNotice, { deletion: { daysLeft: 5, closed: true }, evidenceUntil }).includes('ويبقى الدليل للمؤسس وحده')); assert.ok(!html(DeletionNotice, { deletion: { daysLeft: 5, closed: true } }).includes('ويبقى الدليل'));
    const item = { reportId: 'r', kind: 'chat', accountId: 7, username: 'old_name', messageAt: evidenceUntil, reportedAt: evidenceUntil, decision: 'new', media: 'voice', until: evidenceUntil }; const list = (over: object) => html(KeptEvidenceList, { items: [{ ...item, ...over }], busyId: null, token: 't', onDecide() {} });
    const open = list({}); for (const words of ['old_name', 'حساب رقم 7', 'مخالفة صحيحة', 'بلاغ غير صحيح', 'data-reported-voice', 'تنظيف الليلة']) assert.ok(open.includes(words), words); const done = list({ decision: 'reviewed', media: 'image' }); assert.ok(done.includes('data-reported-image') && !done.includes('data-kept-action')); const none = html(KeptEvidenceList, { items: [], busyId: null, token: '', onDecide() {} }); assert.ok(none.includes('أدلة محفوظة بعد حذف الحساب: 0') && none.includes('ينتقل الدليل إلى هنا عندما يُحذف حساب عليه بلاغ خطر على طفل')); assert.match(html(KeptEvidenceList, { items: null, busyId: null, token: '', onDecide() {} }), /تعذر تحميلها/);
  });
  test('after an admin deleted it: quiet words, and no icon but ours', () => { const out = html(MessageBubble, { id: '1', body: 'تم حذف الرسالة الصوتية', voiceRemoved: true, mine: false, time: '1', joined: false, onMenu() {} }); assert.ok(out.includes('data-voice-removed') && out.includes('تم حذف الرسالة الصوتية') && !out.includes('data-image-removed')); });
  test('SQL 58 takes every reason of the code, and its rollback gives back the six before it', () => {
    const code = read('api/_lib/playerSafety.ts'); const of = (name: string) => [...code.match(new RegExp(`${name} = \\[(.*?)\\]`))![1].matchAll(/'(\w+)'/g)].map((m) => m[1]); const lists = (file: string) => [...read(`supabase/hotfix/${file}.sql`).matchAll(/CHECK \(reason IN \((.*?)\)\)/g)].map((m) => [...m[1].matchAll(/'(\w+)'/g)].map((x) => x[1]).sort());
    const all = [...new Set(['REPORT_REASONS', 'IMAGE_REPORT_REASONS', 'VOICE_REPORT_REASONS'].flatMap(of))].sort();
    assert.deepEqual(lists('58-chat-voice-safety'), [all, all]); const six = all.filter((r) => r !== 'indecent_voice'); assert.deepEqual(lists('58-rollback'), [six, six]);
  });
});
