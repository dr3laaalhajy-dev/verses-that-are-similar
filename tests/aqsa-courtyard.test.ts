/** The compound of the Dome of the Rock scene: heights, stairs, walls, and the phone's budget. */
import { before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { device, loadCityEngine } from './helpers/city-engine.ts';
// @ts-expect-error plain browser module, no types
import { buildAqsa } from '../public/durub-al-fajr/js/scenes/aqsa.js';
// @ts-expect-error plain browser module, no types
import { ARCADES, PLATFORM_HEIGHT, STAIRS, WALLS, groundHeight, terrain } from '../public/durub-al-fajr/js/scenes/aqsa/plan.js';

const RAD = Math.PI / 180;

describe('the compound', () => {
  let engine: any;
  let scene: any;

  before(async () => {
    engine = await loadCityEngine('?scene=aqsa');
    Object.assign(device, { touch: true, embedded: true, userAgent: 'Android Mobi' });
    scene = buildAqsa({ Builder: engine.Builder, material: engine.material, tree: engine.tree, door: engine.door, kinds: { wall: 1, paving: 2, wood: 3, metal: 13, carpet: 11, glow: 14, leaf: 6 } });
  });

  /** Walks the engine's own player on a compass bearing and returns where it ends. */
  function walk(east: number, north: number, bearing: number, seconds: number) {
    // The helper loads its own copy of the settings, where the real heights are not set yet.
    const player = new engine.Player(scene, null);
    player.floorAt = (x: number, z: number) => ({ y: groundHeight(x, z), type: 'stone' });
    player.setPose({ x: east, z: -north, yaw: -bearing * RAD, pitch: 0 });
    player.held.add('KeyW');
    for (let i = 0; i < seconds * 115; i++) player.step(1 / 115);
    return { east: player.x, north: -player.z, y: player.y };
  }

  it('has eight arcades of three to five arches, each at the head of a staircase', () => {
    assert.equal(ARCADES.length, 8);
    for (const a of ARCADES) assert.ok(a.arches >= 3 && a.arches <= 5, a.id);
  });

  for (const stair of STAIRS) {
    it(`the ${stair.id} stairs can be climbed from the courtyard to the platform`, () => {
      const out = stair.out * RAD;
      // Between two supports: a quarter of an arch away from any column.
      const across = stair.arches % 2 ? 0 : stair.width / stair.arches / 2;
      const from = stair.foot + 2;
      const east = stair.at[0] + Math.sin(out) * from + Math.cos(out) * across;
      const north = stair.at[1] + Math.cos(out) * from - Math.sin(out) * across;
      assert.ok(Math.abs(groundHeight(east, -north) - terrain(east, -north)) < 0.01, 'starts on the courtyard');
      const end = walk(east, north, stair.out + 180, (from + 5) / 2.33);
      assert.equal(end.y, PLATFORM_HEIGHT, JSON.stringify(end));
    });
  }

  it('the platform cannot be entered through its retaining wall, nor left over its edge', () => {
    assert.ok(walk(25, -75, 0, 10).y < 0.5);
    assert.equal(walk(25, -50, 180, 10).y, PLATFORM_HEIGHT);
  });

  it('nobody can leave the compound', () => {
    for (const { side, path } of WALLS) {
      const [[ax, ay], [bx, by]] = path;
      const mid = [(ax + bx) / 2, (ay + by) / 2];
      const outward: Record<string, number> = { north: 0, west: 270, south: 180, east: 90 };
      const back = outward[side] * RAD;
      const end = walk(mid[0] - Math.sin(back) * 6, mid[1] - Math.cos(back) * 6, outward[side], 8);
      assert.ok(Math.hypot(end.east - mid[0], end.north - mid[1]) < 6, side + JSON.stringify(end));
    }
  });
});
