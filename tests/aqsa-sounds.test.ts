/** Footsteps by what is underfoot, doors, and one soft breeze. */
import { before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadCityEngine } from './helpers/city-engine.ts';
// @ts-expect-error plain browser module, no types
import { sceneSounds, surfaceAt } from '../public/durub-al-fajr/js/scenes/aqsa.js';
// @ts-expect-error plain browser module, no types
import { besideTrees, gust, headwind } from '../public/durub-al-fajr/js/scenes/aqsa/sounds.js';
// @ts-expect-error plain browser module, no types
import { SECONDS } from '../public/durub-al-fajr/js/scenes/stone.js';
// @ts-expect-error plain browser module, no types
import { EARTH, stepWave } from '../public/durub-al-fajr/js/scenes/aqsa/steps.js';
// @ts-expect-error plain browser module, no types
import { STEP_SOUNDS, stepSound } from '../public/durub-al-fajr/js/scenes/aqsa/surfaces.js';
// @ts-expect-error plain browser module, no types
import { CAVE, STAIR_FOOT, STAIR_HEAD, fromCave } from '../public/durub-al-fajr/js/scenes/aqsa/cave.js';
// @ts-expect-error plain browser module, no types
import { STAIRS } from '../public/durub-al-fajr/js/scenes/aqsa/plan.js';
// @ts-expect-error plain browser module, no types
import { TREES } from '../public/durub-al-fajr/js/scenes/aqsa/trees.js';
// @ts-expect-error plain browser module, no types
import { QIBLI, ROCK, sceneFor } from '../public/durub-al-fajr/js/scenes/settings.js';

const RAD = Math.PI / 180;
const AUDIO = join(import.meta.dirname, '../public/durub-al-fajr/assets/audio');
const inQibli = (depth: number, across = 0) => {
  const a = QIBLI.bearing * RAD;
  return surfaceAt(QIBLI.east + Math.sin(a) * depth - Math.cos(a) * across, -(QIBLI.north + Math.cos(a) * depth + Math.sin(a) * across));
};

describe('what is underfoot', () => {
  it('stone in the courtyard and on the platform', () => {
    assert.equal(surfaceAt(7, 94), 'paving');
    assert.equal(surfaceAt(25, 40), 'paving');
  });

  it('carpet in the Qibli mosque, marble in its doorways, paving in its porch', () => {
    assert.deepEqual([inQibli(3), inQibli(6.7), inQibli(8), inQibli(74), inQibli(40, 24), inQibli(-3)], ['paving', 'marble', 'carpet', 'carpet', 'carpet', 'paving']);
    assert.equal(inQibli(30, 26.8), 'marble');
  });

  it('carpet in the Dome of the Rock, marble in its doorways', () => {
    const at = (turn: number, far: number) => surfaceAt(ROCK.east + Math.sin((ROCK.bearing + turn) * RAD) * far, -(ROCK.north + Math.cos((ROCK.bearing + turn) * RAD) * far));
    for (const turn of [0, 90, 180, 270]) assert.deepEqual([at(turn, 14), at(turn, 22), at(turn, ROCK.apothem - 0.6), at(turn, ROCK.apothem + 4)], ['carpet', 'carpet', 'marble', 'paving']);
  });

  it('the stairs down to the cave and its floor', () => {
    assert.equal(surfaceAt(...(fromCave((STAIR_FOOT + STAIR_HEAD) / 2, 0) as [number, number])), 'stairs');
    assert.equal(surfaceAt(...(fromCave(CAVE.middle, 0) as [number, number])), 'cave');
  });

  it('all eight staircases', () => {
    for (const { at, out, head, foot, id } of STAIRS) {
      const u = (head + foot) / 2;
      assert.equal(surfaceAt(at[0] + Math.sin(out * RAD) * u, -(at[1] + Math.cos(out * RAD) * u)), 'stairs', id);
    }
  });

  it('earth under the trees of the groves', () => {
    const planted = TREES.filter((t: any) => !t.mapped);
    assert.ok(planted.length > 100);
    for (const { east, north } of planted) assert.equal(surfaceAt(east, -north), 'earth');
  });
});

