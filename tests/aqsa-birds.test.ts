/** The pigeons of the courts: where they settle, when they fly up, and that they fly over the buildings. */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error plain browser module, no types
import { BIRDS, FLOCKS, SCARE, SPOTS, flocks } from '../public/durub-al-fajr/js/scenes/aqsa/flock.js';
// @ts-expect-error plain browser module, no types
import { TRIANGLES, pigeons } from '../public/durub-al-fajr/js/scenes/aqsa/pigeon.js';
// @ts-expect-error plain browser module, no types
import { groundHeight } from '../public/durub-al-fajr/js/scenes/aqsa/plan.js';
// @ts-expect-error plain browser module, no types
import { surfaceAt } from '../public/durub-al-fajr/js/scenes/aqsa/surfaces.js';
// @ts-expect-error plain browser module, no types
import { closedTop, openTop } from '../public/durub-al-fajr/js/scenes/aqsa/tops.js';
// @ts-expect-error plain browser module, no types
import { TREES } from '../public/durub-al-fajr/js/scenes/aqsa/trees.js';
// @ts-expect-error plain browser module, no types
import { ROCK } from '../public/durub-al-fajr/js/scenes/settings.js';

const chance = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const visitorAt = ([east, north]: number[]) => ({ x: east, y: groundHeight(east, -north), z: -north });

describe('the pigeons', () => {
  it('settle on open paving, clear of trees and buildings', () => {
    assert.ok(SPOTS.length > FLOCKS + 3);
    for (const [east, north] of SPOTS) {
      for (let a = 0; a < 6.28; a += 0.3) {
        const [x, y] = [east + Math.sin(a) * 3.4, north + Math.cos(a) * 3.4];
        assert.equal(surfaceAt(x, -y), 'paving', `${east} ${north}`);
        assert.equal(Math.max(closedTop(x, y), openTop(x, y)), -Infinity);
      }
      assert.ok(TREES.every((t: any) => Math.hypot(t.east - east, t.north - north) > 5), `${east} ${north}`);
    }
  });

  it('stay on the ground while nobody is near', () => {
    const flock = flocks(chance(3));
    for (let i = 0; i < 1800; i++) flock.update(1 / 30, { x: 0, y: 0, z: 200 });
    for (const bird of flock.birds) {
      assert.notEqual(bird.state, 'fly');
      assert.equal(bird.y, groundHeight(bird.x, bird.z));
      assert.ok(Math.hypot(bird.x - SPOTS[bird.flock.spot][0], bird.z + SPOTS[bird.flock.spot][1]) < 4.5);
    }
  });

  it('fly up when the visitor comes near, over whatever is in the way, and settle elsewhere', () => {
    const flock = flocks(chance(5));
    for (let trip = 0; trip < 14; trip++) {
      const first = flock.birds[(trip % FLOCKS) * BIRDS];
      const spot = first.flock.spot;
      const visitor = visitorAt(SPOTS[spot]);
      let flew = 0;
      let seconds = 0;
      for (; seconds < 60; seconds += 1 / 40) {
        flock.update(1 / 40, visitor);
        const flying = flock.birds.filter((b: any) => b.state === 'fly');
        flew = Math.max(flew, flying.length);
        for (const b of flying) assert.ok(b.y >= Math.max(groundHeight(b.x, b.z), closedTop(b.x, -b.z)) - 0.01, `${b.x} ${b.y} ${b.z}`);
        if (seconds > 3 && !flying.length) break;
      }
      assert.ok(flew >= BIRDS - 1 && seconds < 45, `${flew} ${seconds}`);
      assert.notEqual(first.flock.spot, spot);
      assert.ok(flock.birds.every((b: any) => Math.hypot(b.x - visitor.x, b.z - visitor.z) > SCARE));
    }
    assert.equal(new Set(flock.birds.map((b: any) => b.flock.spot)).size, FLOCKS, 'no two flocks in one place');
  });

  it('are not afraid of another pigeon', () => {
    const flock = flocks(chance(9));
    for (let i = 0; i < 90; i++) flock.update(1 / 30, visitorAt(SPOTS[0]), false);
    assert.ok(flock.birds.every((b: any) => b.state !== 'fly'));
  });
});

describe('drawing them', () => {
  const quality = { value: 1 };
  const drawn = pigeons(3, { uQuality: quality });
  const [birds, spots] = drawn.meshes;
  const range = (mesh: any) => (mesh.visible ? mesh.geometry.drawRange.count / 3 : 0);

  it('all in one call, light enough for a phone', () => {
    assert.ok(TRIANGLES * (FLOCKS * BIRDS + 1) < 25000);
    drawn.begin();
    for (let i = 0; i < 5; i++) drawn.draw({ x: i, y: 4, z: 7, yaw: 1, spread: i / 4, flap: 0.5, ground: 4 });
    drawn.end();
    assert.equal(range(birds), TRIANGLES * 3, 'no more than there is room for');
    assert.equal(range(spots), 0, 'real shadows on a computer');
    const p = birds.geometry.attributes.position.array;
    for (let i = 0; i < p.length; i += 3) assert.ok(Math.abs(p[i] - 1) < 1.6 && Math.abs(p[i + 1] - 4.15) < 0.6 && Math.abs(p[i + 2] - 7) < 0.6);
  });

  it('a phone has a soft spot under those near the ground', () => {
    quality.value = 0;
    drawn.begin();
    drawn.draw({ x: 0, y: 4, z: 0, yaw: 0, ground: 4 });
    drawn.draw({ x: 0, y: 9, z: 0, yaw: 0, ground: 4 });
    drawn.end();
    assert.equal(range(spots), 2);
    drawn.begin();
    drawn.end();
    assert.equal(range(birds), 0);
  });
});

describe('the tops of the buildings', () => {
  it('the golden dome is the highest of its building, and open ground has none', () => {
    const top = closedTop(ROCK.east, ROCK.north);
    assert.ok(top > 36 && top < 39);
    assert.ok(closedTop(ROCK.east + 20, ROCK.north) > 15 && closedTop(ROCK.east + 20, ROCK.north) < 20);
    assert.equal(closedTop(25, 45), -Infinity);
    assert.ok(openTop(3.6, -60.6) > 10 && openTop(3.6, -60.6) < 11);
  });
});
