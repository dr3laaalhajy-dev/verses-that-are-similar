/** The Dome of the Rock and the Dome of the Chain: sizes, ornament, carpet, doors and budget. */
import { before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { device, loadCityEngine } from './helpers/city-engine.ts';
// @ts-expect-error plain browser module, no types
import { buildAqsa } from '../public/durub-al-fajr/js/scenes/aqsa.js';
// @ts-expect-error plain browser module, no types
import { CARPET_BEARING } from '../public/durub-al-fajr/js/scenes/aqsa/carpet.js';
// @ts-expect-error plain browser module, no types
import { CHAIN } from '../public/durub-al-fajr/js/scenes/aqsa/dome-of-the-chain.js';
// @ts-expect-error plain browser module, no types
import { DOME_TOP } from '../public/durub-al-fajr/js/scenes/aqsa/dome-of-the-rock.js';
// @ts-expect-error plain browser module, no types
import { STAR_POINTS } from '../public/durub-al-fajr/js/scenes/aqsa/shapes.js';
// @ts-expect-error plain browser module, no types
import { ROCK } from '../public/durub-al-fajr/js/scenes/settings.js';

const CARPET_LINE = 0xd8b978;
const KINDS = { wall: 1, paving: 2, wood: 3, metal: 13, carpet: 11, glow: 14, leaf: 6 };

describe('the two domes', () => {
  let engine: any;
  let scene: any;
  let pieces: any[];

  before(async () => {
    engine = await loadCityEngine('?scene=aqsa');
    Object.assign(device, { touch: true, embedded: true, userAgent: 'Android Mobi' });
    scene = buildAqsa({ Builder: engine.Builder, material: engine.material, tree: engine.tree, kinds: KINDS });
    scene.finish();
    pieces = [...scene.globalBatches, ...[...scene.chunks.values()].flatMap((c: any) => c.byLod.flat())];
  });

  const triangles = (p: any) => (p.idxArr?.length ?? 0) / 3 + p.bc * 12;
  const draws = (p: any) => (p.vc ? 1 : 0) + (p.bc ? 1 : 0);

  it('the rows of the carpet face the Kaaba, 157.3 degrees, not the axis of the building', () => {
    assert.ok(Math.abs(CARPET_BEARING - 157.3) < 0.05);
    const angles = new Set<number>();
    for (const p of pieces) {
      for (let v = 0; v + 3 < p.vc; v++) {
        const t = p.tintByte.subarray(v * 4, v * 4 + 3);
        if (((t[0] << 16) | (t[1] << 8) | t[2]) !== CARPET_LINE) continue;
        const [ax, az, bx, bz] = [0, 2, 6, 8].map((k) => p.posUvFlex[v * 6 + k]);
        // The first two corners run along the row; people face square to it.
        const along = (Math.atan2(bx - ax, -(bz - az)) * 180) / Math.PI;
        angles.add(Math.round((((along + 90) % 180) + 180) % 180 * 10) / 10);
        v += 3;
      }
    }
    assert.deepEqual([...angles], [157.3]);
  });

  it('stars have eight points, and textures with six-sided cells are not used', () => {
    assert.equal(STAR_POINTS, 8);
    const used = new Set<number>();
    for (const p of pieces) {
      for (let v = 0; v < p.vc; v++) used.add(p.surfByte[v * 4]);
      for (let b = 0; b < p.bc; b++) used.add(p.boxSurf[b * 4]);
    }
    for (const lattice of [20, 21, 22, 23, 24, 26]) assert.ok(!used.has(lattice), `texture ${lattice}`);
    assert.deepEqual([CHAIN.inner, CHAIN.outer], [6, 11]);
  });

  it('no writing is drawn in the scene', () => {
    const dir = join(import.meta.dirname, '../public/durub-al-fajr/js/scenes/aqsa');
    for (const file of readdirSync(dir)) assert.doesNotMatch(readFileSync(join(dir, file), 'utf8'), /[\u0600-\u06FF]/, file);
  });

  it('the dome rises to about 35 m above the platform', () => {
    let top = 0;
    for (const p of scene.globalBatches.filter((b: any) => b.name.endsWith(':rock'))) for (let v = 0; v < p.vc; v++) top = Math.max(top, p.posUvFlex[v * 6 + 1]);
    assert.ok(Math.abs(top - ROCK.floor - DOME_TOP) < 0.6, String(top));
  });

  it('far away a dome is its own simple model, never the engine\'s boxes', () => {
    assert.ok([...scene.chunks.values()].every((c: any) => !c.lodProxyPayload));
    assert.ok(scene.globalBatches.length > 0);
  });

  it('everything together stays inside the phone budget: 120 draw calls and 700 thousand triangles', () => {
    const all = pieces.reduce((n, p) => n + triangles(p), 0);
    const calls = pieces.reduce((n, p) => n + draws(p), 0);
    assert.ok(all < 700_000, `${all} triangles`);
    assert.ok(calls < 120, `${calls} meshes`);
  });

  for (const [name, turn] of [['southern', 0], ['western', 90], ['northern', 180], ['eastern', 270]] as const) {
    it(`the ${name} door can be walked through, and the rock itself cannot be stepped on`, () => {
      const bearing = ((ROCK.bearing + turn) * Math.PI) / 180;
      const player = new engine.Player(scene, null);
      player.floorAt = () => ({ y: ROCK.floor, type: 'stone' });
      const from = ROCK.apothem + 5;
      player.setPose({ x: ROCK.east + Math.sin(bearing) * from, z: -ROCK.north - Math.cos(bearing) * from, yaw: Math.PI - bearing, pitch: 0 });
      player.held.add('KeyW');
      for (let i = 0; i < 115 * 14; i++) player.step(1 / 115);
      const left = Math.hypot(player.x - ROCK.east, player.z + ROCK.north);
      assert.ok(left < ROCK.apothem - 3 && left > 9.6, `stopped ${left.toFixed(1)} m from the centre`);
    });
  }
});
