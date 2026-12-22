/** The view from above: from the south-west, and the visitor comes back exactly where they were. */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error plain browser module, no types
import { overview, overviewPose, setOverview } from '../public/durub-al-fajr/js/scenes/overview.js';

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
  it('stands south-west of the compound, high up, and looks north-east and down', () => {
    const { x, y, z, yaw, pitch } = overviewPose();
    assert.ok(x < 0 && z > 250 && y > 200, `${x} ${y} ${z}`);
    assert.ok(-Math.sin(yaw) > 0 && -Math.cos(yaw) < 0, 'looks north-east');
    assert.ok(pitch < -0.4 && pitch > -0.9);
  });

  it('holds the visitor still, turns with a drag, and gives everything back', () => {
    const [cam, player] = [camera(), visitor()];
    assert.equal(overview(cam, player), undefined);
    setOverview(true);
    assert.equal(overview(cam, player).shade, 0);
    const before = cam.position.x;
    assert.equal(player.held.size, 0);
    assert.deepEqual([player.joyX, player.joyY, player.jumped, player.x, player.z], [0, 0, false, 7, 94]);
    player.yaw += 0.4;
    player.pitch = -1;
    overview(cam, player);
    assert.notEqual(cam.position.x, before);
    player.yaw += 9;
    overview(cam, player);
    assert.ok(cam.position.z > 0, 'the turn has a limit');
    setOverview(false);
    assert.equal(overview(cam, player), undefined);
    assert.deepEqual([player.yaw, player.pitch, cam.near, cam.position.x, cam.position.z], [0.17, 0.1, 0.047, 7, 94]);
  });
});
