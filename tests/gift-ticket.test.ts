/**
 * The window of the daily gift (src/components/home/GiftTicket.tsx).
 * Run: node --import tsx --test tests/gift-ticket.test.ts
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { GiftCard } from '../src/components/home/GiftCard';
import { GiftTicket } from '../src/components/home/GiftTicket';

const none = () => {};
const show = (stage: any, more: any = {}) => renderToStaticMarkup(React.createElement(GiftTicket, {
  stage, chest: React.createElement('i', { id: 'chest' }), challenge: 'أجب على 5 أسئلة صحيحة في العقيدة', category: 'العقيدة الإسلامية',
  attempt: 1, points: 50, maxPoints: 50, progressText: '٢ من ٥', progressPercent: 40, timeLeft: '٠٨:٤٥:١٢', playLabel: 'ابدأ تحدي العقيدة',
  onReveal: none, onPlay: none, onClaim: none, onClose: none, ...more,
}));
const lines = (html: string) => [...html.matchAll(/data-gift-line="(\w+)"/g)].map((m) => m[1]);

describe('the daily gift ticket', () => {
  test('before it is opened the challenge stays a secret', () => {
    const html = show('unopened');
    assert.deepEqual(lines(html), ['reward']);
    for (const t of ['هدية اليوم', 'حتى ٥٠ نقطة', 'افتح واكشف التحدي']) assert.ok(html.includes(t), t);
    assert.ok(!html.includes('العقيدة'));
  });
  test('while it is played: the challenge, the progress and what the attempt is worth', () => {
    const html = show('doing', { attempt: 2, points: 40 });
    assert.deepEqual(lines(html), ['reward', 'progress']);
    for (const t of ['في العقيدة', 'المحاولة الثانية', '٤٠ نقطة', '٢ من ٥', 'width:40%', 'ابدأ تحدي العقيدة']) assert.ok(html.includes(t), t);
  });
  test('done: the chest waits to be opened', () => {
    const html = show('ready');
    for (const t of ['أنجزت تحدي اليوم', '٥٠ نقطة', 'افتح الصندوق']) assert.ok(html.includes(t), t);
  });
  test('claimed: the points and the time to the next box', () => {
    const html = show('claimed', { attempt: 11 });
    assert.deepEqual(lines(html), ['earned', 'next']);
    for (const t of ['استلمت هدية اليوم', 'العقيدة الإسلامية، من المحاولة ١١', '٠٨:٤٥:١٢', '٥٠ نقطة']) assert.ok(html.includes(t), t);
  });
  test('the same chest and its movement in every stage', () => {
    for (const s of ['unopened', 'doing', 'ready', 'claimed']) assert.equal(show(s).match(/id="chest"/g)?.length, 1, s);
    const box = readFileSync('src/components/DailyMysteryBox.tsx', 'utf8');
    assert.match(box, /chest=\{\(\s*<Lottie\s+lottieRef=\{setModalLottieRef\}\s+src=\{dollarCoinsChestAnimation\}/);
  });
  test('the card on the home page says what waits inside, and keeps the secret', () => {
    const card = (stage: any) => renderToStaticMarkup(React.createElement(GiftCard, {
      stage, chest: React.createElement('i', { id: 'chest' }), category: 'العقيدة الإسلامية', points: 40, maxPoints: 50, progressText: '٢ من ٥', timeLeft: '٠٨:٤٥:١٢', onOpen: none,
    }));
    const says: Record<string, string[]> = {
      unopened: ['الهدية اليومية', 'حتى ٥٠ نقطة', 'اكشف التحدي'],
      doing: ['العقيدة الإسلامية', 'أنجزت ٢ من ٥', 'تابع التحدي'],
      ready: ['لك ٤٠ نقطة', 'استلم هديتك'],
      claimed: ['استُلمت', '٤٠\u00a0نقطة', '٠٨:٤٥:١٢', 'تفاصيل المكافأة'],
    };
    for (const [stage, texts] of Object.entries(says)) {
      const html = card(stage);
      assert.equal(html.match(/id="chest"/g)?.length, 1, stage);
      for (const t of texts) assert.ok(html.includes(t), `${stage}: ${t}`);
    }
    assert.ok(!card('unopened').includes('العقيدة'));
  });
});
