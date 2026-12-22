/** The stick: from its push to a speed, the footsteps that go with it, and no running in the mosques. */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { loadCityEngine } from './helpers/city-engine.ts';
// @ts-expect-error plain browser module, no types
import { DEAD, HALF, REACH, RUN, WALK, footsteps, pace, stickSpeed } from '../public/durub-al-fajr/js/scenes/pace.js';
// @ts-expect-error plain browser module, no types
import { indoorsAt } from '../public/durub-al-fajr/js/scenes/aqsa.js';
// @ts-expect-error plain browser module, no types
import { CAVE, STAIR_FOOT, STAIR_HEAD, fromCave } from '../public/durub-al-fajr/js/scenes/aqsa/cave.js';
// @ts-expect-error plain browser module, no types
import { QIBLI, ROCK, sceneFor } from '../public/durub-al-fajr/js/scenes/settings.js';

const RAD = Math.PI / 180;
const near = (a: number, b: number, by = 1e-9) => assert.ok(Math.abs(a - b) <= by, `${a} is not ${b}`);
const pushes = Array.from({ length: 3001 }, (_, i) => i / 1000);

describe('from the push of the stick to a speed', () => {
  it('nothing inside the dead zone', () => {
    for (const push of [0, 0.05, DEAD, NaN]) assert.equal(stickSpeed(push), 0);
    near(DEAD, 0.1);
  });

  it('a slow walk for a light push, the ordinary walk from half way to the rim', () => {
    assert.ok(stickSpeed(0.3) > 0.5 && stickSpeed(0.3) < WALK * 0.7);
    for (const push of [HALF, 0.75, 1]) near(stickSpeed(push), WALK);
  });

  it('beyond the rim, faster with every bit of the pull, up to the speed of the button', () => {
    const speeds = [1, 1.3, 1.6, 1.9, 2.2, REACH].map(stickSpeed);
    for (let i = 1; i < speeds.length; i++) near(speeds[i] - speeds[i - 1], (RUN - WALK) / 5);
    near(stickSpeed(REACH), RUN);
    near(stickSpeed(3), RUN);
  });

  it('is one unbroken curve that never falls', () => {
    for (let i = 1; i < pushes.length; i++) {
      const rise = stickSpeed(pushes[i]) - stickSpeed(pushes[i - 1]);
      assert.ok(rise >= 0 && rise < 0.01, `at ${pushes[i]}: ${rise}`);
    }
  });
});

describe('the footsteps', () => {
  it('are the engine\'s own at its walk and its run, and none are hurried by stopping', () => {
    near(footsteps(WALK).stride, 0.887); near(footsteps(WALK).volume, 0.74);
    near(footsteps(RUN).stride, 1.55); near(footsteps(RUN).volume, 1.04);
    assert.deepEqual(footsteps(0), footsteps(WALK));
  });

  it('come faster and louder with the speed', () => {
    const speeds = [0.4, 0.8, 1.4, WALK, 3.5, 5, RUN];
    for (let i = 1; i < speeds.length; i++) {
      const [slow, fast] = [speeds[i - 1], speeds[i]];
      assert.ok(fast / footsteps(fast).stride > slow / footsteps(slow).stride);
      assert.ok(footsteps(fast).volume > footsteps(slow).volume);
    }
  });
});

