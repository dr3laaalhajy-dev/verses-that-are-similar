/** The Qibli mosque: axis, aisles, columns, prayer rows, and a walk from the door to the mihrab. */
import { before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { device, loadCityEngine } from './helpers/city-engine.ts';
// @ts-expect-error plain browser module, no types
import { buildAqsa } from '../public/durub-al-fajr/js/scenes/aqsa.js';
// @ts-expect-error plain browser module, no types
import { AISLE_COLUMNS, DOME_COLUMNS, NAVE_COLUMNS, PIERS } from '../public/durub-al-fajr/js/scenes/aqsa/qibli-mosque.js';
// @ts-expect-error plain browser module, no types
import { QIBLI } from '../public/durub-al-fajr/js/scenes/settings.js';

const RAD = Math.PI / 180;
const KINDS = { wall: 1, paving: 2, wood: 3, metal: 13, carpet: 11, glow: 14, leaf: 6 };
const CARPET_LINE = 0xd8b978;

describe('the Qibli mosque', () => {
  let engine: any;
  let scene: any;

  before(async () => {
    engine = await loadCityEngine('?scene=aqsa');
    Object.assign(device, { touch: true, embedded: true, userAgent: 'Android Mobi' });
    scene = buildAqsa({ Builder: engine.Builder, material: engine.material, kinds: KINDS });
    scene.finish();
  });

  const axis = QIBLI.bearing * RAD;
  /** A point given by its depth from the front and its distance west (-) or east (+) of the axis. */
  const place = (depth: number, across = 0) => ({
    x: QIBLI.east + Math.sin(axis) * depth - Math.cos(axis) * across,
    z: -(QIBLI.north + Math.cos(axis) * depth + Math.sin(axis) * across),
  });
  const depthOf = (x: number, z: number) => (x - QIBLI.east) * Math.sin(axis) + (-z - QIBLI.north) * Math.cos(axis);

  function walk(from: { x: number; z: number }, bearing: number, seconds: number) {
    const player = new engine.Player(scene, null);
    player.floorAt = () => ({ y: 0, type: 'stone' });
    player.setPose({ ...from, yaw: -bearing * RAD, pitch: 0 });
    player.held.add('KeyW');
    for (let i = 0; i < seconds * 115; i++) player.step(1 / 115);
    return depthOf(player.x, player.z);
  }

  it('stands on its real axis, 170.3 degrees, with six rows of supports making seven aisles', () => {
    assert.equal(QIBLI.bearing, 170.3);
    const rows = new Set([...NAVE_COLUMNS, ...AISLE_COLUMNS, ...PIERS].map(([x]: number[]) => x.toFixed(2)));
    assert.equal(rows.size + 1, 7);
    assert.equal(NAVE_COLUMNS.length + AISLE_COLUMNS.length + DOME_COLUMNS.length, 42);
  });

  it('its carpet rows face the Kaaba at 157.3 degrees, 13 degrees from the building', () => {
    const bearings = new Set<number>();
    const batches = scene.globalBatches.filter((p: any) => p.name.endsWith(':qibli'));
    for (const p of batches) {
      for (let v = 0; v + 3 < p.vc; v++) {
        const t = p.tintByte.subarray(v * 4, v * 4 + 3);
        if (((t[0] << 16) | (t[1] << 8) | t[2]) !== CARPET_LINE) continue;
        const [ax, az, bx, bz] = [0, 2, 6, 8].map((k) => p.posUvFlex[v * 6 + k]);
        const facing = (Math.atan2(bx - ax, -(bz - az)) / RAD + 90) % 180;
        bearings.add(Math.round((facing < 0 ? facing + 180 : facing) * 10) / 10);
        v += 3;
      }
    }
    assert.deepEqual([...bearings], [157.3]);
  });

  it('one can walk from the courtyard through the main door to the mihrab, and no further', () => {
    const end = walk(place(-6), QIBLI.bearing, 45);
    assert.ok(end > 76 && end < QIBLI.depth, `depth ${end.toFixed(1)}`);
  });

  for (const across of [-22.9, -16.4, -9.8, 9.8, 16.4, 22.9]) {
    it(`the side door ${across} m from the axis is open`, () => {
      assert.ok(walk(place(-4, across), QIBLI.bearing, 12) > 12);
    });
  }

  it('on a phone the hall is loaded well before the doors and kept up to the mihrab', () => {
    const chunk = [...scene.chunks.values()].find((c: any) => c.byLod.flat().some((p: any) => p.name.startsWith('qibli-mosque')));
    const away = (depth: number) => Math.hypot(place(depth).x - chunk.cx, place(depth).z - chunk.cz);
    assert.ok(away(-25) < 54 && away(78) < 54);
  });

  it('the long walls cannot be crossed', () => {
    for (const side of [-1, 1]) {
      const end = walk(place(30, side * 32), QIBLI.bearing + side * 90, 6);
      assert.ok(Math.abs(end - 30) < 3);
    }
    const inside = new engine.Player(scene, null);
    inside.floorAt = () => ({ y: 0, type: 'stone' });
    inside.setPose({ ...place(30, 24), yaw: -(QIBLI.bearing - 90) * RAD, pitch: 0 });
    inside.held.add('KeyW');
    for (let i = 0; i < 700; i++) inside.step(1 / 115);
    const start = place(30, 24);
    assert.ok(Math.hypot(inside.x - start.x, inside.z - start.z) < 3);
  });
});
