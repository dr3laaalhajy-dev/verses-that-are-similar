/** The cave under the rock: its measures, and a walk down the stairs and back up. */
import { before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { device, loadCityEngine } from './helpers/city-engine.ts';
// @ts-expect-error plain browser module, no types
import { buildAqsa, groundHeight } from '../public/durub-al-fajr/js/scenes/aqsa.js';
// @ts-expect-error plain browser module, no types
import { CAVE, STAIR_FOOT, STAIR_HEAD, STEPS, caveFloor, fromCave } from '../public/durub-al-fajr/js/scenes/aqsa/cave.js';

const KINDS = { wall: 1, paving: 2, wood: 3, metal: 13, carpet: 11, glow: 14, leaf: 6 };
const CARPET_LINE = 0xd8b978;

describe('the cave under the rock', () => {
  let engine: any;
  let scene: any;

  before(async () => {
    engine = await loadCityEngine('?scene=aqsa');
    Object.assign(device, { touch: true, embedded: true, userAgent: 'Android Mobi' });
    scene = buildAqsa({ Builder: engine.Builder, material: engine.material, tree: engine.tree, door: engine.door, kinds: KINDS });
    scene.finish();
  });

  /** Puts a visitor at a point along the stairs' line; way: 1 towards the cave, -1 out of it. */
  function visitor(along: number, across = 0) {
    const player = new engine.Player(scene, null);
    player.floorAt = (x: number, z: number) => ({ y: groundHeight(x, z), type: 'stone' });
    const [x, z] = fromCave(along, across);
    player.setPose({ x, z, y: groundHeight(x, z), yaw: 0, pitch: 0 });
    return player;
  }
  function walk(player: any, [tx, tz]: number[], seconds: number) {
    player.yaw = Math.atan2(player.x - tx, player.z - tz);
    player.held.add('KeyW');
    for (let i = 0; i < seconds * 115; i++) player.step(1 / 115);
    player.held.clear();
    for (let i = 0; i < 60; i++) player.step(1 / 115);
  }

  it('has the published measures: 6 m a side, 1.5 to 2.5 m high, 16 steps, a shaft of 0.46 by 1.7 m', () => {
    assert.deepEqual([CAVE.half * 2, CAVE.low, CAVE.high, STEPS, CAVE.shaft * 2], [6, 1.5, 2.5, 16, 0.46]);
  });

  it('one walks from the aisle down the stairs into the cave, about it, and back up', () => {
    const player = visitor(STAIR_HEAD + 3);
    assert.equal(player.y, 4);
    walk(player, fromCave(CAVE.middle, 0), 5.5);
    assert.ok(Math.abs(player.y - (4 - CAVE.depth)) < 0.01, `floor ${player.y}`);
    walk(player, fromCave(CAVE.middle - 1.5, 1.5), 3);
    assert.ok(Math.abs(player.y - (4 - CAVE.depth)) < 0.01);
    walk(player, fromCave(CAVE.middle, 0), 0.9);
    walk(player, fromCave(STAIR_FOOT, 0), 1);
    walk(player, fromCave(STAIR_HEAD + 4, 0), 5);
    assert.equal(player.y, 4);
  });

  it('the walls of the cave and the sides of the stairs hold the visitor', () => {
    for (let k = 0; k < 24; k++) {
      const a = (k * Math.PI) / 12;
      if (Math.cos(a) > 0.9) continue;
      const player = visitor(CAVE.middle);
      walk(player, fromCave(CAVE.middle + Math.cos(a) * 9, Math.sin(a) * 9), 4);
      assert.ok(player.y < 1.2, `out through the wall at ${k * 15} degrees`);
    }
    for (const side of [-1, 1]) {
      const player = visitor((STAIR_FOOT + STAIR_HEAD) / 2);
      walk(player, fromCave((STAIR_FOOT + STAIR_HEAD) / 2, side * 6), 3);
      assert.ok(player.y < 3.6);
    }
  });

  it('nobody falls in from the floor above: the rest of the circle stays closed', () => {
    for (let k = 1; k < 24; k++) {
      const a = (k * Math.PI) / 12;
      const [x, z] = [-9.9 + Math.sin(a + 0.708) * 13.5, -1.8 + Math.cos(a + 0.708) * 13.5];
      const player = visitor(STAIR_HEAD + 4);
      player.setPose({ x, z, y: 4, yaw: 0, pitch: 0 });
      walk(player, [-9.9, -1.8], 5);
      assert.equal(player.y, 4, `fell at ${k * 15} degrees`);
      assert.ok(Math.hypot(player.x + 9.9, player.z + 1.8) > 10);
    }
    assert.equal(caveFloor(40, 40), null);
  });

  it('is loaded only near it, and its rows face the Kaaba at 157.3 degrees', () => {
    assert.ok(!scene.globalBatches.some((p: any) => p.name.includes('cave')));
    const pieces = [...scene.chunks.values()].flatMap((c: any) => c.byLod.flat()).filter((p: any) => p.name.startsWith('cave|'));
    assert.ok(pieces.length > 0);
    const bearings = new Set<number>();
    for (const p of pieces) {
      for (let v = 0; v + 3 < p.vc; v++) {
        const t = p.tintByte.subarray(v * 4, v * 4 + 3);
        if (((t[0] << 16) | (t[1] << 8) | t[2]) !== CARPET_LINE) continue;
        const [ax, az, bx, bz] = [0, 2, 6, 8].map((k) => p.posUvFlex[v * 6 + k]);
        const facing = ((Math.atan2(bx - ax, -(bz - az)) * 180) / Math.PI + 270) % 180;
        bearings.add(Math.round(facing * 10) / 10);
        v += 3;
      }
    }
    assert.deepEqual([...bearings], [157.3]);
  });
});
