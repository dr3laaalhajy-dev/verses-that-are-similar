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
import { percent } from '../public/durub-al-fajr/js/scenes/options.js';
import { followAppTheme, sceneFor } from '../public/durub-al-fajr/js/scenes/settings.js';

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

  it('the words of the door go into the empty place beside its icon', () => {
    // The engine writes into the first <span> of the hint: the icon must not be one.
    const hint = read('public/durub-al-fajr/Play.html').match(/<div id="hint"[^>]*>(.*?)<kbd>/)?.[1] ?? '';
    assert.match(hint, /<svg/);
    assert.equal(hint.indexOf('<span'), hint.indexOf('<span></span>'));
  });

  it('the pause is called the options of the walk, and keeps every control the engine looks for', () => {
    const html = read('public/durub-al-fajr/Play.html');
    assert.match(html, /<h2 id="pause-title">خيارات الجولة<\/h2>/);
    assert.doesNotMatch(html, /استراحة/);
    for (const id of ['resume', 'quality', 'amb', 'sens', 'reset', 'exit-app', 'btn-pause', 'btn-time', 'btn-interact', 'btn-sprint', 'btn-jump', 'joy-zone', 'joy-knob', 'hint', 'notice', 'btn-halaqah', 'fill', 'stage', 'begin']) {
      assert.equal(html.split(`id="${id}"`).length, 2, id);
    }
  });

  it('the value beside a slider goes from one of its ends to the other', () => {
    assert.equal(percent({ value: '70', min: '0', max: '100' }), 70);
    assert.equal(percent({ value: '50', min: '50', max: '400' }), 0);
    assert.equal(percent({ value: '225', min: '50', max: '400' }), 50);
    assert.equal(percent({ value: '400', min: '50', max: '400' }), 100);
  });

  it('the interface is dark only when the app around it is', () => {
    const root = () => {
      const names = new Set<string>(['dark']);
      return { names, classList: { toggle: (name: string, on: boolean) => (on ? names.add(name) : names.delete(name)) } };
    };
    const app = (dark: boolean) => ({ document: { documentElement: { classList: { contains: () => dark } } } });
    const saved = (globalThis as any).window;
    (globalThis as any).window = {};
    try {
      for (const [around, expected] of [[app(true), true], [app(false), false], [{ get document() { throw new Error('another site'); } }, false]] as const) {
        const page = root();
        followAppTheme(page, around);
        assert.equal(page.names.has('dark'), expected);
      }
    } finally {
      (globalThis as any).window = saved;
    }
  });

  it('the long name of the new scene is cut into two lines without losing a word', () => {
    const { title, titleLines } = sceneFor('?scene=aqsa');
    assert.equal(titleLines.join(' '), title);
  });

  it('only the new scene lights the strip that the empty phone shadow map leaves dark', () => {
    assert.equal(sceneFor('').litWithoutShadows, false);
    assert.equal(sceneFor('?scene=aqsa').litWithoutShadows, true);
  });

  it('the new scene has no people and no baked light, and downloads its files only when opened', () => {
    const aqsa = sceneFor('?scene=aqsa');
    assert.ok(!aqsa.halaqat && !aqsa.bakedLight);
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
});
