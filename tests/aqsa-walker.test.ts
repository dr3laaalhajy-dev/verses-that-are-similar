/** The man who feeds the pigeons of the Aqsa scene: his way, his walk, the birds around him, and his weight on a phone. */
import { before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadCityEngine } from './helpers/city-engine.ts';
// @ts-expect-error plain browser module, no types
import { BIRDS, FLOCKS, SCARE, SPOTS, TAME, flocks } from '../public/durub-al-fajr/js/scenes/aqsa/flock.js';
// @ts-expect-error plain browser module, no types
import { CYCLE, PACE, RELEASE, STOPS, STRIDE, THROW, WAYS, stroll } from '../public/durub-al-fajr/js/scenes/aqsa/stroll.js';
// @ts-expect-error plain browser module, no types
import { addWalker, loudness, modelFor } from '../public/durub-al-fajr/js/scenes/aqsa/walker.js';
// @ts-expect-error plain browser module, no types
import { buildAqsa } from '../public/durub-al-fajr/js/scenes/aqsa.js';
// @ts-expect-error plain browser module, no types
import { groundHeight, terrain } from '../public/durub-al-fajr/js/scenes/aqsa/plan.js';
// @ts-expect-error plain browser module, no types
import { surfaceAt } from '../public/durub-al-fajr/js/scenes/aqsa/surfaces.js';
// @ts-expect-error plain browser module, no types
import { WALK } from '../public/durub-al-fajr/js/scenes/pace.js';
// @ts-expect-error plain browser module, no types
import { AGAIN_AFTER, LINES, PART, WARN, carries, voice, voiceFile } from '../public/durub-al-fajr/js/scenes/aqsa/voice.js';
// @ts-expect-error plain browser module, no types
import { evaluateAnimationPose, instantiateGLB, parseGLBTemplate } from '../public/durub-al-fajr/js/gltf-loader.js';
// @ts-expect-error plain browser module, no types
import { Object3D, Vector3 } from '../public/durub-al-fajr/js/three.js';

const chance = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const NOBODY = { x: 0, y: 0, z: 250 };
const FRAME = 1 / 30;
const LAP = WAYS.reduce((sum: number, way: any) => sum + way.at(-1).far, 0) / PACE + STOPS.length * (4 * THROW + 9);

