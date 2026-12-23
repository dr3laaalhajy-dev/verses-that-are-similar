/** The Qibli mosque: axis, aisles, columns, prayer rows, and a walk from the door to the mihrab. */
import { before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { device, loadCityEngine } from './helpers/city-engine.ts';
// @ts-expect-error plain browser module, no types
import { buildAqsa } from '../public/durub-al-fajr/js/scenes/aqsa.js';
// @ts-expect-error plain browser module, no types
import { AISLE_COLUMNS, DOME_COLUMNS, MIHRAB, NAVE_COLUMNS, NORTH_DOORS, PIERS, SIDE_DOORS } from '../public/durub-al-fajr/js/scenes/aqsa/qibli-mosque.js';
// @ts-expect-error plain browser module, no types
import { QIBLI } from '../public/durub-al-fajr/js/scenes/settings.js';

const RAD = Math.PI / 180;
const KINDS = { wall: 1, paving: 2, wood: 3, metal: 13, carpet: 11, glow: 14, leaf: 6 };
const CARPET_LINE = 0xd8b978;

/** Leaves every door open, as after a visitor has opened them (opening one is tested in aqsa-doors). */
function openAll(player: any) {
  for (const door of player.doors) door.target = 1;
  for (let i = 0; i < 115; i++) player.doorsStep(1 / 115);
}

describe('the Qibli mosque', () => {
  let engine: any;
  let scene: any;

  before(async () => {
    engine = await loadCityEngine('?scene=aqsa');
    Object.assign(device, { touch: true, embedded: true, userAgent: 'Android Mobi' });
    scene = buildAqsa({ Builder: engine.Builder, material: engine.material, tree: engine.tree, door: engine.door, kinds: KINDS });
    scene.finish();
  });

  const axis = QIBLI.bearing * RAD;
  /** A point given by its depth from the front and its distance west (-) or east (+) of the axis. */
  const place = (depth: number, across = 0) => ({
    x: QIBLI.east + Math.sin(axis) * depth - Math.cos(axis) * across,
    z: -(QIBLI.north + Math.cos(axis) * depth + Math.sin(axis) * across),
  });
  const depthOf = (x: number, z: number) => (x - QIBLI.east) * Math.sin(axis) + (-z - QIBLI.north) * Math.cos(axis);

  function walkTo(from: { x: number; z: number }, bearing: number, seconds: number) {
    const player = new engine.Player(scene, null);
    player.floorAt = () => ({ y: 0, type: 'stone' });
    player.setPose({ ...from, yaw: -bearing * RAD, pitch: 0 });
    openAll(player);
    player.held.add('KeyW');
    for (let i = 0; i < seconds * 115; i++) player.step(1 / 115);
    return player;
  }
  const walk = (...way: Parameters<typeof walkTo>) => {
    const { x, z } = walkTo(...way);
    return depthOf(x, z);
  };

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

  const acrossOf = (x: number, z: number) => -(x - QIBLI.east) * Math.cos(axis) + (-z - QIBLI.north) * Math.sin(axis);
  /** Walks through the given points and returns every step as [depth, across]. */
  function route(points: number[][]) {
    const player = new engine.Player(scene, null);
    player.floorAt = () => ({ y: 0, type: 'stone' });
    player.setPose({ ...place(...(points[0] as [number, number])), yaw: 0, pitch: 0 });
    openAll(player);
    player.held.add('KeyW');
    const path: number[][] = [];
    for (const point of points.slice(1)) {
      const goal = place(...(point as [number, number]));
      for (let i = 0; i < 60 * 115 && Math.hypot(player.x - goal.x, player.z - goal.z) > 0.3; i++) {
        player.yaw = Math.atan2(player.x - goal.x, player.z - goal.z);
        player.step(1 / 115);
        path.push([depthOf(player.x, player.z), acrossOf(player.x, player.z)]);
      }
      assert.ok(Math.hypot(player.x - goal.x, player.z - goal.z) < 0.4, `stopped before ${point}`);
    }
    return path;
  }
  const crossing = (path: number[][], axisIndex: number, at: number) =>
    path.filter((p, i) => i && path[i - 1][axisIndex] > at !== p[axisIndex] > at);

  it('has seven doors in the north, the middle one the largest, one in the east and two in the west', () => {
    assert.equal(NORTH_DOORS.length, 7);
    const sizes = NORTH_DOORS.map((d: any) => d.half);
    assert.ok(sizes.every((half: number, i: number) => (i === 3 ? half === Math.max(...sizes) : half < sizes[3])));
    assert.deepEqual(SIDE_DOORS.map((d: any) => d.side), ['east', 'west', 'west']);
  });

  it('from the courtyard to the mihrab the way leads through the main door', () => {
    const path = route([[-12, 5], [-3, 0], [74, 0]]);
    const [through, ...more] = crossing(path, 0, 6.75);
    assert.equal(more.length, 0);
    assert.ok(Math.abs(through[1]) < NORTH_DOORS[3].half);
  });

  NORTH_DOORS.forEach((door: any, i: number) => {
    it(`one can go in and out through northern door ${i + 1}`, () => {
      const path = route([[-4, door.x], [11, door.x], [-4, door.x]]);
      const crossed = crossing(path, 0, 6.75);
      assert.equal(crossed.length, 2);
      for (const [, across] of crossed) assert.ok(Math.abs(across - door.x) < door.half);
    });
  });

  SIDE_DOORS.forEach((door: any, i: number) => {
    it(`one can go in and out through side door ${i + 1} (${door.side})`, () => {
      const path = route([[door.z, door.x * 32], [door.z, door.x * 22], [door.z, door.x * 32]]);
      const crossed = crossing(path, 1, door.x * 27);
      assert.equal(crossed.length, 2);
      for (const [depth] of crossed) assert.ok(Math.abs(depth - door.z) < 1.2);
    });
  });

  it('one can go in from the west, reach the mihrab, and leave to the east', () => {
    route([[SIDE_DOORS[1].z, -32], [SIDE_DOORS[1].z, 0], [74, 0]]);
    route([[74, 0], [SIDE_DOORS[0].z, 0], [SIDE_DOORS[0].z, 32]]);
  });

  it('on a phone the hall is loaded well before the doors and kept up to the mihrab', () => {
    const chunk = [...scene.chunks.values()].find((c: any) => c.byLod.flat().some((p: any) => p.name.startsWith('qibli-mosque')));
    const away = (depth: number) => Math.hypot(place(depth).x - chunk.cx, place(depth).z - chunk.cz);
    assert.ok(away(-25) < 54 && away(78) < 54);
  });

  it('nobody walks into the wall of the mihrab, beside the minbar or anywhere along it', () => {
    const wall = QIBLI.depth - 2.5; // where it is drawn
    for (let across = -25; across <= 25; across += 1) {
      for (const turn of [-40, 0, 40]) {
        const { x, z } = walkTo(place(74.5, across), QIBLI.bearing + turn, 4);
        const end = depthOf(x, z);
        // Only the mihrab lets anyone past the line of the wall; it is tested below.
        assert.ok(end < wall - 0.2 || Math.abs(acrossOf(x, z)) < MIHRAB.half - 0.2, `${across} m from the axis, turned ${turn}: depth ${end.toFixed(2)}`);
      }
    }
  });

  it('one can step into the mihrab and out again, but not through its curved wall', () => {
    const wall = QIBLI.depth - 2.5;
    const player = new engine.Player(scene, null);
    player.floorAt = () => ({ y: 0, type: 'stone' });
    const go = (bearing: number, seconds: number, check = () => {}) => {
      player.yaw = -bearing * RAD;
      player.held.add('KeyW');
      for (let i = 0; i < seconds * 115; i++) { player.step(1 / 115); check(); }
      player.held.clear();
    };
    const inNiche = () => {
      const [z, x] = [depthOf(player.x, player.z) - wall, acrossOf(player.x, player.z)];
      assert.ok(z < 0 || (x / MIHRAB.half) ** 2 + (z / MIHRAB.deep) ** 2 < 1, `${x.toFixed(2)} ${z.toFixed(2)}`);
    };
    for (let across = -3; across <= 3; across += 0.25) {
      for (let turn = -75; turn <= 75; turn += 15) {
        player.setPose({ ...place(wall - 1.5, across), yaw: 0, pitch: 0 });
        go(QIBLI.bearing + turn, 3, inNiche);
      }
    }
    player.setPose({ ...place(wall - 2, 0), yaw: 0, pitch: 0 });
    go(QIBLI.bearing, 3, inNiche);
    assert.ok(depthOf(player.x, player.z) > wall + 0.7, `reached ${(depthOf(player.x, player.z) - wall).toFixed(2)} m into it`);
    for (let turn = 0; turn < 360; turn += 20) go(QIBLI.bearing + turn, 0.5, inNiche);
    player.setPose({ ...place(wall + 0.7, 0), yaw: 0, pitch: 0 });
    go(QIBLI.bearing + 180, 2);
    assert.ok(depthOf(player.x, player.z) < wall - 2);
  });

  it('the feet of the arches under the dome are solid', () => {
    for (const side of [-1, 1]) {
      for (const [depth, bearing] of [[QIBLI.dome, 0], [QIBLI.dome, 180]]) {
        const end = walk(place(depth, side * 5.6), QIBLI.bearing + bearing, 5);
        assert.ok(Math.abs(end - QIBLI.dome) < QIBLI.aisle - 0.4, `${side} ${bearing}: ${end.toFixed(2)}`);
      }
    }
  });

  it('the long walls cannot be crossed away from the doors', () => {
    for (const side of [-1, 1]) {
      const end = walk(place(40, side * 32), QIBLI.bearing + side * 90, 6);
      assert.ok(Math.abs(end - 40) < 3);
    }
    const inside = new engine.Player(scene, null);
    inside.floorAt = () => ({ y: 0, type: 'stone' });
    inside.setPose({ ...place(40, 24), yaw: -(QIBLI.bearing - 90) * RAD, pitch: 0 });
    inside.held.add('KeyW');
    for (let i = 0; i < 700; i++) inside.step(1 / 115);
    const start = place(40, 24);
    assert.ok(Math.hypot(inside.x - start.x, inside.z - start.z) < 3);
  });
});
