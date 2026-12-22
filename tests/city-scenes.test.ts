/**
 * The two 3D scenes in the shared engine: the qibla, the settings of each scene, the quality tier each
 * device gets, and that Madinat Matin's own geometry has not changed.
 */
import { before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Coordinates, Qibla } from 'adhan';
import { device, loadCityEngine } from './helpers/city-engine.ts';
// @ts-expect-error plain browser module, no types
import * as qibla from '../public/durub-al-fajr/js/scenes/qibla.js';
// @ts-expect-error plain browser module, no types
import { sceneFor, silentAudio } from '../public/durub-al-fajr/js/scenes/settings.js';
// @ts-expect-error plain browser module, no types
import { buildAqsa } from '../public/durub-al-fajr/js/scenes/aqsa.js';

const read = (file: string) => readFileSync(join(import.meta.dirname, '..', file), 'utf8');

describe('qibla', () => {
  it('the great circle from Jerusalem to the Kaaba is 157.3 degrees, as the adhan library finds', () => {
    assert.ok(Math.abs(qibla.QIBLA_BEARING - 157.3) < 0.05, String(qibla.QIBLA_BEARING));
    const other = Qibla(new Coordinates(qibla.JERUSALEM.lat, qibla.JERUSALEM.lon));
    assert.ok(Math.abs(qibla.QIBLA_BEARING - other) < 0.01);
  });

  it('the building keeps its real axis, 13 degrees from the qibla', () => {
    assert.equal(qibla.QIBLI_BUILDING_BEARING, 170.3);
    assert.ok(Math.abs(qibla.QIBLI_BUILDING_BEARING - qibla.QIBLA_BEARING - 13) < 0.05);
  });

  it('in the scene the qibla points south and east, where the engine camera would look', () => {
    const [x, z] = qibla.bearingToDirection(qibla.QIBLA_BEARING);
    assert.ok(x > 0 && z > 0, 'east is +x and south is +z');
    const yaw = qibla.bearingToYaw(qibla.QIBLA_BEARING);
    assert.ok(Math.abs(-Math.sin(yaw) - x) < 1e-9 && Math.abs(-Math.cos(yaw) - z) < 1e-9);
  });
});

describe('scene settings', () => {
  it('only ?scene=aqsa opens the new scene', () => {
    assert.equal(sceneFor('').id, 'city');
    assert.equal(sceneFor('?scene=aqsa').id, 'aqsa');
    assert.equal(sceneFor('?scene=toString').id, 'city');
  });

  it('Madinat Matin runs with the numbers it always had', () => {
    const { walkLimit, safeLimit, mobileHorizon, cameraFar, shadow, entry, build, start, ground, dust, warmup } = sceneFor('');
    assert.deepEqual(
      { walkLimit, safeLimit, mobileHorizon, cameraFar, shadow, entry },
      {
        walkLimit: 76, safeLimit: 74.5, mobileHorizon: 84, cameraFar: 355,
        shadow: { size: 194, center: [0, 5, 0], distance: 131, far: 285 },
        entry: { x: 3.45, z: -15.3, yaw: 0.12, pitch: 0.08 },
      },
    );
    assert.deepEqual([build, start, ground, dust, warmup], [null, null, null, null, null]);
  });

  it('only the new scene lights the strip that the empty phone shadow map leaves dark', () => {
    assert.equal(sceneFor('').litWithoutShadows, false);
    assert.equal(sceneFor('?scene=aqsa').litWithoutShadows, true);
  });

  it('the new scene is silent, without people, and downloads its files only when opened', () => {
    const aqsa = sceneFor('?scene=aqsa');
    assert.ok(aqsa.silent && !aqsa.halaqat && !aqsa.bakedLight);
    assert.equal(silentAudio().ctx, null);
    assert.doesNotMatch(read('public/durub-al-fajr/js/scenes/settings.js'), /^import .*aqsa\.js/m);
    assert.doesNotMatch(read('public/durub-al-fajr/Play.html'), /aqsa/);
  });
});

