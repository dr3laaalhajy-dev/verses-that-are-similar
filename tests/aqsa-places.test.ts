/** The cards of the al-Aqsa scene: each place is named where one stands beside it, and only there. */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error plain browser module, no types
import { PLACES, placeAt } from '../public/durub-al-fajr/js/scenes/places.js';
// @ts-expect-error plain browser module, no types
import { QIBLI, ROCK, sceneFor } from '../public/durub-al-fajr/js/scenes/settings.js';

const at = (east: number, north: number, y = 0, current: any = null) => placeAt({ x: east, y, z: -north }, current)?.id ?? null;
const inQibli = (depth: number, across = 0) => {
  const a = (QIBLI.bearing * Math.PI) / 180;
  return [QIBLI.east + Math.sin(a) * depth - Math.cos(a) * across, QIBLI.north + Math.cos(a) * depth + Math.sin(a) * across] as const;
};

describe('the cards of the places', () => {
  it('names every place where one stands beside it', () => {
    const stands: Record<string, readonly [number, number, number?]> = {
      rock: [ROCK.east, ROCK.north - 35, 4], cave: [ROCK.east + 1, ROCK.north - 2, 1.12], chain: [31.85, 0, 4],
      qibli: inQibli(-8), minbar: inQibli(74, -3), arcades: [-45, -14, 4],
      ghawanima: [-140, 210], silsila: [-95, -66], asbat: [85, 232], fakhriyya: [-55, -224], rahma: [158, 104],
    };
    assert.deepEqual(Object.keys(stands).sort(), PLACES.map((it: any) => it.id).sort());
    for (const [id, [east, north, y]] of Object.entries(stands)) assert.equal(at(east, north, y), id);
  });

  it('names the building one is in: the rock above the cave, the hall before the minbar', () => {
    assert.equal(at(ROCK.east + 1, ROCK.north - 2, 4), 'rock');
    assert.equal(at(...inQibli(40)), 'qibli');
  });

  it('says nothing at the start and in the open courtyard', () => {
    const { x, z } = sceneFor('?scene=aqsa').start;
    assert.equal(at(x, -z), null);
    for (const [east, north] of [[110, 0], [120, -120], [0, 170]]) assert.equal(at(east, north), null);
  });

  it('does not flicker on the edge of a place, but gives way to one inside it', () => {
    const rock = PLACES.find((it: any) => it.id === 'rock');
    const edge = ROCK.north - Math.sqrt((ROCK.apothem + 30) ** 2 - 20 ** 2);
    assert.equal(at(ROCK.east - 20, edge - 1), null);
    assert.equal(at(ROCK.east - 20, edge - 1, 0, rock), 'rock');
    assert.equal(at(ROCK.east - 20, edge - 3, 0, rock), null);
    assert.equal(at(ROCK.east + 1, ROCK.north - 2, 1.12, rock), 'cave');
  });

  it('every card is short enough for a phone and has a name of its own', () => {
    assert.equal(new Set(PLACES.map((it: any) => it.name)).size, PLACES.length);
    for (const { name, text, facts } of PLACES) {
      assert.ok(name.length <= 20 && text.length >= 60 && text.length <= 190, `${name}: ${text.length}`);
      assert.ok(facts.length >= 1 && facts.length <= 2 && text.endsWith('.'));
    }
  });
});
