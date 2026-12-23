/** Minarets, gates and trees of the compound, and the rule that keeps landmarks in view. */
import { before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { device, loadCityEngine } from './helpers/city-engine.ts';
// @ts-expect-error plain browser module, no types
import { buildAqsa } from '../public/durub-al-fajr/js/scenes/aqsa.js';
// @ts-expect-error plain browser module, no types
import { GATES } from '../public/durub-al-fajr/js/scenes/aqsa/gates.js';
// @ts-expect-error plain browser module, no types
import { MINARETS } from '../public/durub-al-fajr/js/scenes/aqsa/minarets.js';
// @ts-expect-error plain browser module, no types
import { PLATFORM, STAIRS, WALLS, insidePolygon, terrain } from '../public/durub-al-fajr/js/scenes/aqsa/plan.js';
// @ts-expect-error plain browser module, no types
import { TREES, isMarked } from '../public/durub-al-fajr/js/scenes/aqsa/trees.js';
// @ts-expect-error plain browser module, no types
import { FLOWER_BEDS, GROVES, MAPPED_TREES } from '../public/durub-al-fajr/js/scenes/aqsa/trees-data.js';
// @ts-expect-error plain browser module, no types
import { sceneFor } from '../public/durub-al-fajr/js/scenes/settings.js';

const KINDS = { wall: 1, paving: 2, wood: 3, metal: 13, carpet: 11, glow: 14, leaf: 6 };

describe('around the two mosques', () => {
  let scene: any;

  before(async () => {
    const engine = await loadCityEngine('?scene=aqsa');
    Object.assign(device, { touch: true, embedded: true, userAgent: 'Android Mobi' });
    scene = buildAqsa({ Builder: engine.Builder, material: engine.material, tree: engine.tree, door: engine.door, kinds: KINDS });
    scene.finish();
  });

  for (const { id, at, height } of MINARETS) {
    it(`the ${id} minaret is ${height} m high`, () => {
      let top = 0;
      for (const p of scene.globalBatches) {
        for (let v = 0; v < p.vc; v++) {
          const [x, y, z] = [0, 1, 2].map((k) => p.posUvFlex[v * 6 + k]);
          if (Math.hypot(x - at[0], z + at[1]) < 2) top = Math.max(top, y);
        }
      }
      assert.ok(Math.abs(top - terrain(at[0], -at[1]) - height) < 0.6, String(top));
    });
  }

  it('there are four minarets and twelve gates, every gate on the wall it was mapped at', () => {
    assert.deepEqual(MINARETS.map((m: any) => m.height), [38.5, 35, 28.5, 23.5]);
    assert.equal(GATES.length, 12);
    for (const gate of GATES) assert.ok(gate.distance < 6, `${gate.id} ${gate.distance}`);
  });

  it('gates look into the compound', () => {
    const outline = WALLS.flatMap((w: any) => w.path.slice(0, -1));
    for (const { id, point, inward } of GATES) {
      const a = (inward * Math.PI) / 180;
      assert.ok(insidePolygon(outline, point[0] + Math.sin(a) * 5, point[1] + Math.cos(a) * 5), id);
    }
  });

  it('trees are where the map has them: one by one, or inside a grove or bed it does not mark tree by tree', () => {
    const mapped = TREES.filter((t: any) => t.mapped);
    assert.deepEqual(mapped.map((t: any) => [t.east, t.north]), MAPPED_TREES.map(([east, north]: number[]) => [east, north]));
    const bare = [...GROVES.map((g: any) => g.points), ...FLOWER_BEDS].filter((points: any) => !isMarked(points));
    for (const { east, north, mapped: known } of TREES) {
      assert.ok(known || bare.some((points: any) => insidePolygon(points, east, north)), `${east} ${north}`);
    }
  });

  it('no tree stands on the platform or on a staircase', () => {
    assert.ok(TREES.length > 150);
    for (const { east, north } of TREES) {
      assert.ok(!insidePolygon(PLATFORM, east, north));
      for (const stair of STAIRS) {
        const [u, v] = stair.local(east, north);
        assert.ok(!(Math.abs(v) < stair.width / 2 && u > 0 && u < stair.foot));
      }
    }
  });

  it('landmarks are drawn at any distance here, and the city keeps its own rule', () => {
    assert.ok(scene.globalBatches.every((p: any) => sceneFor('?scene=aqsa').landmark(p.name)));
    assert.equal(sceneFor('').landmark('horizon|0'), false);
  });
});
