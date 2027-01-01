/**
 * The qibla: the great circle, the magnetic correction, the sun and the phone's angles (src/lib/qibla).
 * Run: node --import tsx --test tests/qibla-direction.test.ts
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import * as adhan from 'adhan';
import { PRAYER_COUNTRIES } from '../src/data/prayerCities';
import { declination, decimalYear, modelIsOld } from '../src/lib/qibla/declination';
import { KAABA, kmToKaaba, norm, phoneHeading, placeDoubt, qiblaBearing, sunAt, turnTo } from '../src/lib/qibla/direction';

/** NOAA's own test values of WMM2025: year, height (km), latitude, longitude, declination. */
const NOAA = [
  [2025.0, 28.0, 89.0, -121.0, -99.77],
  [2025.0, 48.0, 80.0, -96.0, -29.91],
  [2025.0, 54.0, 82.0, 87.0, 54.89],
  [2025.0, 65.0, 43.0, 93.0, 0.5],
  [2025.0, 51.0, -33.0, 109.0, -5.49],
  [2025.0, 39.0, -59.0, -8.0, -15.75],
  [2025.0, 3.0, -50.0, -103.0, 27.96],
  [2025.0, 94.0, -29.0, -110.0, 15.74],
  [2025.0, 66.0, 14.0, 143.0, -0.19],
  [2025.0, 18.0, 0.0, 21.0, 1.29],
  [2025.5, 6.0, -36.0, -137.0, 20.28],
  [2025.5, 63.0, 26.0, 81.0, 0.51],
  [2025.5, 69.0, 38.0, -144.0, 12.93],
  [2025.5, 50.0, -70.0, -133.0, 57.21],
  [2025.5, 8.0, -52.0, -75.0, 14.91],
  [2025.5, 8.0, -66.0, 17.0, -33.14],
  [2025.5, 22.0, -37.0, 140.0, 9.28],
  [2025.5, 40.0, -12.0, -129.0, 10.76],
  [2025.5, 44.0, 33.0, -118.0, 11.1],
  [2025.5, 50.0, -81.0, -67.0, 28.13],
  [2026.0, 74.0, -57.0, 3.0, -22.51],
  [2026.0, 46.0, -24.0, -122.0, 14.01],
  [2026.0, 69.0, 23.0, 63.0, 1.17],
  [2026.0, 33.0, -3.0, -147.0, 9.71],
  [2026.0, 47.0, -72.0, -22.0, -6.32],
  [2026.0, 62.0, -14.0, 99.0, -1.43],
  [2026.0, 83.0, 86.0, -46.0, -30.61],
  [2026.0, 82.0, -64.0, 87.0, -81.74],
  [2026.0, 34.0, -19.0, 43.0, -14.98],
  [2026.0, 56.0, -81.0, 40.0, -59.77],
  [2026.5, 14.0, 0.0, 80.0, -3.1],
  [2026.5, 12.0, -82.0, -68.0, 29.79],
  [2026.5, 44.0, -46.0, -42.0, -11.36],
  [2026.5, 43.0, 17.0, 52.0, 1.19],
  [2026.5, 64.0, 10.0, 78.0, -1.53],
  [2026.5, 12.0, 33.0, -145.0, 11.96],
  [2026.5, 12.0, -79.0, 115.0, -137.58],
  [2026.5, 14.0, -33.0, -114.0, 18.12],
  [2026.5, 19.0, 29.0, 66.0, 2.24],
  [2026.5, 86.0, -11.0, 167.0, 10.24],
  [2027.0, 37.0, -66.0, -5.0, -17.22],
  [2027.0, 67.0, 72.0, -115.0, 13.73],
  [2027.0, 44.0, 22.0, 174.0, 6.46],
  [2027.0, 54.0, 54.0, 178.0, 0.63],
  [2027.0, 57.0, -43.0, 50.0, -48.27],
  [2027.0, 44.0, -43.0, -111.0, 24.31],
  [2027.0, 12.0, -63.0, 178.0, 57.87],
  [2027.0, 38.0, 27.0, -169.0, 8.48],
  [2027.0, 61.0, 59.0, -77.0, -16.48],
  [2027.0, 67.0, -47.0, -32.0, -13.52],
  [2027.5, 8.0, 62.0, 53.0, 19.39],
  [2027.5, 77.0, -68.0, -7.0, -16.19],
  [2027.5, 98.0, -5.0, 159.0, 7.79],
  [2027.5, 34.0, -29.0, -107.0, 15.64],
  [2027.5, 60.0, 27.0, 65.0, 1.85],
  [2027.5, 73.0, -72.0, 95.0, -102.64],
  [2027.5, 96.0, -46.0, -85.0, 17.93],
  [2027.5, 0.0, -13.0, -59.0, -17.49],
  [2027.5, 16.0, 66.0, -178.0, 0.37],
  [2027.5, 72.0, -87.0, 38.0, -65.44],
  [2028.0, 49.0, 20.0, 167.0, 5.1],
  [2028.0, 71.0, 5.0, -13.0, -6.47],
  [2028.0, 95.0, 14.0, 65.0, -0.51],
  [2028.0, 86.0, -85.0, -79.0, 41.09],
  [2028.0, 30.0, -36.0, -64.0, -4.65],
  [2028.0, 75.0, 79.0, 125.0, -18.59],
  [2028.0, 21.0, 6.0, -32.0, -14.34],
  [2028.0, 1.0, -76.0, -75.0, 29.87],
  [2028.0, 45.0, -46.0, -41.0, -11.68],
  [2028.0, 11.0, -22.0, -21.0, -23.24],
  [2028.5, 28.0, 54.0, -120.0, 15.43],
  [2028.5, 68.0, -58.0, 156.0, 41.57],
  [2028.5, 39.0, -65.0, -88.0, 29.45],
  [2028.5, 27.0, -23.0, 81.0, -13.27],
  [2028.5, 11.0, 34.0, 0.0, 1.57],
  [2028.5, 72.0, -62.0, 65.0, -67.87],
  [2028.5, 55.0, 86.0, 70.0, 67.64],
  [2028.5, 59.0, 32.0, 163.0, 0.15],
  [2028.5, 65.0, 48.0, 148.0, -9.55],
  [2028.5, 95.0, 30.0, 28.0, 4.56],
  [2029.0, 95.0, -60.0, -59.0, 8.58],
  [2029.0, 95.0, -70.0, 42.0, -55.06],
  [2029.0, 50.0, 87.0, -154.0, -73.48],
  [2029.0, 58.0, 32.0, 19.0, 4.11],
  [2029.0, 57.0, 34.0, -13.0, -1.89],
  [2029.0, 38.0, -76.0, 49.0, -64.28],
  [2029.0, 49.0, -50.0, -179.0, 32.11],
  [2029.0, 90.0, -55.0, -171.0, 38.65],
  [2029.0, 41.0, 42.0, -19.0, -4.13],
  [2029.0, 19.0, 46.0, -22.0, -5.65],
  [2029.5, 31.0, 13.0, -132.0, 9.04],
  [2029.5, 93.0, -2.0, 158.0, 7.09],
  [2029.5, 51.0, -76.0, 40.0, -56.34],
  [2029.5, 64.0, 22.0, -132.0, 10.23],
  [2029.5, 26.0, -65.0, 55.0, -63.48],
  [2029.5, 66.0, -21.0, 32.0, -14.63],
  [2029.5, 18.0, 9.0, -172.0, 9.24],
  [2029.5, 63.0, 88.0, 26.0, 36.52],
  [2029.5, 33.0, 17.0, 5.0, 0.89],
  [2029.5, 77.0, -18.0, 138.0, 4.45]
];
const near = (a: number, b: number, by: number, say?: string) => assert.ok(Math.abs(turnTo(a, b)) <= by, `${say ?? ''} ${a} / ${b}`);

