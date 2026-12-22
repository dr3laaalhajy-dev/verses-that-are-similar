/** The town, the valley and the Mount of Olives around the compound: for looking at only. */
import { before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { device, loadCityEngine } from './helpers/city-engine.ts';
// @ts-expect-error plain browser module, no types
import { buildAqsa } from '../public/durub-al-fajr/js/scenes/aqsa.js';
// @ts-expect-error plain browser module, no types
import { WALLS, insidePolygon } from '../public/durub-al-fajr/js/scenes/aqsa/plan.js';
// @ts-expect-error plain browser module, no types
import { LANDMARKS, readBuildings } from '../public/durub-al-fajr/js/scenes/aqsa/surroundings.js';
// @ts-expect-error plain browser module, no types
import { GROUND, TREES_OUTSIDE } from '../public/durub-al-fajr/js/scenes/aqsa/surroundings-data.js';

const KINDS = { wall: 1, paving: 2, wood: 3, metal: 13, carpet: 11, glow: 14, leaf: 6 };
const outline = WALLS.flatMap((w: any) => w.path.slice(0, -1));
const middle = (points: number[][]) => [0, 1].map((k) => points.reduce((sum, p) => sum + p[k], 0) / points.length);

describe('around the compound', () => {
  let engine: any;
  let scene: any;

  before(async () => {
    engine = await loadCityEngine('?scene=aqsa');
    Object.assign(device, { touch: true, embedded: true, userAgent: 'Android Mobi' });
    scene = buildAqsa({ Builder: engine.Builder, material: engine.material, tree: engine.tree, door: engine.door, kinds: KINDS });
    scene.finish();
  });

  it('every building, tower and tree of the town stands outside the walls', () => {
    const buildings = readBuildings();
    assert.equal(buildings.length, 3127);
    for (const { points, top, foot } of buildings) {
      const [east, north] = middle(points);
      assert.ok(!insidePolygon(outline, east, north), `${east} ${north}`);
      assert.ok(top - foot > 2 && top - foot < 80, `${top} ${foot}`);
    }
    for (const { east, north } of LANDMARKS) assert.ok(!insidePolygon(outline, east, north));
    for (const [east, north] of TREES_OUTSIDE) assert.ok(!insidePolygon(outline, east, north));
  });

  it('the Mount of Olives rises in the east, with the valley between it and the compound', () => {
    const rows = GROUND.heights.split(';').map((row: string) => row.split(' ').map(Number));
    const row = rows[GROUND.ys.findIndex((y: number) => y >= 0)];
    const between = (from: number, to: number) => row.filter((_: number, i: number) => GROUND.xs[i] >= from && GROUND.xs[i] <= to);
    assert.ok(Math.max(...between(700, 1200)) > 50);
    assert.ok(Math.min(...between(200, 500)) < -35);
  });

  it('nothing on the neighbours but plain shapes: no crescent, cross, star or writing', () => {
    const code = readFileSync(join(import.meta.dirname, '../public/durub-al-fajr/js/scenes/aqsa/surroundings.js'), 'utf8').replace(/\/\/.*$|\/\*[\s\S]*?\*\//gm, '');
    assert.doesNotMatch(code, /crescent|cross|star|gold|text|hoop/i);
    for (const { kind, sides } of LANDMARKS) assert.ok(kind === 'dome' || sides !== 6);
  });

  it('is only for looking at: no colliders outside, and the walls keep the visitor in', () => {
    const [east, north] = middle(outline);
    let longest = 0;
    for (let bearing = 0; bearing < 360; bearing += 15) {
      const player = new engine.Player(scene, null);
      const a = (bearing * Math.PI) / 180;
      player.setPose({ x: east + Math.sin(a) * 60, z: -north - Math.cos(a) * 60, yaw: Math.PI * 2 - a, pitch: 0 });
      player.held.add('KeyW');
      const from = [player.x, player.z];
      for (let i = 0; i < 115 * 90; i++) player.step(1 / 115);
      const walked = Math.hypot(player.x - from[0], player.z - from[1]);
      longest = Math.max(longest, walked);
      assert.ok(insidePolygon(outline, player.x, -player.z), `${bearing}: ${player.x} ${-player.z}`);
    }
    assert.ok(longest > 60, `the visitor walked only ${longest} m`);
  });
});