describe('the sound of each surface', () => {
  it('every surface has a footstep that the city knows', () => {
    assert.deepEqual(STEP_SOUNDS, { paving: 'stone', marble: 'stone', stairs: 'stone', carpet: 'carpet', cave: 'carpet', wood: 'wood', earth: 'earth' });
    for (let x = -150; x <= 200; x += 3) for (let z = -250; z <= 250; z += 3) assert.ok(surfaceAt(x, z) in STEP_SOUNDS);
  });

  it('an unknown surface sounds like stone', () => {
    for (const surface of ['glass', '', undefined, 'toString']) assert.equal(stepSound(surface), 'stone');
  });

  it('only sounds that already ship with the city are asked for, and none of its water', () => {
    const { isHeard } = sceneFor('?scene=aqsa');
    const files = readdirSync(AUDIO).map((f) => f.replace(/\.(ogg|wav)$/, ''));
    assert.equal(files.length, 8, 'no sound file was added');
    const heard = files.filter(isHeard);
    assert.equal(heard.length, 6);
    assert.ok(heard.every((f) => /^(footstep_wood_0[1-4]|door_0[34])$/.test(f)));
    assert.ok(files.every(sceneFor('').isHeard));
  });
});

describe('the city\'s sound system in the scene', () => {
  let engine: any;
  let flying = 0; // how fast the visitor flies
  before(async () => { engine = await loadCityEngine('?scene=aqsa'); });

  /** The engine's own class, with its small parts written down instead of played. */
  function listen() {
    const audio = new engine.Audio({ amb: 73 });
    const played: string[] = [];
    const part = () => ({ gain: { setTargetAtTime() {} } });
    Object.assign(audio, {
      ctx: { currentTime: 0, createOscillator: () => ({ frequency: {}, connect() {}, start() {}, stop() {} }), createGain: () => ({ gain: {}, connect() {} }) },
      paused: false, hallVerb: part(), roomVerb: part(),
      sound: (file: string) => { played.push(file); return null; },
      transient: () => played.push('soft'),
      tone: () => ({ frequency: {} }),
    });
    sceneSounds(audio, () => flying);
    return { audio, played };
  }

  it('carpet is soft and plays no recording; wood plays the city\'s', () => {
    const { audio, played } = listen();
    const files = (surface: string) => { played.length = 0; audio.foot(surface, 1); return played.filter((p) => p !== 'soft'); };
    for (const surface of ['carpet', 'cave']) assert.deepEqual(files(surface), [], surface);
    assert.match(files('wood').join(), /^footstep_wood_0[1-4]$/);
  });

  it('stone, marble and stairs play one whole real step out of the file, never the same twice in a row', () => {
    const { audio, played } = listen();
    const starts: any[] = [];
    const node = (more = {}) => ({ connect() {}, ...more });
    audio.samples = { stone_steps: {} };
    Object.assign(audio.ctx, {
      createBufferSource: () => node({ playbackRate: {}, start: (...when: number[]) => starts.push(when) }),
      createStereoPanner: () => node({ pan: {} }),
    });
    for (let i = 0; i < 90; i++) audio.foot(['paving', 'marble', 'stairs', 'anything'][i % 4], 0.74);
    assert.equal(starts.length, 90);
    const steps = starts.map(([, from, length]) => { assert.equal(length, SECONDS); return Math.round(from / SECONDS); });
    assert.deepEqual([...new Set(steps)].sort(), [0, 1, 2, 3, 4, 5, 6, 7]);
    assert.ok(steps.every((n, i) => n !== steps[i - 1]));
    assert.deepEqual(played, [], 'and nothing on top of it');
    audio.samples = {};
    audio.foot('paving', 1); // not downloaded yet: silent
    assert.equal(starts.length, 90);
  });

  it('earth has a step of its own: left and right in turn, quiet, without a blow, never twice the same', () => {
    const { audio, played } = listen();
    const [sides, starts]: any[][] = [[], []];
    const node = (more = {}) => ({ connect() {}, ...more });
    Object.assign(audio.ctx, {
      sampleRate: 8000,
      createBuffer: (_: number, length: number) => { const data = new Float32Array(length); return { getChannelData: () => data }; },
      createBufferSource: () => node({ playbackRate: {}, start() { starts.push(this); } }),
      createStereoPanner: () => node({ pan: { set value(v: number) { sides.push(Math.sign(v)); } } }),
    });
    for (let i = 0; i < 4; i++) audio.foot('earth', 0.74);
    assert.equal(starts.length, 4);
    assert.deepEqual(sides.map((s) => s * sides[0]), [1, -1, 1, -1]);
    assert.deepEqual(played, []);
    audio.paused = true;
    audio.foot('earth', 0.74);
    assert.equal(starts.length, 4, 'silent while paused');
    const wave: Float32Array = stepWave(44100, EARTH);
    const most = (from: number, to: number) => wave.slice(from * 44100, to * 44100).reduce((m, v) => Math.max(m, Math.abs(v)), 0);
    assert.ok(most(0, 0.5) < 0.12 && most(0, 0.004) < most(0, 0.5) / 5, 'it begins softly');
    assert.notDeepEqual(stepWave(44100, EARTH), wave);
  });

  it('no water, birds or music while the visitor stands still', () => {
    const { audio, played } = listen();
    audio._startWaterLoops();
    for (let i = 0; i < 600; i++) audio.update(1, { x: 0, y: 4, z: 40, yaw: 0 }, null, { id: 'street', shade: 0 });
    assert.deepEqual(played, []);
  });

  it('one soft breeze: a trace of it indoors, a little fuller beside a tree, and no hiss', () => {
    const { audio } = listen();
    const param = () => ({ value: 0, setTargetAtTime(v: number) { this.value = v; } });
    const [gains, filters]: any[][] = [[], []];
    const node = (more = {}) => ({ connect() {}, start() {}, ...more });
    const kept = (list: any[], made: any) => { list.push(made); return made; };
    audio.ctx = {
      currentTime: 0,
      sampleRate: 1000,
      createBuffer: (_: number, length: number) => { const data = new Float32Array(length); return { getChannelData: () => data }; },
      createBufferSource: () => node(),
      createGain: () => kept(gains, node({ gain: param() })),
      createBiquadFilter: () => kept(filters, node({ frequency: param(), Q: param() })),
    };
    audio.noiseSource = () => node();
    audio.ambience();
    assert.deepEqual(filters.map((f) => f.type), ['lowpass', 'lowpass', 'lowpass', 'lowpass', 'bandpass']);
    const loudest = (x: number, z: number) => {
      let most = 0;
      for (let i = 0; i < 1200; i++) {
        audio.ctx.currentTime += 0.21;
        audio.update(0.1, { x, y: 1.6, z, yaw: 0 }, null, { id: 'street', shade: 0 });
        most = Math.max(most, gains[0].gain.value);
        assert.ok(filters.every((f) => f.frequency.value <= 520));
        assert.equal(gains[1].gain.value + gains[2].gain.value, 0, 'no rush of air for one who walks');
      }
      return most;
    };
    const tree = TREES.find((t: any) => t.mapped);
    const [open, inside, beside] = [loudest(25, 40), loudest(ROCK.east, -ROCK.north), loudest(tree.east + 3, -tree.north)];
    assert.ok(open > 0.05 && open < 0.1 && inside < 0.01 && beside > open * 1.2 && beside < open * 1.6);
    assert.equal(gains.length, 3, 'nothing else is heard');

    // A pigeon meets the air: louder with speed, silent again when it stops.
    const at = (speed: number) => {
      flying = speed;
      audio.ctx.currentTime += 0.016;
      audio.update(0.016, { x: 25, y: 30, z: 40, yaw: 0 }, null, { id: 'street', shade: 0 });
      return [gains[1].gain.value, gains[2].gain.value];
    };
    const [slow, fast, stopped] = [at(0.4), at(1), at(0)];
    assert.ok(slow[0] > 0.03 && fast[0] > slow[0] * 2 && fast[0] < 0.4, `${slow} ${fast}`);
    assert.deepEqual(stopped, [0, 0]);
    assert.ok(slow[1] < slow[0] / 2 && fast[1] > slow[1] * 5, 'the whistle comes in late');
    assert.ok(headwind(1, 0).pitch > headwind(0.3, 0).pitch, 'and climbs with the speed');
  });

  it('the breeze rises and dies down slowly and never stops at once', () => {
    for (let t = 0; t < 600; t += 0.1) {
      assert.ok(gust(t) >= 0.2 - 1e-9 && gust(t) <= 1 + 1e-9);
      assert.ok(Math.abs(gust(t + 0.1) - gust(t)) < 0.013);
    }
    assert.equal(besideTrees(0, 1000), 0);
  });

  it('the same volume setting and the same default as in the city, and mute stays the city\'s', () => {
    const code = readFileSync(join(import.meta.dirname, '../public/durub-al-fajr/js/game.js'), 'utf8');
    assert.match(code, /I0=new Ss\(L0\)/);
    const { audio } = listen();
    for (const kept of ['levels', 'pause', 'start', 'door']) assert.ok(!Object.hasOwn(audio, kept), kept);
  });
});
