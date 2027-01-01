/**
 * The qibla window: when it may give a direction, and when it must not (src/components/qibla, src/lib/qibla/compassCheck.ts).
 * Run: node --import tsx --test tests/qibla-compass.test.ts
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createCompassCheck, createSteady } from '../src/lib/qibla/compassCheck';
import { declination } from '../src/lib/qibla/declination';
import { norm, qiblaBearing, turnTo } from '../src/lib/qibla/direction';
import { QiblaView, readQibla, type QiblaPlace } from '../src/components/qibla/QiblaView';
import type { Compass } from '../src/hooks/useCompass';

/** A phone turned by hand: 30 degrees a second. pull: what the magnet beside it does to the needle. */
const turnPhone = (degrees: number, pull: (h: number) => number, gyroStart = 200) => {
  const check = createCompassCheck();
  const seen: string[] = [];
  for (let i = 0; i * 1.5 <= degrees; i++) {
    const real = i * 1.5;
    seen.push(check.add({ now: i * 50, heading: norm(real + pull(real)), gyro: norm(gyroStart + real + i * 0.003), doubt: null }));
  }
  return { seen, last: seen.at(-1), progress: check.progress() };
};
const wave = (size: number) => (h: number) => size * Math.sin((h * Math.PI) / 180);

describe('may the compass be trusted', () => {
  test('a clean phone: after half a turn, not before', () => {
    assert.equal(turnPhone(40, wave(0)).last, 'checking');
    assert.equal(turnPhone(190, wave(2)).last, 'good');
    assert.equal(turnPhone(720, wave(3)).last, 'good');
  });
  test('a phone that lies still is never called good', () => {
    const check = createCompassCheck();
    let t = '';
    for (let i = 0; i < 400; i++) t = check.add({ now: i * 50, heading: 90, gyro: 10, doubt: null });
    assert.equal(t, 'checking');
  });
  test('a magnet beside it', () => {
    assert.equal(turnPhone(360, wave(12)).last, 'poor');
    assert.equal(turnPhone(360, wave(40)).last, 'poor');
  });
  test('taken away from the magnet, it is trusted again', () => {
    const check = createCompassCheck();
    let t = '';
    for (let i = 0; i < 1400; i++) {
      const real = i * 1.5;
      t = check.add({ now: i * 50, heading: norm(real + (i < 400 ? wave(30)(real) : 0)), gyro: norm(real), doubt: null });
      if (i === 399) assert.equal(t, 'poor');
    }
    assert.equal(t, 'good');
  });
  test('an iPhone says its doubt itself, and a phone with no gyroscope cannot be checked', () => {
    const say = (doubt: number) => createCompassCheck().add({ now: 0, heading: 0, gyro: null, doubt });
    assert.equal(say(10), 'good');
    assert.equal(say(35), 'poor');
    assert.equal(say(-1), 'poor');
    const check = createCompassCheck();
    assert.equal(check.add({ now: 0, heading: 0, gyro: null, doubt: null }), 'checking');
    assert.equal(check.add({ now: 3000, heading: 0, gyro: null, doubt: null }), 'unknown');
  });
  test('the calm needle goes the short way over the north', () => {
    const steady = createSteady();
    steady(359, 0);
    const next = steady(3, 100);
    assert.ok(Math.abs(turnTo(359, next)) < 4 && turnTo(359, next) > 0);
    assert.ok(Math.abs(turnTo(steady(3, 3000), 3)) < 0.01);
  });
});

const NOON = new Date('2027-01-02T10:00:00Z');
const damascus: QiblaPlace = { lat: 33.5138, lng: 36.2765, metres: 12, city: null };
const read = (place: QiblaPlace, c: Partial<Compass>, was = false) => readQibla(place, { heading: 0, flat: 3, trust: 'good', progress: 1, missing: false, ...c }, NOON, was);
/** What the compass shows when the phone truly faces `real`. */
const needle = (real: number) => norm(real - declination(33.5138, 36.2765, 2027));

