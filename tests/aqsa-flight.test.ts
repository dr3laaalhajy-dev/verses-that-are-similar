/** The visitor as a pigeon: within the walls, over the buildings and never into them, and back on foot. */
import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { loadCityEngine } from './helpers/city-engine.ts';
// @ts-expect-error plain browser module, no types
import { buildAqsa, groundHeight, indoorsAt } from '../public/durub-al-fajr/js/scenes/aqsa.js';
// @ts-expect-error plain browser module, no types
import { insidePolygon } from '../public/durub-al-fajr/js/scenes/aqsa/plan.js';
// @ts-expect-error plain browser module, no types
import { closedTop } from '../public/durub-al-fajr/js/scenes/aqsa/tops.js';
// @ts-expect-error plain browser module, no types
import { CEILING, MARGIN, airspeed, flight, ownBird, setFlying } from '../public/durub-al-fajr/js/scenes/flight.js';
// @ts-expect-error plain browser module, no types
import { OUTLINE, fromWalls, overview, setOverview } from '../public/durub-al-fajr/js/scenes/overview.js';
// @ts-expect-error plain browser module, no types
import { QIBLI, ROCK } from '../public/durub-al-fajr/js/scenes/settings.js';

const engine = await loadCityEngine('?scene=aqsa');
delete (globalThis as any).document; // no page here: only the flight itself
const scene = buildAqsa({ Builder: engine.Builder, material: engine.material, tree: engine.tree, door: engine.door, kinds: { wall: 1, paving: 2, wood: 3, metal: 13, carpet: 11, glow: 14, leaf: 6 } });
scene.finish();
const point = () => ({ x: 0, y: 0, z: 0, set(x: number, y: number, z: number) { Object.assign(this, { x, y, z }); } });
const audio = { foot() {}, door() {} };

