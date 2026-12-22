/** The doors of the scene: the city's own doors, closed they block, open they let the visitor through. */
import { beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { device, loadCityEngine } from './helpers/city-engine.ts';
// @ts-expect-error plain browser module, no types
import { buildAqsa, groundHeight, nearestDoors } from '../public/durub-al-fajr/js/scenes/aqsa.js';
// @ts-expect-error plain browser module, no types
import { GATES } from '../public/durub-al-fajr/js/scenes/aqsa/gates.js';
// @ts-expect-error plain browser module, no types
import { WALLS, insidePolygon } from '../public/durub-al-fajr/js/scenes/aqsa/plan.js';
// @ts-expect-error plain browser module, no types
import { QIBLI, ROCK, sceneFor } from '../public/durub-al-fajr/js/scenes/settings.js';

const RAD = Math.PI / 180;
const KINDS = { wall: 1, paving: 2, wood: 3, metal: 13, carpet: 11, glow: 14, leaf: 6 };
const engine = await loadCityEngine('?scene=aqsa');
const outline = WALLS.flatMap((w: any) => w.path.slice(0, -1));

describe('the doors', () => {
  let scene: any;
  let heard: any[];
  let player: any;

  beforeEach(() => {
    Object.assign(device, { touch: true, embedded: true, userAgent: 'Android Mobi' });
    scene = buildAqsa({ Builder: engine.Builder, material: engine.material, tree: engine.tree, door: engine.door, kinds: KINDS });
    scene.finish();
    heard = [];
    player = new engine.Player(scene, { foot() {}, door: (at: any, opening: number) => heard.push([at, opening]) });
    player.floorAt = (x: number, z: number) => {
      const inRock = Math.hypot(x - ROCK.east, z + ROCK.north) < ROCK.apothem + 3;
      return { y: inRock ? ROCK.floor : groundHeight(x, z), type: 'stone' };
    };
  });

  const wait = (seconds: number) => { for (let i = 0; i < seconds * 115; i++) player.step(1 / 115); };
  const walk = (seconds: number) => { player.held.add('KeyW'); wait(seconds); player.held.clear(); wait(0.5); };
  /** Stands in front of a point, looking on this compass bearing at it. */
  const face = (east: number, north: number, bearing: number, away: number) =>
    player.setPose({ x: east - Math.sin(bearing * RAD) * away, z: -(north - Math.cos(bearing * RAD) * away), yaw: -bearing * RAD, pitch: 0 });
  const depth = () => (player.x - QIBLI.east) * Math.sin(QIBLI.bearing * RAD) + (-player.z - QIBLI.north) * Math.cos(QIBLI.bearing * RAD);

  it('every door has the engine\'s two leaves and starts closed: ten in the Qibli, four in the Dome, eleven gates', () => {
    const count = (start: string) => scene.doors.filter((d: any) => d.id.startsWith(start)).length;
    assert.deepEqual([count('qibli'), count('rock'), count('gate'), scene.doors.length], [10, 4, 11, 25]);
    assert.equal(new Set(scene.doors.map((d: any) => d.id)).size, 25);
    for (const door of scene.doors) assert.deepEqual([door.wings.length, door.amount, door.target], [2, 0, 0]);
  });

  it('from the courtyard into the Qibli mosque: stopped by the closed door, let in once it is open, shut out again', () => {
    face(QIBLI.east, QIBLI.north, QIBLI.bearing, 4);
    walk(12);
    assert.ok(depth() > 4 && depth() < 6.5, `closed: stopped at ${depth().toFixed(1)} m`);
    assert.equal(player.hint()?.id, 'qibli-north-4');
    assert.ok(player.act());
    wait(1.5);
    walk(5);
    assert.ok(depth() > 11, `open: only reached ${depth().toFixed(1)} m`);
    // Back outside, close it, and it blocks again.
    player.yaw += Math.PI;
    for (let i = 0; i < 40 && depth() > 5; i++) walk(0.25);
    assert.ok(depth() < 5, String(depth()));
    // As in the city, an open door is closed by looking at one of its leaves.
    const { x, z } = player;
    const hinge = player.hint() ?? scene.doors.find((d: any) => d.id === 'qibli-north-4');
    const leaf = hinge.wings[0].collider;
    player.setPose({ x: x + (leaf.x - hinge.center.x) * 0.5, z: z + (leaf.z - hinge.center.z) * 0.5, yaw: 0, pitch: 0 });
    player.yaw = Math.atan2(player.x - leaf.x, player.z - leaf.z);
    assert.equal(player.hint()?.target, 1);
    player.act();
    wait(1.5);
    face(QIBLI.east, QIBLI.north, QIBLI.bearing, 4);
    walk(8);
    assert.ok(depth() < 6.5, `closed again: ${depth().toFixed(1)} m`);
    assert.deepEqual(heard.map(([, opening]) => opening), [1, 0]);
  });

  it('every door can be opened from the outside and closed from the inside', () => {
    for (const door of scene.doors) {
      const { x, z } = door.center;
      for (const side of [1, -1]) {
        const reach = 1.6 * side;
        player.setPose({ x: x + Math.sin(door.heading) * reach + Math.cos(door.heading) * 0.4, z: z + Math.cos(door.heading) * reach - Math.sin(door.heading) * 0.4, yaw: door.heading + (side > 0 ? 0 : Math.PI), pitch: 0 });
        assert.equal(player.hint(), door, `${door.id} from ${side}`);
        const target = door.target;
        player.act();
        wait(1.5);
        assert.equal(door.amount, 1 - target, door.id);
        // An open leaf stands along the wall; bring it back for the other side.
        door.target = 0;
        for (let i = 0; i < 230; i++) player.doorsStep(1 / 115);
      }
    }
  });

  it('Bab al-Rahma has no door to open: nothing to press, and no way through', () => {
    const rahma = GATES.find((g: any) => g.id === 'rahma');
    assert.ok(!scene.doors.some((d: any) => /rahma/.test(d.id)));
    for (const across of [-2.5, 0, 2.5]) {
      const out = rahma.inward + 180;
      const east = rahma.point[0] + Math.cos(out * RAD) * across;
      const north = rahma.point[1] - Math.sin(out * RAD) * across;
      face(east, north, out, 5);
      walk(5);
      assert.equal(player.hint(), null);
      assert.equal(player.act(), false);
      assert.ok(insidePolygon(outline, player.x, -player.z));
    }
  });

  it('through an open gate the visitor reaches the passage, and still cannot leave the compound', () => {
    for (const { id, point, inward } of GATES) {
      if (id === 'rahma') continue;
      face(point[0], point[1], inward + 180, 6);
      walk(1.5);
      assert.equal(player.hint()?.id, `gate-${id}`);
      player.act();
      wait(1.5);
      walk(5);
      const left = Math.hypot(player.x - point[0], -player.z - point[1]);
      assert.ok(left < 1.6, `${id}: ${left.toFixed(1)} m from the wall`);
      assert.ok(insidePolygon(outline, player.x, -player.z), id);
    }
  });

  it('a door is loaded from where it stands, one draw call for each leaf', () => {
    for (const door of scene.doors) {
      const chunk = scene.chunks.get(`door|${door.id}`);
      assert.deepEqual([chunk.cx, chunk.cz], [door.center.x, door.center.z]);
      assert.equal(chunk.byLod[0].length, 2);
      for (const piece of chunk.byLod[0]) assert.ok(piece.vc > 0 && piece.bc === 0 && piece.vc < 800, `${piece.vc}`);
    }
  });

  it('the shader is given the two nearest doors here, and all of them in the city', () => {
    const near = nearestDoors(scene.doors, { x: QIBLI.east, z: -QIBLI.north - 3 });
    assert.equal(near.length, 2);
    assert.equal(near[0].id, 'qibli-north-4');
    assert.ok(near.flatMap((d: any) => d.wings).length <= 5);
    const all = [{}, {}, {}, {}];
    assert.equal(sceneFor('').litDoors(all), all);
  });
});

describe('the doors of Madinat Matin', () => {
  it('are the four they were, with the leaves they had', async () => {
    const city = (await loadCityEngine()).buildCity();
    assert.equal(city.doors.length, 4);
    assert.equal(city.doors.flatMap((d: any) => d.wings).length, 5);
  });
});