describe('what the window says', () => {
  const qibla = qiblaBearing(damascus);
  test('facing it, by the true north and not the magnetic one', () => {
    assert.equal(read(damascus, { heading: needle(qibla) }).facing, true);
    assert.equal(read(damascus, { heading: qibla }).facing, false, 'the magnetic north is 5 degrees away in Damascus');
  });
  test('right, left, and how much', () => {
    const r = read(damascus, { heading: needle(qibla - 43) });
    assert.equal(r.say, 'أدر الجوال يميناً');
    assert.equal(r.under, '٤٣ درجة');
    assert.equal(read(damascus, { heading: needle(qibla + 100) }).say, 'أدر الجوال يساراً');
  });
  test('a tremble does not take the green away', () => {
    assert.equal(read(damascus, { heading: needle(qibla + 4) }).facing, false);
    assert.equal(read(damascus, { heading: needle(qibla + 4) }, true).facing, true);
  });
  test('no direction at all while it may be wrong', () => {
    const jeddah = { lat: 21.4858, lng: 39.1925, city: 'جدة' };
    for (const [why, r] of Object.entries({
      checking: read(damascus, { trust: 'checking' }),
      poor: read(damascus, { trust: 'poor' }),
      standing: read(damascus, { flat: 70 }),
      silent: read(damascus, { heading: null }),
      cityNearMakkah: read({ ...jeddah, metres: null }, {}),
      roughNearMakkah: read({ lat: 21.43, lng: 39.85, metres: 2000, city: null }, {}),
      kaaba: read({ lat: 21.4228, lng: 39.8265, metres: 8, city: null }, {}),
    })) assert.equal(r.qibla, null, why);
    assert.notEqual(read({ ...jeddah, metres: 15 }, {}).qibla, null);
  });
  test('the window draws no needle when no direction may be given', () => {
    const draw = (c: Partial<Compass>, place = damascus) => renderToStaticMarkup(React.createElement(QiblaView, {
      place, compass: { heading: 20, flat: 2, trust: 'good', progress: 1, missing: false, ...c }, now: NOON, wasFacing: false, locating: false, problem: null, onLocate() {}, onClose() {},
    }));
    assert.match(draw({}), /data-qibla-needle/);
    assert.match(draw({}), /data-qibla-sun/);
    assert.doesNotMatch(draw({ trust: 'poor' }), /data-qibla-needle/);
    assert.doesNotMatch(draw({ trust: 'checking' }), /data-qibla-needle/);
    assert.ok(draw({}).includes('من موقعك، بدقة ١٢ م'));
    const city = draw({}, { ...damascus, metres: null, city: 'دمشق' } as any);
    for (const t of ['من مدينة دمشق', 'حدّد موقعي لدقة أكبر', 'فاتبع محرابه']) assert.ok(city.includes(t), t);
  });
});

describe('the place of the player', () => {
  const src = (f: string) => readFileSync(f, 'utf8');
  test('stays in the window: not kept, not sent', () => {
    for (const f of ['src/components/qibla/QiblaCompass.tsx', 'src/components/qibla/QiblaView.tsx', 'src/hooks/useCompass.ts']) {
      assert.doesNotMatch(src(f), /localStorage|sessionStorage|fetch\(|supabase|watchPosition|console\./, f);
    }
  });
  test('the card opens it, and never stands on a city no one chose', () => {
    const dash = src('src/components/Dashboard.tsx');
    assert.match(dash, /\{handheld && <QiblaButton onOpen=\{\(\) => setIsQiblaOpen\(true\)\} \/>\}/);
    assert.equal(dash.split('setIsQiblaOpen(true)').length, 2, 'on a computer the angle is not pressed');
    assert.match(dash, /\{!handheld && \(\s*<div/);
    assert.match(dash, /chosenCity = localStorage\.getItem\('quran_manual_city'\)/);
    assert.match(dash, /city=\{chosenCity\}/);
  });
  test('the site and the Android app may ask for it', () => {
    assert.match(src('vercel.json'), /geolocation=\(self\)/);
    assert.match(src('android/app/src/main/AndroidManifest.xml'), /ACCESS_FINE_LOCATION/);
    assert.doesNotMatch(src('android/app/src/main/AndroidManifest.xml'), /ACCESS_BACKGROUND_LOCATION/);
  });
});