describe('engine', () => {
  let engine: any;
  before(async () => { engine = await loadCityEngine(); });

  const triangles = (p: any) => (p.idxArr?.length ?? 0) / 3 + p.bc * 12;
  const meshes = (p: any) => (p.vc ? 1 : 0) + (p.bc ? 1 : 0);
  const sum = (list: any[], of: (p: any) => number) => list.reduce((n, p) => n + of(p), 0);

  it('the geometry of Madinat Matin is unchanged', () => {
    Object.assign(device, { touch: false, embedded: true, userAgent: 'desktop', safe: false });
    const city = engine.buildCity();
    city.finish();
    const chunks = [...city.chunks.values()] as any[];
    assert.deepEqual(
      {
        chunks: chunks.length,
        triangles: [0, 1, 2, 3].map((lod) => sum(chunks.flatMap((c) => c.byLod[lod]), triangles)),
        meshes: [0, 1, 2, 3].map((lod) => sum(chunks.flatMap((c) => c.byLod[lod]), meshes)),
        proxies: chunks.filter((c) => c.lodProxyPayload).length,
        farTriangles: sum(city.globalBatches, triangles),
        lights: city.lights.length,
        colliders: city.colliders.length,
      },
      {
        chunks: 330,
        triangles: [1744141, 1022228, 638146, 531302],
        meshes: [276, 262, 203, 404],
        proxies: 237,
        farTriangles: 276137,
        lights: 204,
        colliders: 1507,
      },
    );
  });

  /** Runs the engine's own setQuality and resize for a device and reports what they chose. */
  function tier(as: Partial<typeof device>, preset: string) {
    Object.assign(device, { touch: false, embedded: true, userAgent: 'desktop', dpr: 3, safe: false }, as);
    const r: any = { setPixelRatio(v: number) { this.ratio = v; }, setSize() {}, setRenderTarget() {}, clear() {} };
    const view = new engine.Renderer(r);
    const target = () => ({ width: 1, samples: 0, setSize() {}, dispose() {} });
    const uniform = (value?: unknown) => ({ value });
    Object.assign(view, {
      hdr: true,
      sceneTarget: target(), mapped: target(), ao: target(), history: target(), resolved: target(),
      mirror: target(), pool: target(), ping: target(), bloom: target(),
      post: { quality: uniform(), pixel: uniform({ set() {} }), invProj: uniform({ set() {} }) },
      uniforms: { uQuality: uniform(), uNearTexel: uniform(), uFarTexel: uniform() },
    });
    view.setQuality(preset);
    return { shadows: !view._skipShadows, nearShadow: view.buffers[0].near.width, pixelRatio: r.ratio, quality: view.quality };
  }

  it('a phone inside the app gets the lowest tier: no shadows and a low pixel ratio', () => {
    const phone = tier({ touch: true, userAgent: 'Android Mobi' }, 'low');
    assert.deepEqual(phone, { shadows: false, nearShadow: 1, pixelRatio: 1.25, quality: 0 });
    assert.equal(tier({ touch: true, userAgent: 'iPhone', embedded: false }, 'low').shadows, false);
    assert.equal(tier({ touch: true, userAgent: 'iPhone', safe: true }, 'low').pixelRatio, 1);
  });

  it('a computer gets full shadows and a sharp picture', () => {
    assert.deepEqual(tier({}, 'high'), { shadows: true, nearShadow: 3072, pixelRatio: 2.5, quality: 1 });
    assert.deepEqual(tier({}, 'ultra'), { shadows: true, nearShadow: 4096, pixelRatio: 2.5, quality: 2 });
  });

  it('the new scene changes the shared shader only where it is tied to the city', () => {
    assert.equal(sceneFor('').shader(engine.surfaceShader), engine.surfaceShader);
    const changed = sceneFor('?scene=aqsa').shader(engine.surfaceShader);
    assert.notEqual(changed, engine.surfaceShader);
    assert.throws(() => sceneFor('?scene=aqsa').shader('void main(){}'), /Shader text not found/);
  });

  it('the ground of the new scene stays loaded at every distance, on a phone too', () => {
    Object.assign(device, { touch: true, embedded: true, userAgent: 'Android Mobi' });
    const scene = buildAqsa({ Builder: engine.Builder, material: engine.material, kinds: { paving: 2 } });
    scene.finish();
    assert.ok(scene.globalBatches.length > 0);
    assert.equal([...scene.chunks.values()].length, 0);
  });
});