describe('no running in the mosques', () => {
  const at = ({ east, north, bearing }: any, turn: number, far: number): [number, number] => [
    east + Math.sin((bearing + turn) * RAD) * far, -(north + Math.cos((bearing + turn) * RAD) * far),
  ];

  it('the Qibli mosque, the Dome of the Rock and its cave are indoors; their porches and the courts are not', () => {
    for (const depth of [7, 20, 45, 75]) assert.ok(indoorsAt(...at(QIBLI, 0, depth)), `Qibli ${depth}`);
    for (const turn of [0, 45, 100, 200, 300]) for (const far of [0, 12, 22]) assert.ok(indoorsAt(...at(ROCK, turn, far)), `Rock ${turn} ${far}`);
    for (const along of [CAVE.middle, STAIR_FOOT, STAIR_HEAD - 0.1]) assert.ok(indoorsAt(...(fromCave(along, 0) as [number, number])), `cave ${along}`);
    for (const [x, z] of [at(QIBLI, 0, 3), at(QIBLI, 0, -5), at(QIBLI, 90, 40), at(ROCK, 0, 28), at(ROCK, 45, 28), [31.85, -8.8], [7, 94], [25, 40]] as [number, number][]) assert.ok(!indoorsAt(x, z), `${x} ${z}`);
  });

  it('indoors the stick and the Shift key stop at the ordinary walk; slower is still slower', () => {
    for (const push of pushes) near(pace(push, true, false, true).speed, Math.min(stickSpeed(push), WALK));
    assert.equal(pace(1, false, true, true).speed, WALK);
    assert.equal(pace(REACH, true, false, true).running, 0);
    assert.deepEqual(footsteps(WALK).stride, pace(REACH, true, false, true).stride);
  });

  it('outdoors the pull beyond the rim says how much of a run it is, and the keyboard is as it was', () => {
    assert.deepEqual([0.5, 1, 1.75, REACH, 3].map((push) => pace(push, true, false, false).running), [0, 0, 0.5, 1, 1]);
    assert.equal(pace(1, false, true, false).speed, RUN);
    assert.equal(pace(1, false, false, false).speed, WALK);
    assert.equal(pace(1, false, true, false).running, 0);
  });
});

describe('in the engine', () => {
  /** Metres a second in open ground after the first second. */
  function speed(engine: any, set: (player: any) => void) {
    const steps: number[] = [];
    const flat = { floors: [], doors: [], zones: [], colliders: [], boxes: [] };
    const player = new engine.Player(flat, { foot: (_type: string, volume: number) => steps.push(volume) });
    Object.assign(player, { floorAt: () => ({ y: 0, type: 'stone' }), nearby: () => [] });
    player.setPose({ x: 0, z: 0, y: 0 });
    set(player);
    for (let i = 0; i < 115; i++) player.step(1 / 115);
    const [x, z] = [player.x, player.z];
    for (let i = 0; i < 230; i++) player.step(1 / 115);
    return { speed: Math.hypot(player.x - x, player.z - z) / 2, steps: steps.length, running: player.running };
  }
  const push = (x: number, y: number) => (p: any) => Object.assign(p, { joyX: x, joyY: y });
  const keys = (...names: string[]) => (p: any) => names.forEach((k) => p.held.add(k));

  it('in the scene of al-Aqsa the stick sets the speed in every direction', async () => {
    const engine = await loadCityEngine('?scene=aqsa');
    assert.equal(speed(engine, push(0.05, 0.05)).speed, 0);
    near(speed(engine, push(0, 0.5)).speed, WALK, 0.02);
    near(speed(engine, push(-0.3, -0.4)).speed, WALK, 0.02);
    near(speed(engine, push(0, 1)).speed, WALK, 0.02);
    near(speed(engine, push(0, 1.75)).speed, (WALK + RUN) / 2, 0.05);
    near(speed(engine, push(1.5, 2)).speed, RUN, 0.05);
    const [slow, walk, run] = [0.3, 0.5, REACH].map((y) => speed(engine, push(0, y)));
    assert.ok(slow.steps > 0 && slow.steps < walk.steps && walk.steps < run.steps);
    assert.deepEqual([slow.running, walk.running, run.running], [0, 0, 1]);
    near(speed(engine, keys('KeyW')).speed, WALK, 0.02);
    near(speed(engine, keys('KeyW', 'ShiftLeft')).speed, RUN, 0.05);
  });

  it('in the city too, where nothing limits it', async () => {
    const engine = await loadCityEngine('');
    near(speed(engine, push(0, 0.5)).speed, WALK, 0.02);
    near(speed(engine, push(0, REACH)).speed, RUN, 0.05);
    near(speed(engine, keys('KeyW')).speed, WALK, 0.02);
    near(speed(engine, keys('KeyW', 'ShiftLeft')).speed, RUN, 0.05);
    assert.equal(sceneFor('').pace(REACH, true, false).running, 1);
  });
});
