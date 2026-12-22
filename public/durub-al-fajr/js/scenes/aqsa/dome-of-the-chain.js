// The Dome of the Chain, just east of the Dome of the Rock.
//
// From sources: 14 m across, 6 inner and 11 outer columns (Wikipedia, "Dome of the Chain"); place
// from OpenStreetMap, which also gives columns of 5 m, a roof up to 12 m and the dome at 15 m, 4 m
// of it the dome itself. OpenStreetMap draws twelve outer supports; the eleven of the sources are
// used here, evenly spaced.
//
// ESTIMATED: the shape of the arches, roof and mouldings.
//
// Decision for this scene: six columns stand inside as in reality, but nothing drawn on them may
// form a hexagon or a six-pointed star. Six arches seen from below would draw a six-pointed shape,
// so the columns carry one round beam instead; the drum and the ceiling are round too.
// The mihrab between two southern columns is left out on purpose: that is the project owner's decision.
import { PLATFORM_HEIGHT } from "./plan.js";
import { archPanel, archWall, around, column, facing, star, turned, voussoirs } from "./shapes.js";
import { finial } from "./dome-of-the-rock.js";

export const CHAIN = { east: 31.85, north: 8.8, bearing: 174, outer: 11, inner: 6 };
const OUTER = 6.75;
const INNER = 2.95;
const BEAM = 5; // height of the columns on OpenStreetMap
const CAPITAL = 4;
const EAVES = 6.3;
const DRUM_TOP = 11;

function outerArches(s, m) {
  const turn = (Math.PI * 2) / CHAIN.outer;
  const chord = 2 * OUTER * Math.sin(turn / 2);
  const distance = OUTER * Math.cos(turn / 2);
  const half = chord / 2 - 0.3;
  for (let i = 0; i < CHAIN.outer; i++) {
    const a = turn * (i + 0.5);
    const [x, z] = [Math.sin(a) * OUTER, Math.cos(a) * OUTER];
    column(s, x, z, 0, CAPITAL, 0.24, i % 2 ? m.marble : m.rose, m.light, 10);
    s.circle(x, z, 0.37, -1, 5);
    s.at(0, 0, 0, turn * i, () => {
      archWall(s, { from: -chord / 2 - 0.08, to: chord / 2 + 0.08, openings: [{ a: -half, b: half }], spring: CAPITAL, rise: half, top: EAVES, floor: CAPITAL, front: distance + 0.28, back: distance - 0.28, material: m.tileFine, soffit: m.light });
      for (const side of [0.3, -0.3]) voussoirs(s, 0, half, CAPITAL, half, 0.24, distance + side, m.white, m.blue);
      s.box(0, EAVES + 0.08, distance + 0.1, chord + 0.25, 0.16, 0.8, m.white);
    });
  }
}

/** Six columns under one round beam. */
function innerRing(s, m) {
  for (let i = 0; i < CHAIN.inner; i++) {
    const a = (i * Math.PI * 2) / CHAIN.inner;
    const [x, z] = [Math.sin(a) * INNER, Math.cos(a) * INNER];
    column(s, x, z, 0, BEAM, 0.22, m.marble, m.light, 10);
    s.circle(x, z, 0.35, -1, 5);
  }
  const [inside, outside] = [INNER - 0.34, INNER + 0.34];
  turned(s, 0, 0, 0, [[BEAM, inside], [BEAM, outside]], m.light, 48);
  for (const r of [inside, outside]) {
    turned(s, 0, 0, 0, [[BEAM, r], [BEAM + 0.3, r]], m.light, 48);
    turned(s, 0, 0, 0, [[BEAM + 0.3, r], [7, r]], m.tileFine, 48);
  }
}

function crown(s, m) {
  const drum = INNER + 0.25;
  turned(s, 0, 0, 0, [[EAVES + 0.16, OUTER + 0.25], [8, drum]], m.lead, 44);
  // The ceiling under the roof: plain rings.
  turned(s, 0, 0, 0, [[EAVES - 0.02, OUTER - 0.2], [EAVES + 0.5, drum]], m.timber, 44);
  turned(s, 0, 0, 0, [[7, INNER - 0.34], [DRUM_TOP, INNER - 0.34]], m.blue, 32);
  turned(s, 0, 0, 0, [[7.9, drum], [DRUM_TOP - 0.7, drum]], m.tileFine, 36);
  turned(s, 0, 0, 0, [[DRUM_TOP - 0.7, drum + 0.02], [DRUM_TOP - 0.15, drum + 0.02]], m.deepBlue, 36);
  turned(s, 0, 0, 0, [[DRUM_TOP - 0.15, drum + 0.02], [DRUM_TOP - 0.1, drum + 0.2], [DRUM_TOP + 0.05, drum + 0.2], [DRUM_TOP + 0.05, drum - 0.1]], m.white, 36);
  const bend = around(drum);
  const round = Math.PI * 2 * drum;
  for (let i = 0; i < 24; i++) star(s, (round * i) / 24, DRUM_TOP - 0.42, 0.05, i % 2 ? 0.11 : 0.2, m.white, bend);
  for (let i = 0; i < 8; i++) {
    archPanel(s, (round * i) / 8, 0.44, 8.4, 9.4, 0.5, 0.03, m.white, { map: bend, segments: 8 });
    archPanel(s, (round * i) / 8, 0.35, 8.5, 9.4, 0.4, 0.05, m.glass, { map: bend, segments: 8 });
  }
  const outline = (radius, height, steps) =>
    Array.from({ length: steps + 1 }, (_, i) => {
      const a = (i / steps) * (Math.PI / 2) * 0.985;
      return [DRUM_TOP + 0.05 + height * Math.sin(a), radius * Math.cos(a) ** 0.92];
    });
  turned(s, 0, 0, 0, outline(drum - 0.05, 3.3, 10), m.lead, 36, true);
  turned(s, 0, 0, 0, outline(INNER - 0.34, 3, 8), m.crimson, 32, true);
  finial(s, m.gilt, DRUM_TOP + 3.2, 15.3);
}

export function buildDomeOfTheChain(s, m) {
  s.at(CHAIN.east, PLATFORM_HEIGHT, -CHAIN.north, facing(CHAIN.bearing), () => {
    outerArches(s, m);
    innerRing(s, m);
    crown(s, m);
  });
}
