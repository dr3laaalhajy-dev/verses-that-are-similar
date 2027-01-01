/**
 * The details of a room in the waiting room (src/components/room/RoomDetails.tsx).
 * Run: node --import tsx --test tests/room-details.test.ts
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { RoomDetails, roomModeName } from '../src/components/room/RoomDetails';

const show = (room: any) => renderToStaticMarkup(React.createElement(RoomDetails, { room, onCopyCode() {}, onClose() {} }));
const rows = (html: string) => [...html.matchAll(/data-room-detail="(\w+)"/g)].map((m) => m[1]);
const room = {
  name: 'غرفة الأحبة', code: '4821', gameMode: 'MIXED', categoryFilter: 'السيرة', questionCount: 12, timePerQuestion: 30,
  transitionMode: 'ASYNC', isPrivate: true, password: 'sirr77', player1: { name: 'سعد' },
  surahFilters: { roomSettings: { ayahCompletion: { isSelected: true, levels: ['easy'] }, surahName: { isSelected: true, levels: ['hard'] } } },
};

describe('the details of a room', () => {
  test('everything it was set to, and never its password', () => {
    const html = show(room);
    assert.deepEqual(rows(html), ['name', 'host', 'privacy', 'mode', 'count', 'levels', 'category', 'time', 'transition']);
    for (const t of ['غرفة الأحبة', '4821', 'تحدي مهارات متعددة (مختلط)', 'السيرة', '12 سؤالاً', 'إكمال الآية: سهل', 'اسم السورة: صعب', '30 ثانية', 'تلقائي فردي', 'بكلمة المرور', 'سعد']) assert.ok(html.includes(t), t);
    assert.ok(!html.includes('sirr77'));
  });
  test('an open room with nothing chosen: no time, no difficulty, no code', () => {
    const html = show({});
    assert.deepEqual(rows(html), ['name', 'host', 'privacy', 'mode', 'count', 'category', 'time', 'transition']);
    for (const t of ['غرفة التحدي', 'تحدي المتشابهات', 'جميع التصنيفات', '5 أسئلة', 'بدون وقت محدد', 'متزامن للجميع', 'مفتوح للجميع']) assert.ok(html.includes(t), t);
    assert.doesNotMatch(html, /data-room-code/);
    show(null);
  });
  test('numbers and types are read as Arabic says them', () => {
    assert.ok(show({ questionCount: 1 }).includes('سؤال واحد'));
    assert.ok(show({ questionCount: 2 }).includes('سؤالان'));
    assert.ok(show({ timePerQuestion: 10 }).includes('10 ثوانٍ'));
    assert.equal(roomModeName('who_am_i'), 'تحدي من أنا؟');
  });
  test('the waiting page opens it', () => {
    assert.match(readFileSync(new URL('../src/pages/GroupWaitingPage.tsx', import.meta.url), 'utf8'), /isInfoModalOpen && \([\s\S]*<RoomDetails/);
  });
});