describe('the magnetic correction', () => {
  test('every test value NOAA publishes, to its last printed digit', () => {
    assert.ok(NOAA.length >= 12);
    for (const [year, km, lat, lng, d] of NOAA) near(declination(lat, lng, year, km), d, 0.0051, `${lat},${lng} ${year}`);
  });
  test('the years of the model', () => {
    assert.equal(decimalYear(new Date('2026-01-01T00:00:00Z')), 2026);
    assert.equal(modelIsOld(new Date('2029-12-31T00:00:00Z')), false);
    assert.equal(modelIsOld(new Date('2030-01-01T00:00:00Z')), true);
  });
});

describe('the direction of the qibla', () => {
  test('the same as the adhan library in every city of the app but Makkah', () => {
    let checked = 0;
    for (const c of PRAYER_COUNTRIES) for (const k of c.cities) {
      if (kmToKaaba(k) < 30) continue;
      near(qiblaBearing(k), adhan.Qibla(new adhan.Coordinates(k.lat, k.lng)), 0.05, k.name);
      checked++;
    }
    assert.ok(checked > 150);
  });
  test('the day the sun stands over the Kaaba, the sun shows the qibla', () => {
    // 27 or 28 May 09:18 and 15 or 16 July 09:27 UTC: an old way to set a mihrab, and it needs none of our sums.
    for (const at of ['2027-05-28T09:18:00Z', '2027-07-16T09:27:00Z']) {
      const date = new Date(at);
      assert.ok(sunAt(date, KAABA).up > 89.5, `${at} ${sunAt(date, KAABA).up}`);
      for (const [name, lat, lng] of [['Cairo', 30.0444, 31.2357], ['Damascus', 33.5138, 36.2765], ['Istanbul', 41.0082, 28.9784], ['Dubai', 25.2048, 55.2708], ['London', 51.5074, -0.1278], ['Jakarta', -6.2, 106.8]] as const) {
        near(sunAt(date, { lat, lng }).bearing, qiblaBearing({ lat, lng }), 1, `${name} ${at}`);
      }
    }
  });
  test('a doubtful place near Makkah gives a doubtful direction', () => {
    assert.ok(placeDoubt({ lat: 33.5138, lng: 36.2765 }, 50) < 0.01);
    assert.ok(placeDoubt({ lat: 21.43, lng: 39.83 }, 100) > 4);
    assert.equal(placeDoubt(KAABA, 20), 180);
  });
});

describe('where the phone points', () => {
  test('flat: alpha turns against the clock', () => {
    for (const a of [0, 45, 90, 200, 359]) near(phoneHeading(a, 0, 0).heading, norm(360 - a), 1e-6);
  });
  test('a tilt to any side does not move the needle', () => {
    for (const [b, g] of [[30, 0], [0, 30], [25, -35], [-20, 20]]) near(phoneHeading(70, b, g).heading, 290, 1e-6);
  });
  test('a turned screen', () => {
    near(phoneHeading(0, 0, 0, 90).heading, 90, 1e-6);
    near(phoneHeading(0, 0, 0, 270).heading, 270, 1e-6);
  });
  test('how flat it lies', () => {
    assert.equal(Math.round(phoneHeading(10, 0, 0).flat), 0);
    assert.equal(Math.round(phoneHeading(10, 90, 0).flat), 90);
    assert.equal(Math.round(phoneHeading(10, 0, -60).flat), 60);
  });
  test('the shortest way round', () => {
    assert.equal(turnTo(350, 10), 20);
    assert.equal(turnTo(10, 350), -20);
  });
});