const file = (phone: boolean) => readFileSync(join(import.meta.dirname, '..', 'public', modelFor(phone)));
const template = (phone: boolean) => {
  const bytes = file(phone);
  return parseGLBTemplate(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
};

describe('his way', () => {
  let colliders: any[];
  before(async () => {
    const engine = await loadCityEngine('?scene=aqsa');
    colliders = buildAqsa({ Builder: engine.Builder, material: engine.material, tree: engine.tree, door: engine.door, kinds: { wall: 1, paving: 2, wood: 3, metal: 13, carpet: 11, glow: 14, leaf: 6 } }).colliders;
  });

  it('stays on level paving, clear of walls and trees', () => {
    for (const way of WAYS) {
      for (const { x, z } of way) {
        for (const [dx, dz] of [[0, 0], [0.5, 0], [-0.5, 0], [0, 0.5], [0, -0.5]]) assert.equal(surfaceAt(x + dx, z + dz), 'paving', `${x} ${-z}`);
        assert.ok(Math.abs(groundHeight(x, z) - terrain(x, z)) < 0.01);
        for (const c of colliders) assert.ok(Math.hypot(c.x - x, c.z - z) > 0.6 + (c.r ?? Math.min(c.hx, c.hz)), `${x} ${-z} ${JSON.stringify(c)}`);
        for (const c of colliders) {
          if (!c.hx || Math.hypot(c.x - x, c.z - z) > c.hx + c.hz + 1) continue;
          // How far from a box: in its own axes, whichever way it is turned.
          for (const s of [c.sin, -c.sin]) {
            const [a, b] = [(x - c.x) * c.cos + (z - c.z) * s, (z - c.z) * c.cos - (x - c.x) * s];
            assert.ok(Math.hypot(Math.max(0, Math.abs(a) - c.hx), Math.max(0, Math.abs(b) - c.hz)) > 0.45, `${x} ${-z}`);
          }
        }
      }
    }
  });

  it('goes round and round: he feeds at every stop and walks between them', () => {
    const { man, update } = stroll();
    const fed: number[] = [];
    let throws = 0;
    let [x, z, yaw] = [man.x, man.z, man.yaw];
    for (let t = 0; t < LAP * 1.3; t += FRAME) {
      if (update(FRAME)) throws++;
      if (man.doing === 'feed' && fed.at(-1) !== man.stop) fed.push(man.stop);
      assert.ok(Math.hypot(man.x - x, man.z - z) <= PACE * FRAME * 1.05, 'never jumps');
      const turned = Math.abs(Math.atan2(Math.sin(man.yaw - yaw), Math.cos(man.yaw - yaw)));
      assert.ok(turned < 2 * FRAME, `never spins: ${turned / FRAME}`);
      if (man.speed > 0.4) {
        const off = Math.atan2(man.x - x, man.z - z) - man.yaw;
        assert.ok(Math.cos(off) > 0.8, 'walks forwards');
      }
      [x, z, yaw] = [man.x, man.z, man.yaw];
    }
    assert.deepEqual(fed.slice(0, 6), [0, 1, 2, 3, 4, 0]);
    assert.ok(throws >= 20);
  });

  it('waits for a visitor who stands before him, and goes on afterwards', () => {
    const { man, update } = stroll();
    while (!(man.doing === 'walk' && man.speed > 0.85)) update(FRAME);
    const visitor = { x: man.x + Math.sin(man.yaw) * 1.3, y: man.y, z: man.z + Math.cos(man.yaw) * 1.3 };
    for (let i = 0; i < 90; i++) update(FRAME, visitor);
    assert.ok(man.speed === 0 && man.walk < 0.01 && Math.hypot(visitor.x - man.x, visitor.z - man.z) > 0.8);
    for (let i = 0; i < 90; i++) update(FRAME, NOBODY);
    assert.ok(man.speed > 0.8);
  });

  it('a foot comes down twice in every cycle, and none while he feeds', () => {
    const { man, update } = stroll();
    let [steps, metres] = [0, 0];
    for (let t = 0; t < 60; t += FRAME) {
      update(FRAME);
      if (man.doing === 'feed') assert.equal(man.footfall, 0);
      if (man.doing === 'walk') [steps, metres] = [steps + (man.footfall ? 1 : 0), metres + man.speed * FRAME];
    }
    assert.ok(steps > 40 && Math.abs(steps - metres / (STRIDE / 2)) < 4, `${steps} ${metres}`);
    assert.ok(loudness(0) < 0.74 && loudness(3) > loudness(8) && loudness(40) === 0);
  });
});

describe('the pigeons around him', () => {
  it('come to his seeds, bear the visitor nearer, and are never under his feet', () => {
    const flock = flocks(chance(4));
    const life = stroll();
    const { man } = life;
    const crowd: number[] = [];
    const busy = new Set<number>();
    let under = 0;
    for (let t = 0; t < LAP; t += FRAME) {
      life.update(FRAME);
      flock.attend(man, life.feeding());
      const awaited = life.awaited();
      if (awaited !== null) flock.call(awaited, NOBODY);
      flock.update(FRAME, NOBODY);
      const food = life.feeding();
      if (food && man.time > 10) {
        busy.add(man.stop);
        crowd.push(flock.birds.filter((b: any) => b.state !== 'fly' && Math.hypot(b.x - food.x, b.z - food.z) < 1.9).length);
      }
      under += flock.birds.filter((b: any) => b.state !== 'fly' && Math.hypot(b.x - man.x, b.z - man.z) < 0.3).length;
    }
    assert.equal(busy.size, STOPS.length);
    const mean = crowd.reduce((a, b) => a + b, 0) / crowd.length;
    assert.ok(mean > 6, `${mean} birds at the seeds`);
    assert.ok(Math.min(...crowd) >= 3, `${Math.min(...crowd)}`);
    assert.ok(under < 30, `${under}`);
    assert.equal(new Set(flock.birds.map((b: any) => b.flock.spot)).size, FLOCKS, 'no two flocks in one place');

    const near = flocks(chance(6));
    const [east, north] = SPOTS[0];
    near.attend({ x: 7.6, z: 80.5 }, { spot: 0, x: 7.4, z: 82.4 });
    const visitor = { x: east, y: groundHeight(east, -north), z: -north + (TAME + SCARE) / 2 + 2 };
    for (let i = 0; i < 200; i++) near.update(FRAME, visitor);
    assert.ok(near.birds.slice(0, BIRDS).filter((b: any) => b.state !== 'fly').length > 5);
  });
});

for (const phone of [false, true]) {
  describe(phone ? 'the model for phones' : 'the model for computers', () => {
    const model = template(phone);
    const man = instantiateGLB(model, {});
    const { bonesByName: bones, root } = man;
    const at = (name: string) => bones[name].getWorldPosition(new Vector3());

    it('is light', () => {
      const [part] = model.meshes[0].primitives;
      assert.equal(model.meshes.length, 1);
      assert.ok(file(phone).length < (phone ? 210 : 460) * 1024);
      assert.ok(part.indices.length / 3 < (phone ? 5000 : 13000));
      assert.ok(part.pos.every(Number.isFinite) && part.uv.every((v: number) => v >= 0 && v <= 1));
      let [low, high] = [9, -9];
      for (let i = 1; i < part.pos.length; i += 3) [low, high] = [Math.min(low, part.pos[i]), Math.max(high, part.pos[i])];
      assert.ok(Math.abs(low) < 0.01 && high > 1.7 && high < 1.85, `${low} ${high}`);
    });

    it('walks without sliding: a foot on the ground goes back as fast as he goes on', () => {
      assert.ok(Math.abs(model.animations.Walk.duration - CYCLE) < 1e-6);
      for (const [side, shift] of [['L', 0], ['R', 0.5]] as const) {
        const seen = [];
        for (let q = 0.14; q < 0.4; q += 0.02) {
          evaluateAnimationPose(man, 'Walk', (q + shift) * CYCLE);
          root.updateMatrixWorld(true);
          seen.push(at(`Toe.${side}`));
        }
        for (let i = 1; i < seen.length; i++) {
          const back = (seen[i - 1].z - seen[i].z) / (0.02 * STRIDE);
          assert.ok(back > 0.85 && back < 1.15, `${side} ${i} ${back}`);
          assert.ok(Math.abs(seen[i].y - seen[0].y) < 0.012);
        }
      }
    });

    it('holds his head up, and only nods to the birds when he feeds them', () => {
      for (const [clip, most] of [['Walk', 4], ['Idle', 6], ['Feed', 13]] as const) {
        for (let t = 0; t < model.animations[clip].duration; t += 0.1) {
          evaluateAnimationPose(man, clip, t);
          root.updateMatrixWorld(true);
          const face = new Vector3(0, 0, 1).transformDirection(bones.Head.matrixWorld);
          assert.ok(Math.abs(Math.asin(face.y)) * 57.3 < most, `${clip} ${t} ${Math.asin(face.y) * 57.3}`);
        }
      }
    });

    it('the face keeps its shape: all of it hangs on one bone', () => {
      const [part] = model.meshes[0].primitives;
      const head = model.skins[0].joints.findIndex((j: number) => model.nodes[j].name === 'Head');
      let points = 0;
      for (let i = 0; i < part.vCount; i++) {
        const [x, y, z] = part.pos.slice(i * 3, i * 3 + 3);
        if (y < 1.47 || z < 0.16 || Math.abs(x) > 0.1) continue; // the neck begins behind the chin
        points++;
        const share = [0, 1, 2, 3].reduce((s, k) => s + (part.joints[i * 4 + k] === head ? part.weights[i * 4 + k] : 0), 0);
        assert.ok(share > 0.97, `${x} ${y} ${z} ${share}`);
      }
      assert.ok(points > 80, `${points}`);
    });

    it('holds the cup upright, and reaches into it before every throw', () => {
      const up = () => new Vector3(0, 1, 0).transformDirection(bones.Bag.matrixWorld).y;
      for (const clip of ['Walk', 'Idle', 'Feed']) {
        for (let t = 0; t < model.animations[clip].duration; t += 0.1) {
          evaluateAnimationPose(man, clip, t);
          root.updateMatrixWorld(true);
          assert.ok(up() > 0.99, `${clip} ${t}`);
        }
      }
      evaluateAnimationPose(man, 'Feed', 0.9);
      root.updateMatrixWorld(true);
      // The fingertips, in the cup's own axes: its rim is 0.067 above its middle.
      const tips = bones.Bag.worldToLocal(new Vector3(0.047, -0.158, -0.018).applyMatrix4(bones['Hand.R'].matrixWorld));
      assert.ok(tips.y < 0.035 && Math.hypot(tips.x, tips.z) < 0.05, JSON.stringify(tips));
    });

    it('throws before him, at about the height of his waist', () => {
      evaluateAnimationPose(man, 'Feed', RELEASE);
      root.updateMatrixWorld(true);
      const hand = at('Hand.R');
      assert.ok(hand.z > 0.25 && hand.y > 0.7 && hand.y < 1.3, JSON.stringify(hand));
    });
  });
}

describe('when the visitor drives the birds away', () => {
  it('he stops feeding, lets his hand down and walks on to feed at the next stop', async () => {
    const view: any = { scene: { add() {} }, camera: new Object3D(), uniforms: {}, standard: {}, createTexturedAvatarMat: () => ({}) };
    view.camera.position.set(7, 1.65, 94);
    const flock = flocks(chance(12));
    const walker = addWalker(flock, { phone: true, loader: { loadTemplate: async () => template(true) } });
    const { man } = walker.life;
    const run = (seconds: number, visitor: any, each = () => {}) => {
      for (let t = 0; t < seconds; t += FRAME) {
        walker.update(FRAME, visitor, view);
        flock.update(FRAME, visitor);
        each();
      }
    };
    walker.update(FRAME, NOBODY, view);
    await new Promise((done) => setTimeout(done, 20));
    // While he throws the birds eat the seeds that lie there.
    let lying = 0;
    let eating = 0;
    run(9, NOBODY, () => {
      lying = Math.max(lying, walker.seeds.all.filter((s: any) => s.lies).length);
      eating = Math.max(eating, flock.birds.filter((b: any) => b.state === 'peck' && b.seed && Math.hypot(b.seed.x - b.x, b.seed.z - b.z) < 0.4).length);
    });
    assert.ok(lying > 8 && eating >= 4, `${lying} ${eating}`);
    assert.ok(walker.seeds.all.filter((s: any) => s.age < Infinity).length < 40, 'some are eaten');
    assert.equal(man.doing, 'feed');
    const visitor = { x: SPOTS[0][0], y: 0, z: -SPOTS[0][1] + 1.4 };
    run(0.5, visitor);
    assert.equal(man.doing, 'leave', 'at once');
    assert.equal(man.stop, 1);
    run(3, NOBODY);
    assert.ok(man.doing === 'walk' && man.feed === 0);
    let fed = false;
    run(80, NOBODY, () => { fed ||= man.doing === 'feed' && man.stop === 1 && man.time > 8; });
    assert.ok(fed, 'feeds at the next stop');
  });
});

describe('what he says', () => {
  /** Someone at so many metres from him. steps: [seconds, metres, what happens at the start]. */
  async function talk(steps: [number, number, string?][], { missing = [] as string[], doing = 'feed' } = {}) {
    const heard: { line: string; at: number; gain: any }[] = [];
    let clock = 0;
    const audio: any = {
      paused: false,
      effects: {},
      panTo: () => 0.25,
      ctx: {
        decodeAudioData: async (line: string) => ({ line, duration: 3 }),
        createGain: () => ({ gain: {}, connect() {} }),
        createStereoPanner: () => ({ pan: {}, connect() {} }),
        createBufferSource: () => ({ gain: null as any, buffer: null as any, connect(to: any) { this.gain = to; }, start() { heard.push({ line: this.buffer.line, at: clock, gain: this.gain }); } }),
      },
    };
    const speech = voice({ read: async (line: string) => { if (missing.includes(line)) throw new Error('gone'); return line; } });
    const man = { x: 0, y: 0, z: 0, doing };
    speech.update(FRAME, man, null, { x: 30, y: 0, z: 0 }, audio);
    await new Promise((done) => setTimeout(done, 5));
    for (const [seconds, metres, event] of steps) {
      if (event === 'fled') speech.birdsFled();
      audio.paused = event === 'paused';
      for (let t = 0; t < seconds; t += FRAME) {
        const visitor = { x: metres, y: 0, z: 0 };
        speech.update(FRAME, man, event === 'flying' ? null : visitor, visitor, audio);
        clock += FRAME;
      }
    }
    heard.forEach(({ at }, i) => assert.ok(!i || at - heard[i - 1].at > 3, 'one sentence at a time'));
    return heard;
  }
  const lines = async (...args: Parameters<typeof talk>) => (await talk(...args)).map(({ line }) => line);

  it('every sentence has its recording', () => {
    for (const line of LINES) {
      const bytes = readFileSync(join(import.meta.dirname, '..', 'public', voiceFile(line)));
      assert.ok(bytes.length > 10_000 && bytes.length < 100_000, line);
    }
  });

  it('calls for quiet steps from afar, then greets, welcomes, and says farewell', async () => {
    assert.deepEqual(await lines([[1, 20], [5, WARN - 1], [8, 5], [9, PART + 1]]), ['feed-2', 'salam-1', 'salam-2', 'bye-1']);
    assert.deepEqual(await lines([[1, 20], [5, WARN - 1], [8, 5]], { doing: 'walk' }), ['salam-1', 'salam-2'], 'no birds to spare on the way');
    assert.deepEqual(await lines([[0.1, 9, 'flying'], [1, 9], [5, 12]]), [], 'not to someone who goes away');
  });

  it('does not start again with someone who walks to and fro, only after a while', async () => {
    const visit: [number, number][] = [[8, 5], [8, PART + 1]];
    assert.deepEqual(await lines([...visit, ...visit, ...visit], { doing: 'walk' }), ['salam-1', 'salam-2', 'bye-1']);
    assert.deepEqual(await lines([...visit, [AGAIN_AFTER, 30], [2, 5]], { doing: 'walk' }), ['salam-1', 'salam-2', 'bye-1', 'salam-1']);
  });

  it('speaks of the birds that fled, after the sentence he is at, or not at all', async () => {
    assert.deepEqual(await lines([[1, 5], [12, 2, 'fled']]), ['salam-1', 'fly-1']);
    assert.deepEqual(await lines([[8, 30, 'fled']]), []);
  });

  it('is silent for a pigeon and while the walk is paused, and passes over what is missing', async () => {
    assert.deepEqual(await lines([[9, 3, 'flying']]), []);
    assert.deepEqual(await lines([[9, 3, 'paused']]), []);
    assert.deepEqual(await lines([[8, 5], [9, PART + 1]], { missing: ['salam-2'] }), ['salam-1', 'bye-1']);
  });

  it('is heard from where he is, softer from further away', async () => {
    const [{ gain }] = await talk([[0.5, 5], [0.5, 12]]);
    assert.equal(gain.gain.value, carries(12));
    assert.ok(carries(2) > 0.85 && carries(12) < 0.5 && carries(31) === 0);
  });
});

describe('someone walks up to his birds', () => {
  it('hears the call for quiet steps to its end before they fly, and only then that they flew', async () => {
    // From the entrance, from the other side of the birds, and from the side.
    for (const from of [[7, 94], [SPOTS[0][0], -SPOTS[0][1] + 16], [SPOTS[0][0] - 16, -SPOTS[0][1]], [SPOTS[0][0] + 16, -SPOTS[0][1]]]) {
      let clock = 0;
      const heard: [string, number][] = [];
      const node = () => ({ gain: {}, pan: {}, playbackRate: {}, buffer: null as any, connect() {}, start() { if (this.buffer.line) heard.push([this.buffer.line, clock]); } });
      const audio: any = { samples: {}, effects: {}, paused: false, panTo: () => 0, ctx: { currentTime: 0, decodeAudioData: async (line: string) => ({ line, duration: 3.2 }), createBufferSource: node, createGain: node, createStereoPanner: node } };
      const view: any = { scene: { add() {} }, camera: new Object3D(), uniforms: {}, standard: {}, createTexturedAvatarMat: () => ({}) };
      const flock = flocks(chance(12));
      const walker = addWalker(flock, { phone: true, loader: { loadTemplate: async () => template(true) }, speech: voice({ read: async (line: string) => line }) });
      const visitor = { x: from[0], y: 0, z: from[1] };
      walker.update(FRAME, visitor, view, false, audio);
      await new Promise((done) => setTimeout(done, 10));
      walker.update(FRAME, visitor, view, false, audio);
      await new Promise((done) => setTimeout(done, 5));
      const goal = { x: SPOTS[0][0], z: -SPOTS[0][1] };
      let fled = Infinity;
      for (; clock < 16; clock += FRAME) {
        const [dx, dz] = [goal.x - visitor.x, goal.z - visitor.z];
        const far = Math.hypot(dx, dz);
        if (clock > 2 && far > 0.3) {
          visitor.x += (dx / far) * WALK * FRAME;
          visitor.z += (dz / far) * WALK * FRAME;
        }
        walker.update(FRAME, visitor, view, false, audio);
        flock.update(FRAME, visitor);
        if (flock.fled()) fled = Math.min(fled, clock);
      }
      const at = Object.fromEntries(heard);
      assert.equal(heard[0]?.[0], 'feed-2', `${from} ${JSON.stringify(heard)} ${fled}`);
      assert.ok(at['feed-2'] + 3 < fled, `${from} ${JSON.stringify(heard)} ${fled}`);
      assert.ok(at['fly-1'] >= fled, `${from} ${JSON.stringify(heard)} ${fled}`);
    }
  });
});

describe('in the scene', () => {
  it('is loaded once, in the light model on a phone, and throws, steps and hides from afar', async () => {
    const asked: string[] = [];
    const loader = { async loadTemplate(url: string) { asked.push(url); return template(true); } };
    const added: any[] = [];
    const view: any = { scene: { add: (...o: any[]) => added.push(...o) }, camera: new Object3D(), uniforms: { uQuality: { value: 0 } }, standard: {}, createTexturedAvatarMat: () => ({}) };
    view.camera.position.set(7, 1.65, 94);
    const steps: number[] = [];
    const node = () => ({ gain: {}, pan: {}, playbackRate: {}, connect() {}, start(at: number) { steps.push(at); } });
    const audio = { samples: { stone_steps: {} }, effects: {}, paused: false, panTo: () => 0, ctx: { currentTime: 0, createBufferSource: node, createGain: node, createStereoPanner: node } };
    const flock = flocks(chance(8));
    const walker = addWalker(flock, { phone: true, loader });
    const visitor = { x: 7, y: 0, z: 94 };
    walker.update(FRAME, visitor, view, false, audio);
    await new Promise((done) => setTimeout(done, 20));
    assert.deepEqual(asked, [modelFor(true)]);
    assert.equal(added.length, 3);
    let seeds = 0;
    for (let t = 0; t < 40; t += FRAME) {
      walker.update(FRAME, visitor, view, false, audio);
      flock.update(FRAME, visitor);
      seeds = Math.max(seeds, walker.seeds.all.filter((s: any) => s.age < Infinity).length);
      if (t < 18) assert.equal(steps.length, 0, 'silent while he feeds');
    }
    assert.ok(seeds > 14 && steps.length > 15, `${seeds} ${steps.length}`);
    assert.ok(walker.seeds.mesh.geometry.attributes.position.array.every(Number.isFinite));
    assert.ok(added[0].visible && added[2].visible);
    assert.equal(asked.length, 1);
    const { man } = walker.life;
    const inside = { x: man.x + 0.1, y: man.y, z: man.z };
    walker.update(FRAME, inside, view);
    assert.ok(Math.hypot(inside.x - man.x, inside.z - man.z) > 0.5, 'nobody walks through him');
    view.camera.position.set(0, 1.65, -120);
    walker.update(FRAME, visitor, view);
    assert.ok(!added[0].visible && !added[2].visible);
  });

  it('a missing file leaves the scene as it was', async () => {
    const { error } = console;
    console.error = () => {};
    const walker = addWalker(flocks(), { loader: { loadTemplate: async () => { throw new Error('gone'); } } });
    walker.update(FRAME, NOBODY, {} as any);
    await new Promise((done) => setTimeout(done, 5));
    walker.update(FRAME, NOBODY, {} as any);
    console.error = error;
    assert.equal(walker.body, null);
  });
});
