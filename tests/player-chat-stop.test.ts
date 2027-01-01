/**
 * The buttons that stop the images and the voice of a player, or the whole chat, on the page of the player in the dashboard.
 * What the server does with them is in chat-images-phase4.test.ts. Run: node --import tsx --test tests/player-chat-stop.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StopForm, stopStep } from '../src/components/Admin/PlayerChatStop';
import { STOP_REASON_MAX, cleanStopReason } from '../api/_lib/chatStopReason';

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const free = { images: null, chat: null };

test('each button does the other of what is now, and an automatic stop is not given back from here', () => {
  const label = (kind: 'images' | 'chat', view: any) => stopStep(kind, { ...free, ...view }).label;
  assert.deepEqual([label('images', {}), label('images', { images: 'admin' }), label('chat', {}), label('chat', { chat: 'admin' }), label('chat', { chat: 'player' })],
    ['إيقاف الصور والصوت', 'إعادة الصور والصوت', 'إيقاف الشات كله', 'إعادة الشات', 'إعادة الشات']);
  for (const images of ['auto', 'kept'] as const) { const s = stopStep('images', { ...free, images }); assert.equal(s.stop, true); assert.match(s.state, /تلقائياً بسبب بلاغ/); }
  assert.match(stopStep('chat', free).before, /ويخرج من كل مجموعاته/); assert.match(stopStep('chat', { ...free, chat: 'admin' }).before, /يُسأل اللاعب عن عمره من جديد[\s\S]*ولا يعود إلى مجموعاته/);
});
test('nothing goes without a reason', () => {
  const form = (reason: string, busy = false) => renderToStaticMarkup(React.createElement(StopForm, { kind: 'images', view: free, reason, busy, onReason() {}, onConfirm() {}, onCancel() {} }));
  const confirm = (html: string) => /<button[^>]*data-confirm-stop[^>]*>/.exec(html)![0];
  assert.match(confirm(form('')), /disabled=""/); assert.match(confirm(form('لا')), /disabled=""/); assert.doesNotMatch(confirm(form('طلب ولي الأمر')), /disabled=""/); assert.match(confirm(form('طلب ولي الأمر', true)), /disabled=""/);
  assert.match(form(''), /data-quick-reason[^>]*>طلب ولي الأمر</);
  assert.equal(cleanStopReason(' طلب\n\tولي  الأمر\u202e '), 'طلب ولي الأمر'); assert.equal(cleanStopReason('س'.repeat(STOP_REASON_MAX + 1)), null);
});
test('on the page of the player, for who handles the reports, with the ops of the reports', () => {
  assert.match(read('src/components/Admin/AdminDashboard.tsx'), /canSeeReportsTab && allows\('reports', 'handle'\) && <PlayerChatStop/);
  const panel = read('src/components/Admin/PlayerChatStop.tsx'); for (const op of ["op: 'images-stop'", "op: 'age-withdraw'", 'action=reports']) assert.ok(panel.includes(op), op);
  assert.doesNotMatch(panel, /\p{Extended_Pictographic}/u);
});
