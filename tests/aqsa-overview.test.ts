/** The view from above: from the south-west, and the visitor comes back exactly where they were. */
import { after, before, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error plain browser module, no types
import { LIMITS, START, finger, lowest, overview, overviewPose, setOverview, slide, turn, zoom } from '../public/durub-al-fajr/js/scenes/overview.js';

const camera = () => ({
  near: 0.047,
  updates: 0,
  position: { x: 0, y: 0, z: 0, set(x: number, y: number, z: number) { Object.assign(this, { x, y, z }); } },
  rotation: { x: 0, y: 0, set(x: number, y: number) { Object.assign(this, { x, y }); } },
  updateProjectionMatrix() { this.updates++; },
  updateMatrixWorld() {},
});
const visitor = () => ({ x: 7, z: 94, yaw: 0.17, pitch: 0.1, held: new Set(['KeyW']), joyX: 1, joyY: 1, jumped: true, clear() { this.joyX = this.joyY = 0; }, camera(c: any) { c.position.set(this.x, 1.65, this.z); } });

describe('the view from above', () => {
  let clock = 0;
  before(() => mock.method(performance, 'now', () => clock));
  after(() => mock.restoreAll());

  it('stands south-west of the compound, high up, and looks north-east and down', () => {
    const { x, y, z, yaw, pitch } = overviewPose();
    assert.ok(x < 0 && z > 250 && y > 200, `${x} ${y} ${z}`);
    assert.ok(-Math.sin(yaw) > 0 && -Math.cos(yaw) < 0, 'looks north-east');
    assert.ok(pitch < -0.4 && pitch > -0.9);
  });

  /** Lets the view settle on what the hands asked for, frame by frame. */
  const settle = (cam: any, player: any, frames = 60) => {
    for (let i = 0; i < frames; i++) {
      clock += 50;
      overview(cam, player);
    }
  };
  const above = () => {
    const [cam, player] = [camera(), visitor()];
    setOverview(false);
    overview(cam, player);
    setOverview(true);
    assert.equal(overview(cam, player).shade, 0);
    return { cam, player, leave() { setOverview(false); overview(cam, player); } };
  };
  /** The point of the ground the camera looks at. */
  const target = ({ position: p, rotation: r }: any) => {
    const flat = p.y / Math.tan(-r.x);
    return { east: p.x - Math.sin(r.y) * flat, north: -p.z + Math.cos(r.y) * flat, distance: Math.hypot(p.y, flat) };
  };

  it('holds the visitor still and gives everything back', () => {
    const { cam, player, leave } = above();
    player.held.add('KeyW');
    settle(cam, player);
    assert.deepEqual([player.x, player.z, player.jumped, player.hint()], [7, 94, false, null]);
    player.update(); // the engine calls it every frame: it must not walk
    player.look(200, 30);
    settle(cam, player);
    leave();
    assert.deepEqual([player.x, player.z, player.yaw, player.pitch, cam.near, cam.position.x, cam.position.z], [7, 94, 0.17, 0.1, 0.047, 7, 94]);
    for (const key of ['hint', 'update', 'look']) assert.ok(!Object.hasOwn(player, key), key);
  });

  it('slides with the keys the way one looks, and turns and tilts with the mouse', () => {
    const { cam, player, leave } = above();
    const first = target(cam);
    player.held.add('KeyW');
    settle(cam, player, 6);
    player.held.clear();
    settle(cam, player);
    const then = target(cam);
    assert.ok(then.east > first.east && then.north > first.north, 'forward is north-east');
    const { x: pitch, y: yaw } = cam.rotation;
    player.look(150, 100);
    settle(cam, player);
    assert.ok(cam.rotation.y < yaw && cam.rotation.x < pitch, 'mouse right looks right, mouse down looks down');
    leave();
  });

  it('the stick goes the way it is pushed, faster beyond its rim, and does not turn', () => {
    const { cam, player, leave } = above();
    player.held.clear();
    settle(cam, player); // the first frame still had the key of the visitor
    const yaw = cam.rotation.y;
    /** How far a short push goes, as the viewer sees it. */
    const push = (x: number, y: number) => {
      const start = target(cam);
      Object.assign(player, { joyX: x, joyY: y });
      settle(cam, player, 4);
      Object.assign(player, { joyX: 0, joyY: 0 });
      settle(cam, player);
      const [e, n] = [target(cam).east - start.east, target(cam).north - start.north];
      return { forward: -e * Math.sin(yaw) + n * Math.cos(yaw), aside: e * Math.cos(yaw) + n * Math.sin(yaw) };
    };
    const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-3, `${a} ${b}`);
    zoom(0.3);
    settle(cam, player);
    const up = push(0, 1);
    assert.ok(up.forward > 5, 'up: forward'); near(up.aside, 0);
    near(push(0, -1).forward, -up.forward);
    near(push(1, 0).aside, up.forward);
    near(push(-1, 0).aside, -up.forward);
    near(push(0, 0.5).forward, up.forward / 2);
    near(push(0, -2.5).forward, -up.forward * 2.2);
    near(push(0.05, 0.05).forward, 0);
    near(cam.rotation.y, yaw);
    leave();
  });

  it('the view turns under a finger on the right while the stick goes', () => {
    const { cam, player, leave } = above();
    player.held.clear();
    settle(cam, player);
    zoom(0.3);
    settle(cam, player);
    const [start, yaw] = [target(cam), cam.rotation.y];
    finger.down(2, 500, 200);
    Object.assign(player, { joyX: 0, joyY: 1 });
    finger.move(2, 600, 200);
    settle(cam, player, 6);
    assert.ok(cam.rotation.y < yaw - 0.4, 'turned');
    assert.ok(Math.hypot(target(cam).east - start.east, target(cam).north - start.north) > 5, 'and went');
    assert.ok(Math.abs(target(cam).distance - start.distance) < 1, 'and did not zoom');
    finger.up(2);
    leave();
  });

  it('a finger on the left half beside the stick moves nothing', () => {
    const { cam, player, leave } = above();
    player.held.clear();
    settle(cam, player);
    const [start, yaw] = [target(cam), cam.rotation.y];
    finger.down(1, 200, 100);
    finger.move(1, 300, 200);
    settle(cam, player);
    assert.ok(Math.abs(cam.rotation.y - yaw) < 1e-6 && Math.abs(target(cam).east - start.east) < 1e-3);
    finger.up(1);
    leave();
  });

  it('a finger on the right half turns, and looks steeper or flatter', () => {
    const { cam, player, leave } = above();
    player.held.clear();
    settle(cam, player); // the first frame still had the key of the visitor
    const [start, yaw, pitch] = [target(cam), cam.rotation.y, cam.rotation.x];
    finger.down(1, 500, 200);
    finger.move(1, 600, 320);
    settle(cam, player);
    assert.ok(cam.rotation.y < yaw - 0.4, 'to the right: looks right');
    finger.move(1, 300, 200);
    settle(cam, player);
    assert.ok(cam.rotation.y > yaw + 0.4, 'to the left: looks left');
    const end = target(cam);
    for (const key of ['east', 'north', 'distance'] as const) assert.ok(Math.abs(end[key] - start[key]) < 1e-3, key);
    assert.ok(Math.abs(cam.rotation.x - pitch) < 1e-6, 'back at the same height: the same view');
    finger.move(1, 300, 260);
    settle(cam, player);
    assert.ok(cam.rotation.x < pitch - 0.1, 'down: steeper');
    finger.move(1, 300, 140);
    settle(cam, player);
    assert.ok(cam.rotation.x > pitch + 0.1, 'up: flatter');
    finger.up(1);
    leave();
  });

  it('two fingers zoom, one on each half too, and tilt; they do not turn or go', () => {
    const { cam, player, leave } = above();
    player.held.clear();
    settle(cam, player); // the first frame still had the key of the visitor
    const [start, yaw, pitch] = [target(cam), cam.rotation.y, cam.rotation.x];
    finger.down(1, 330, 200);
    finger.down(2, 430, 200);
    finger.move(1, 280, 200);
    finger.move(2, 480, 200);
    settle(cam, player);
    assert.ok(Math.abs(target(cam).distance - start.distance / 2) < 5, 'twice as far apart: twice as close');
    finger.move(1, 330, 200);
    finger.move(2, 430, 200);
    settle(cam, player);
    const end = target(cam);
    for (const key of ['east', 'north', 'distance'] as const) assert.ok(Math.abs(end[key] - start[key]) < 1e-3, key);
    assert.ok(Math.abs(cam.rotation.y - yaw) < 1e-6);
    finger.move(1, 330, 240);
    finger.move(2, 430, 240);
    settle(cam, player);
    assert.ok(cam.rotation.x < pitch - 0.1, 'both down: steeper');
    finger.up(1); finger.up(2);
    leave();
  });

  it('stays over the compound and out of the buildings, however far the hands go', () => {
    const { cam, player, leave } = above();
    for (const [right, forward] of [[9e3, 0], [-9e3, 0], [0, 9e3], [0, -9e3], [500, 700]]) {
      slide(right, forward); zoom(0.001); turn(0, -9);
      settle(cam, player);
      const { east, north } = target(cam);
      assert.ok(east >= LIMITS.east[0] - 1 && east <= LIMITS.east[1] + 1 && north >= LIMITS.north[0] - 1 && north <= LIMITS.north[1] + 1, `${east} ${north}`);
      assert.ok(cam.position.y >= lowest(cam.position.x, -cam.position.z) - 1e-6);
      zoom(1e6);
      settle(cam, player);
      assert.ok(target(cam).distance <= LIMITS.distance[1] + 1);
    }
    leave();
    assert.ok(lowest(0, 0) > 40 && lowest(30, -200) > 38, 'above the Dome of the Rock and the Qibli mosque');
    assert.ok(lowest(110, 0) <= 21, 'low over the open courtyard');
  });

  it('opens on the whole compound again each time', () => {
    const { cam, player, leave } = above();
    zoom(0.2);
    settle(cam, player);
    leave();
    const again = above();
    assert.ok(Math.abs(target(again.cam).distance - START.distance) < 1);
    again.leave();
  });
});
