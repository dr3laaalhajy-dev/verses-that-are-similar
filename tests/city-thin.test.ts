/** Madinat Matin on phones: fewer triangles for what is far, the same shapes. */
import { before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { device, loadCityEngine } from './helpers/city-engine.ts';
// @ts-expect-error plain browser module, no types
import { LEVELS, fromSquare, joinBoxes, levelAt, showBoxes } from '../public/durub-al-fajr/js/scenes/thin.js';

const triangles = (p: any) => (p.idxArr?.length ?? 0) / 3;
const inside = (p: any) => {
  for (const v of p.idxArr) if (v >= p.vc) return false;
  return p.posUvFlex.length === p.vc * 6 && p.normByte.length === p.vc * 4 && p.posUvFlex.every(Number.isFinite);
};
/** Lowest and highest corner on each axis. */
const box = (p: any) => [0, 1, 2].flatMap((axis) => {
  let [low, high] = [Infinity, -Infinity];
  for (let v = 0; v < p.vc; v++) { const at = p.posUvFlex[v * 6 + axis]; low = Math.min(low, at); high = Math.max(high, at); }
  return [low, high];
});

describe('the city on a phone', () => {
  let phone: any, computer: any;
  before(async () => {
    const engine: any = await loadCityEngine('');
    const build = (state: object) => {
      Object.assign(device, state);
      const city = engine.buildCity();
      city.finish({ add() {} }, [{}]);
      return city;
    };
    computer = build({ touch: false });
    phone = build({ touch: true, embedded: true, userAgent: 'iPhone' });
    Object.assign(device, { touch: false, embedded: false, userAgent: '' });
  });
  const pieces = (city: any): any[] => [...city.chunks.values()].flatMap((ch: any) => [...ch.byLod[0], ...ch.byLod[1]]);

  it('a computer draws everything whole', () => {
    assert.ok(pieces(computer).every((p) => !p.levels));
  });

  it('nothing a visitor can stand beside has lost a corner: walls, doors and their rings are whole', () => {
    const count = (city: any) => [...city.chunks.values()].flatMap((ch: any) => ch.byLod.slice(0, 3).flat()).filter((p: any) => p.pass !== 1).reduce((s: number, p: any) => s + triangles(p.levels?.[0] ?? p), 0);
    assert.equal(count(phone), count(computer));
  });

  it('a door belongs to the square it stands in, and is whole for one who stands before it', () => {
    let doors = 0;
    for (const ch of phone.chunks.values()) for (const p of ch.byLod.flat()) {
      if (!p.movable) continue;
      doors++;
      const [x, z] = [p.movable.base.elements[12], p.movable.base.elements[14]];
      assert.equal(ch.key, `${Math.floor(x / 16)}|${Math.floor(z / 16)}`, p.movable.id);
      assert.equal(levelAt(fromSquare(ch, 16, x + 1.5, z + 1.5)), 0);
    }
    assert.equal(doors, 5);
  });

  it('each level has fewer triangles, whole pieces, and stays where it was', () => {
    let thinned = 0;
    for (const p of pieces(phone)) {
      for (let i = 1; i < p.levels.length; i++) {
        thinned++;
        assert.ok(triangles(p.levels[i]) <= triangles(p.levels[i - 1]) && triangles(p.levels[i]) > 0);
        assert.ok(inside(p.levels[i]), p.name);
        const slack = p.pass === 1 ? 1.6 : 2 * LEVELS.slice(0, i).reduce((s: number, l: any) => s + l.cell, 0);
        const [was, is] = [box(p.levels[0]), box(p.levels[i])];
        // Leaves may leave the edge of a crown, but never stand far outside it.
        const off = (v: number, k: number) => (p.pass === 1 ? (k % 2 ? is[k] - v : v - is[k]) : Math.abs(v - is[k]));
        was.forEach((v, k) => assert.ok(off(v, k) <= slack, `${p.name} level ${i}: ${v} ${is[k]}`));
      }
    }
    assert.ok(thinned > 100);
  });

  it('what lies within reach of the visitor stays inside the budget of a phone', () => {
    for (const [x, z] of [[3.45, -15.3], [-20, 4], [0, 20], [3.45, -30]]) {
      let sum = 0;
      for (const ch of phone.chunks.values()) {
        const level = levelAt(fromSquare(ch, 16, x, z));
        [54, 22, 10, 54].forEach((reach, lod) => {
          if (Math.hypot(ch.cx - x, ch.cz - z) > reach) return;
          for (const p of ch.byLod[lod]) sum += triangles(p.levels?.[Math.min(level, p.levels.length - 1)] ?? p) + (p.bc ?? 0) * 12;
        });
      }
      // All around; the picture holds about three quarters of it, hills included.
      assert.ok(sum < 930_000, `${x},${z}: ${sum}`);
    }
  });

  it('a step back and forth does not change the level', () => {
    for (const [i, { near }] of LEVELS.entries()) {
      assert.equal(levelAt(near + 0.1, i), i);
      assert.equal(levelAt(near - 0.1, i + 1), i + 1);
      assert.equal(levelAt(near + 3, i), i + 1);
    }
  });

  it('the rough boxes of the far squares are one drawing, of the asked squares only', () => {
    const squares: any[] = [...phone.chunks.values()];
    const all = joinBoxes(squares);
    assert.ok(inside(all));
    const some = squares.filter((s) => s.boxes).slice(3, 6);
    const index = { array: new Uint32Array(all.idxArr.length), needsUpdate: false };
    let drawn = 0;
    const mesh = { userData: {}, geometry: { index, setDrawRange: (_: number, n: number) => { drawn = n; } } };
    showBoxes(mesh, some);
    assert.equal(drawn, some.reduce((s, { boxes }) => s + boxes.length, 0));
    index.needsUpdate = false;
    showBoxes(mesh, some);
    assert.equal(index.needsUpdate, false, 'nothing is sent again');
  });
});

describe('entering the challenge', () => {
  const page = readFileSync(join(import.meta.dirname, '../src/pages/CityExplorePage.tsx'), 'utf8');
  it('needs nothing from the network but the questions the app already has', () => {
    assert.match(page, /import \{ HalaqahSession, sheikhVoice/);
    assert.doesNotMatch(page, /import\('/);
  });
});