describe('flying as a pigeon', () => {
  let player: any;
  let camera: any;
  const frame = () => { flight(camera, player); overview(camera, player); };
  /** Flies for some seconds and checks every step. */
  const fly = (seconds: number) => {
    for (let i = 0; i < seconds * 115; i++) {
      player.step(1 / 115);
      const { x, y, z } = player;
      assert.ok(insidePolygon(OUTLINE, x, -z) && y <= CEILING + 1, `${x} ${y} ${z}`);
      assert.ok(y >= groundHeight(x, z) - 0.01 && y >= closedTop(x, -z) - 0.71, `in a building at ${x} ${y} ${z}`);
    }
  };
  const start = (east: number, north: number, up = 0) => {
    player.setPose({ x: east, z: -north, y: groundHeight(east, -north) });
    setFlying(true);
    frame();
    player.y += up;
  };

  beforeEach(() => {
    camera = { near: 0.05, position: point(), rotation: point(), updateMatrixWorld() {}, updateProjectionMatrix() {} };
    player = new engine.Player(scene, audio);
    player.floorAt = (x: number, z: number) => ({ y: groundHeight(x, z), type: 'stone' });
  });

  afterEach(() => { setOverview(false); setFlying(false); frame(); });

  it('takes off by itself, stays up without a hand on it, and comes down when told', () => {
    start(25, 45);
    fly(3);
    const up = player.y;
    assert.ok(up > 6 && up < 9, `${up}`);
    fly(3);
    assert.ok(Math.abs(player.y - up) < 0.2);
    player.held.add('KeyC');
    fly(3);
    assert.equal(player.y, 4);
    player.held.clear();
    player.held.add('Space');
    fly(2);
    assert.ok(player.y > 10);
  });

  it('goes where one looks, up and down too, and no higher than allowed', () => {
    start(25, 45);
    fly(1);
    Object.assign(player, { yaw: 0, pitch: 0.6, joyY: 1 });
    const [y, z] = [player.y, player.z];
    fly(2);
    assert.ok(player.y > y + 1.5 && player.z < z - 2);
    Object.assign(player, { pitch: 1.2, joyY: 2.5 });
    fly(20);
    assert.ok(player.y > CEILING - 4);
  });

  it('the stick and the look alone are enough: down to the ground, there it sits, and up again', () => {
    start(25, 45);
    fly(2);
    Object.assign(player, { yaw: 0, pitch: -0.7, joyY: 1 });
    fly(4);
    const ground = groundHeight(player.x, player.z);
    assert.ok(player.y - ground < 0.05, `${player.y} ${ground}`);
    Object.assign(player, { yaw: Math.PI, pitch: 0.4 });
    fly(3);
    assert.ok(player.y > ground + 3, `${player.y}`);
  });

  it('settles on the domes and roofs and cannot get into a building from the side', () => {
    const axis = (depth: number) => [QIBLI.east + Math.sin(QIBLI.bearing * Math.PI / 180) * depth, QIBLI.north + Math.cos(QIBLI.bearing * Math.PI / 180) * depth];
    for (const [east, north] of [[ROCK.east, ROCK.north], [ROCK.east + 18, ROCK.north], axis(30), axis(QIBLI.dome)]) {
      setFlying(false);
      frame();
      start(25, 45);
      Object.assign(player, { x: east, z: -north, y: 50 });
      player.held.add('KeyC');
      fly(12);
      assert.ok(Math.abs(player.y - closedTop(player.x, -player.z)) < 0.05, `${east} ${north}: ${player.y}`);
      player.held.clear();
    }
    for (let k = 0; k < 24; k++) {
      setFlying(false);
      frame();
      const a = (k / 24) * Math.PI * 2;
      start(ROCK.east + Math.sin(a) * 34, ROCK.north + Math.cos(a) * 34, 2);
      Object.assign(player, { yaw: Math.PI - a, pitch: 0, joyY: 2.5 });
      player.yaw = Math.atan2(player.x - ROCK.east, player.z + ROCK.north);
      fly(6);
      assert.ok(!indoorsAt(player.x, player.z) || player.y > 12);
    }
  });

  it('keeps away from the outer walls on every side', () => {
    for (let k = 0; k < 16; k++) {
      setFlying(false);
      frame();
      start(25, 45, 30);
      Object.assign(player, { yaw: (k / 16) * Math.PI * 2, pitch: 0, joyY: 2.5 });
      fly(30);
      assert.ok(fromWalls(player.x, -player.z) >= MARGIN - 0.01);
    }
  });

  it('is seen from behind, and its own speed counts only while it flies', () => {
    assert.equal(airspeed(1, true, false, player), null);
    start(25, 45);
    assert.equal(airspeed(1, true, false, { pitch: 0 }), null);
    fly(2);
    assert.equal(airspeed(2.5, true, false, player).speed, 16);
    assert.equal(airspeed(1, true, false, player).speed, 7.5);
    assert.equal(airspeed(0, true, false, player).speed, 0);
    const body = ownBird(1 / 60);
    player.camera(camera);
    assert.ok(camera.position.z > body.z + 2 && camera.position.y > body.y);
  });

  it('walks again on the ground below, with nothing of the flight left', () => {
    start(25, 45);
    Object.assign(player, { x: ROCK.east + 40, z: -ROCK.north });
    fly(2);
    Object.assign(player, { x: ROCK.east, y: 45 });
    fly(0.1); // over the dome: one is put down beside it, not inside
    setFlying(false);
    frame();
    for (const key of ['step', 'camera', 'hint']) assert.ok(!Object.hasOwn(player, key), key);
    assert.equal(player.audio, audio);
    assert.ok(!indoorsAt(player.x, player.z));
    assert.equal(player.y, 4);
    assert.equal(ownBird(1 / 60), null);
  });

  it('does not begin indoors, and gives way to the view from above', () => {
    start(ROCK.east + 12, ROCK.north);
    assert.equal(ownBird(1 / 60), null);
    start(25, 45);
    assert.ok(ownBird(1 / 60));
    setOverview(true);
    frame();
    assert.equal(ownBird(1 / 60), null);
    setFlying(true); // and back from there
    frame();
    frame();
    assert.ok(ownBird(1 / 60));
    assert.ok(!Object.hasOwn(player, 'update'));
  });
});
