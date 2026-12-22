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
const visitor = () => ({ x: 7, z: 94, yaw: 0.17, pitch: 0.1, held: new Set(['KeyW']), joyX: 1, joyY: 1, jumped: true, camera(c: any) { c.position.set(this.x, 1.65, this.z); } });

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

  it('one finger drags the ground, two fingers zoom, turn and tilt', () => {
    const { cam, player, leave } = above();
    const start = target(cam);
    const [yaw, pitch] = [cam.rotation.y, cam.rotation.x];
    finger.down(1, 300, 200);
    finger.move(1, 300, 260); // pulls the ground down: the view goes forward
    settle(cam, player);
    assert.ok(target(cam).north > start.north + 5);
    finger.down(2, 400, 260);
    finger.move(2, 500, 260);
    settle(cam, player);
    assert.ok(Math.abs(target(cam).distance - start.distance / 2) < 5, 'twice as far apart: twice as close');
    assert.ok(Math.abs(cam.rotation.y - yaw) < 1e-6);
    finger.move(2, 300, 460); // a quarter turn clockwise
    settle(cam, player);
    assert.ok(Math.abs(cam.rotation.y - yaw - Math.PI / 2) < 1e-6, 'the ground turns with the fingers');
    finger.move(1, 300, 300);
    finger.move(2, 300, 500);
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
