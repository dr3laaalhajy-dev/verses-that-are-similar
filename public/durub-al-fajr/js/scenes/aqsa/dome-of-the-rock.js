// The Dome of the Rock.
//
// From sources: each side of the octagon 20.59 m, walls 9.5 m with a 2.6 m parapet, inner diameter
// of the dome 20.44 m (Creswell); circle of 4 piers and 12 columns, octagon of 8 piers and 16
// columns, four doors (Islam Museum; Wikipedia); about 35 m to the top (Jerusalem Tourism; 34 m on
// OpenStreetMap); place and direction from OpenStreetMap.
//
// ESTIMATED from photographs, no reliable figure was found: height of the drum, outline of the
// dome, size of the arches and windows, radius of the octagonal arcade, height of the ceiling, the
// porches, and the size of the rock (about 18 by 13 m, drawn to stay inside its enclosure).
//
// Decisions for this scene: the bands that carry writing in reality hold plain eight-pointed stars,
// no text. The rows of the carpet face the Kaaba (carpet.js), not the axis of the building.
import { ROCK } from "../settings.js";
import { prayerRows } from "./carpet.js";
import { CAVE, NOTCH, buildCave, caveCarpet } from "./cave.js";
import { openable } from "./doors.js";
import { archPanel, archWall, around, column, face, facing, panel, star, turned, voussoirs } from "./shapes.js";

const { apothem: OUTER, side: SIDE, floor: FLOOR } = ROCK;
const THICKNESS = 1.3;
const INNER = OUTER - THICKNESS;
const WALL = 9.5;
const PARAPET = 2.6;
const DADO = 5.2; // marble below, tiles above
const CEILING = 9.2;
const DOME_RADIUS = 20.44 / 2;
const DRUM = { radius: 11.8, foot: 13.4, top: 19 };
const OCTAGON = 17.5; // centre to the middle of each side of the inner octagon
const HALF_TURN = Math.tan(Math.PI / 8);

const BAYS = 7;
const BAY = (SIDE - 1.8) / BAYS;
const NICHE = { half: 1.075, spring: 7.2, rise: 1.25, depth: 0.3 };
const DOOR_HEIGHT = 4.2;
const bayCentre = (i) => (i - (BAYS - 1) / 2) * BAY;

/** Outline of the gilded dome above the drum: [height, radius]. */
export const DOME_OUTLINE = [[DRUM.top, 11.9], [DRUM.top + 1, 12.1]].concat(
  Array.from({ length: 16 }, (_, i) => {
    const a = ((i + 1) / 16) * (Math.PI / 2) * 0.985;
    return [20 + 12.6 * Math.sin(a), 12.1 * Math.cos(a) ** 0.92];
  }),
);
export const DOME_TOP = 35.3;

/** Radius of an octagon at an angle from the middle of one of its sides. */
const octagonAt = (apothem, angle) => {
  const eighth = Math.PI / 4;
  const from = angle - Math.round(angle / eighth) * eighth;
  return apothem / Math.cos(from);
};

/** A ring between two outlines, given as [height, radius at an angle]. */
function ring(s, rows, material, sides = 64) {
  s.grid(sides, rows.length - 1, (u, v, i, j) => {
    const angle = u * Math.PI * 2;
    const [y, radius] = rows[j];
    const r = typeof radius === "function" ? radius(angle) : radius;
    return { p: [Math.sin(angle) * r, y, Math.cos(angle) * r], uv: [(angle * 12) / material.su, (y + r) / material.sv] };
  }, material);
}

/** One of the eight sides, drawn at every distance. z points out of the building. hasDoor: its name, or null. */
function outerSide(s, m, hasDoor) {
  const z = OUTER;
  const half = SIDE / 2;
  const back = z - NICHE.depth;
  const band = 8.75;
  let from = -half;
  for (let i = 0; i <= BAYS; i++) {
    const to = i < BAYS ? bayCentre(i) - NICHE.half : half;
    panel(s, from, to, 0, DADO, z, m.veined);
    panel(s, from, to, DADO, band, z, m.tile);
    if (i === BAYS) break;
    const c = bayCentre(i);
    const a = c - NICHE.half;
    const b = c + NICHE.half;
    const door = hasDoor && i === (BAYS - 1) / 2;
    archWall(s, { from: a, to: b, openings: [{ a, b }], ...NICHE, top: band, front: z, back, material: m.tile, soffit: m.white });
    for (const x of [a, b]) face(s, [[x, door ? DOOR_HEIGHT : 0, back], [x, door ? DOOR_HEIGHT : 0, z], [x, NICHE.spring, z], [x, NICHE.spring, back]], m.white);
    panel(s, a, b, door ? DOOR_HEIGHT : 0, DADO, back, m.marble);
    archPanel(s, c, NICHE.half, DADO, NICHE.spring, NICHE.rise, back, m.blue);
    if (i > 0 && i < BAYS - 1) {
      archPanel(s, c, 0.84, 5.45, 7.1, 0.98, back + 0.02, m.white);
      archPanel(s, c, 0.7, 5.6, 7.1, 0.82, back + 0.04, m.glass);
    }
    if (door) {
      for (const x of [a, b]) face(s, [[x, 0, INNER], [x, 0, z], [x, DOOR_HEIGHT, z], [x, DOOR_HEIGHT, INNER]], m.marble);
      face(s, [[a, DOOR_HEIGHT, INNER], [b, DOOR_HEIGHT, INNER], [b, DOOR_HEIGHT, z], [a, DOOR_HEIGHT, z]], m.gilt);
      openable(s, m, `rock-${hasDoor}`, c, back - 0.12, NICHE.half, DOOR_HEIGHT - 0.08);
    }
    from = b;
  }
  s.box(0, DADO, z + 0.03, SIDE, 0.16, 0.1, m.white);
  // Where the building carries writing: a band of eight-pointed stars instead.
  panel(s, -half, half, band, WALL, z, m.deepBlue);
  const stars = 27;
  for (let i = 0; i < stars; i++) star(s, ((i + 0.5) / stars - 0.5) * SIDE, (band + WALL) / 2, z + 0.02, i % 2 ? 0.14 : 0.26, m.white);
  s.box(0, WALL + 0.09, z + 0.06, SIDE + 0.1, 0.18, 0.3, m.white);
  const top = WALL + PARAPET;
  panel(s, -half, half, WALL, top, z, m.tileFine);
  const arches = 13;
  for (let i = 0; i < arches; i++) {
    const c = ((i + 0.5) / arches - 0.5) * SIDE;
    archPanel(s, c, 0.56, WALL + 0.35, top - 1, 0.6, z + 0.02, m.white, { segments: 8 });
    archPanel(s, c, 0.46, WALL + 0.45, top - 1, 0.5, z + 0.035, i % 2 ? m.blue : m.deepBlue, { segments: 8 });
  }
  const behind = OUTER - 0.6;
  panel(s, -behind * HALF_TURN, behind * HALF_TURN, WALL, top, behind, m.ashlar);
  s.box(0, top + 0.07, z - 0.3, SIDE + 0.05, 0.14, 0.76, m.white);
}

/** A porch: a vault on columns in front of a door. The southern one is wider, with eight columns. */
function porch(s, m, wide) {
  const front = OUTER + 2.7;
  const height = 6.2;
  const spring = 4.2;
  archWall(s, {
    from: -2.35, to: 2.35, openings: [{ a: -1.55, b: 1.55 }], spring, rise: 1.55, top: height, floor: spring,
    front, back: front - 0.5, material: m.veined, soffit: m.white,
  });
  voussoirs(s, 0, 1.55, spring, 1.55, 0.3, front + 0.02, m.light, m.rose);
  // The vault runs back to the wall.
  archWall(s, { from: -1.55, to: 1.55, openings: [{ a: -1.55, b: 1.55 }], spring, rise: 1.55, top: height - 0.1, front: front - 0.5, back: OUTER, material: m.veined, soffit: m.white });
  for (const side of [-1, 1]) {
    s.box(side * 1.95, (spring + height) / 2, OUTER + 1.1, 0.8, height - spring, 2.2, m.veined);
    for (const z of [front - 0.3, OUTER + 0.4]) {
      column(s, side * 1.95, z, 0, spring, 0.2, m.marble, m.white, 8);
      s.circle(side * 1.95, z, 0.32, -1, spring);
    }
    if (wide) {
      s.box(side * 4.1, spring + 0.25, OUTER + 1.4, 3.5, 0.5, 2.6, m.veined);
      s.box(side * 4.1, spring + 0.56, OUTER + 1.4, 3.7, 0.12, 2.8, m.white);
      for (const x of [3.7, 5.55]) {
        column(s, side * x, front - 0.3, 0, spring, 0.2, m.marble, m.white, 8);
        s.circle(side * x, front - 0.3, 0.32, -1, spring);
      }
    }
  }
  s.box(0, height + 0.07, OUTER + 1.35, 4.95, 0.14, 2.9, m.white);
}

/** Roof, drum, dome and finial, drawn at every distance. */
function crown(s, m) {
  ring(s, [[WALL + 1.5, (a) => octagonAt(OUTER - 0.6, a)], [12.5, 17], [DRUM.foot, DRUM.radius]], m.lead);
  const { radius, foot, top } = DRUM;
  turned(s, 0, 0, 0, [[foot, radius], [foot + 0.9, radius]], m.blue, 64);
  turned(s, 0, 0, 0, [[foot + 0.9, radius], [top - 1.1, radius]], m.tile, 64);
  turned(s, 0, 0, 0, [[top - 1.1, radius + 0.03], [top - 0.25, radius + 0.03]], m.deepBlue, 64);
  turned(s, 0, 0, 0, [[top - 0.25, radius + 0.03], [top - 0.2, radius + 0.35], [top + 0.05, radius + 0.35], [top + 0.05, 11.8]], m.white, 64);
  const bend = around(radius);
  const round = Math.PI * 2 * radius;
  for (let i = 0; i < 56; i++) star(s, (round * i) / 56, top - 0.67, 0.06, i % 2 ? 0.16 : 0.32, m.white, bend);
  for (let i = 0; i < 16; i++) {
    const x = (round * (i + 0.5)) / 16;
    const options = { map: bend, segments: 8 };
    archPanel(s, x, 0.98, foot + 1.25, top - 2.5, 1.1, 0.03, m.white, options);
    archPanel(s, x, 0.82, foot + 1.4, top - 2.5, 0.92, 0.05, m.glass, options);
  }
  // Four shallow buttresses between the windows.
  for (let i = 0; i < 4; i++) {
    s.at(0, 0, 0, Math.PI / 4 + (i * Math.PI) / 2, () => {
      const y = (foot + top - 1.2) / 2;
      s.box(0, y, radius + 0.05, 1.5, top - 1.2 - foot, 0.7, m.tile);
      s.box(0, top - 1.12, radius + 0.08, 1.7, 0.16, 0.85, m.white);
    });
  }
  turned(s, 0, 0, 0, DOME_OUTLINE, m.gold, 72, true);
  finial(s, m.gilt, DOME_OUTLINE.at(-1)[0] - 0.05, DOME_TOP);
}

/** Globes under a crescent that opens upwards. */
export function finial(s, material, bottom, top) {
  const h = top - bottom;
  turned(s, 0, bottom, 0, [[0, h * 0.2], [h * 0.06, h * 0.13], [h * 0.12, h * 0.035], [h * 0.62, h * 0.022]], material, 10);
  s.sphere(0, bottom + h * 0.24, 0, h * 0.1, h * 0.085, h * 0.1, material, 10, 6);
  s.sphere(0, bottom + h * 0.45, 0, h * 0.07, h * 0.06, h * 0.07, material, 10, 6);
  const centre = bottom + h * 0.8;
  const radius = h * 0.17;
  s.grid(20, 5, (u, v) => {
    const a = (u - 0.5) * Math.PI * 1.72;
    const b = v * Math.PI * 2;
    const thick = h * 0.034 * Math.cos((u - 0.5) * Math.PI * 0.96) + 0.004;
    const r = radius + thick * Math.cos(b);
    return { p: [Math.sin(a) * r, centre - Math.cos(a) * r, thick * Math.sin(b)] };
  }, material);
}

/** What stands in the visitor's way. */
function obstacles(s, k) {
  const half = SIDE / 2;
  const z = OUTER - THICKNESS / 2;
  if (k % 2) {
    s.rect(0, z, SIDE, THICKNESS, -1, 12);
    return;
  }
  const width = half - NICHE.half;
  for (const side of [-1, 1]) s.rect(side * (NICHE.half + width / 2), z, width, THICKNESS, -1, 12);
}

/** Sixteen arches in the round, on four piers and twelve columns, below the mosaics and the dome. */
function innerCircle(s, m) {
  const mean = DOME_RADIUS + 0.5;
  const bend = around(mean);
  const bay = (Math.PI * 2 * mean) / 16;
  const isPier = (i) => i % 4 === 2;
  const edge = (i) => (isPier(((i % 16) + 16) % 16) ? 1.2 : 0.42);
  const spring = 5.4;
  const rise = 1.72;
  const openings = Array.from({ length: 16 }, (_, i) => ({ a: bay * i + edge(i), b: bay * (i + 1) - edge(i + 1) }));
  archWall(s, { from: 0.42, to: 16 * bay + 0.42, openings: [{ a: 0.42, b: openings[0].b }, ...openings.slice(1)], spring, rise, top: 8.4, front: 0.5, back: -0.5, material: m.veined, soffit: m.light, map: bend, segments: 8 });
  for (const { a, b } of openings) {
    for (const z of [0.52, -0.52]) voussoirs(s, (a + b) / 2, (b - a) / 2, spring, rise, 0.38, z, m.white, m.glass, { map: bend, segments: 8 });
  }
  for (let i = 0; i < 16; i++) {
    if (isPier(i)) continue;
    const [x, , z] = bend(bay * i, 0, 0);
    column(s, x, z, 0, spring, 0.32, i % 2 ? m.marble : m.rose, m.gilt, 10);
  }
  // Mosaics, windows and the inside of the dome.
  const r = DOME_RADIUS;
  turned(s, 0, 0, 0, [[8.4, r], [8.5, r - 0.12], [9, r - 0.12], [9.1, r]], m.gilt, 48);
  turned(s, 0, 0, 0, [[9.1, r], [13.6, r]], m.mosaicGreen, 48);
  turned(s, 0, 0, 0, [[13.6, r], [18.4, r]], m.mosaic, 48);
  turned(s, 0, 0, 0, [[18.4, r], [18.5, r - 0.15], [19, r - 0.15], [19.1, r]], m.gilt, 48);
  const inside = around(r);
  const round = Math.PI * 2 * r;
  for (let i = 0; i < 48; i++) star(s, (round * i) / 48, 11.3, -0.03, i % 2 ? 0.26 : 0.5, m.gilt, inside);
  for (let i = 0; i < 16; i++) {
    const x = (round * (i + 0.5)) / 16;
    archPanel(s, x, 0.9, 14.6, 16.5, 1, -0.03, m.gilt, { map: inside });
    archPanel(s, x, 0.72, 14.8, 16.5, 0.8, -0.06, m.daylight, { map: inside });
  }
  const vault = Array.from({ length: 13 }, (_, i) => {
    const a = (i / 12) * (Math.PI / 2) * 0.99;
    return [19.1 + 11.4 * Math.sin(a), r * Math.cos(a) ** 0.95];
  });
  turned(s, 0, 0, 0, vault, m.crimson, 48, true);
  for (let row = 1; row < 8; row++) {
    const a = (row / 8.6) * (Math.PI / 2);
    const y = 19.1 + 11.4 * Math.sin(a) - 0.12;
    const radius = r * Math.cos(a) ** 0.95 - 0.1;
    const lean = Math.sin(a) * 0.9;
    for (let i = 0; i < 32; i++) {
      const size = (0.55 * radius) / r + 0.05;
      star(s, (2 * Math.PI * radius * (i + (row % 2) / 2)) / 32, 0, 0, size, m.gilt, (x, up) => {
        const angle = x / radius;
        const out = radius - up * lean;
        return [Math.sin(angle) * out, y + up * Math.cos(lean), Math.cos(angle) * out];
      });
    }
  }
}

/** One side of the octagon of arches between the outer wall and the circle. */
function innerOctagonSide(s, m) {
  const half = OCTAGON * HALF_TURN;
  const pier = 1.1;
  const post = 0.8;
  const span = (half * 2 - pier * 2 - post * 2) / 3;
  const openings = [-1, 0, 1].map((i) => ({ a: i * (span + post) - span / 2, b: i * (span + post) + span / 2 }));
  const spring = 5;
  const depth = 0.42;
  s.at(0, 0, 0, 0, () => {
    archWall(s, { from: -half, to: half, openings, spring, rise: span / 2, top: CEILING, front: OCTAGON + depth, back: OCTAGON - depth, material: m.mosaicGreen, soffit: m.mosaic, segments: 8 });
    for (const z of [OCTAGON + depth + 0.02, OCTAGON - depth - 0.02]) {
      for (const { a, b } of openings) voussoirs(s, (a + b) / 2, span / 2, spring, span / 2, 0.26, z, m.gilt, m.mosaic, { segments: 8 });
      for (const side of [-1, 1]) panel(s, side * half, side * (half - pier), 0, 4.6, z, m.veined);
      for (let i = 0; i < 15; i++) star(s, ((i + 0.5) / 15 - 0.5) * half * 2, CEILING - 0.5, z, i % 2 ? 0.16 : 0.3, m.gilt);
    }
    // The gilded tie beam above the capitals.
    s.box(0, spring + 0.14, OCTAGON, half * 2 - pier * 2, 0.28, 0.62, m.gilt);
    for (const side of [-1, 1]) {
      const x = side * (span / 2 + post / 2);
      column(s, x, OCTAGON, 0, spring, 0.31, side < 0 ? m.marble : m.rose, m.gilt, 10);
      s.circle(x, OCTAGON, 0.45, -1, 5);
      s.rect(side * (half - pier / 2), OCTAGON, pier, depth * 2, -1, 5);
    }
  });
}

/** The inside face of one outer wall. */
function innerSide(s, m, hasDoor) {
  const half = INNER * HALF_TURN;
  const z = INNER - 0.01;
  const gap = hasDoor ? NICHE.half : 0;
  for (const side of [-1, 1]) panel(s, side * gap, side * half, 0, DADO, z, m.veined);
  if (hasDoor) panel(s, -gap, gap, DOOR_HEIGHT, DADO, z, m.veined);
  panel(s, -half, half, DADO, CEILING, z, m.light);
  s.box(0, DADO, z - 0.04, half * 2, 0.22, 0.1, m.gilt);
  for (let i = 1; i < BAYS - 1; i++) {
    const c = bayCentre(i);
    archPanel(s, c, 0.86, 5.5, 7.1, 1, z - 0.02, m.gilt);
    archPanel(s, c, 0.7, 5.65, 7.1, 0.82, z - 0.04, m.daylight);
  }
}

/**
 * The bare rock inside its low enclosure: highest in the north-west, lower towards the south-east,
 * where the stairs to the cave cut into it and the shaft of the cave comes out.
 */
function theRock(s, m) {
  const swell = (a) => 1 + 0.07 * Math.sin(3 * a + 0.6) + 0.05 * Math.sin(5 * a + 2) + 0.03 * Math.sin(9 * a);
  const [hx, hz] = [Math.sin(CAVE.turn) * CAVE.middle, Math.cos(CAVE.turn) * CAVE.middle];
  /** 0 in the middle of the rock, 1 at its edge. */
  const reach = (x, z) => Math.hypot(x / 6.1, z / 8.1) / swell(Math.atan2(x / 6.1, z / 8.1));
  const height = (x, z) => {
    const e = Math.min(1, reach(x, z));
    return (1.62 - 0.05 * x - 0.055 * z) * (1 - e ** 5) + 0.13 * Math.sin(1.1 * x + 0.7) * Math.sin(0.9 * z) * (1 - e);
  };
  // Lines run out from the shaft, more of them beside the cut of the stairs.
  const cut = Math.atan2(NOTCH.half, NOTCH.from - CAVE.middle);
  const lines = [-cut + 1e-4, -cut / 2, 0, cut / 2, cut - 1e-4];
  for (let i = 0; i <= 48; i++) lines.push(cut + 1e-4 + ((Math.PI * 2 - cut * 2 - 2e-4) * i) / 48);
  const edge = lines.map((a) => {
    if (Math.abs(a) < cut) return (NOTCH.from - CAVE.middle) / Math.cos(a);
    let [near, far] = [0, 14];
    for (let i = 0; i < 24; i++) {
      const r = (near + far) / 2;
      if (reach(hx + Math.sin(a + CAVE.turn) * r, hz + Math.cos(a + CAVE.turn) * r) < 1) near = r;
      else far = r;
    }
    return near;
  });
  const rows = 9;
  s.grid(lines.length - 1, rows, (u, v, i, j) => {
    const a = lines[i] + CAVE.turn;
    const r = CAVE.shaft + (edge[i] - CAVE.shaft) * Math.min(1, j / (rows - 1));
    const [x, z] = [hx + Math.sin(a) * r, hz + Math.cos(a) * r];
    const y = j === rows ? CAVE.ceiling - 0.02 : Math.max(-0.05, height(x, z));
    return { p: [x, y, z], uv: [(x + Math.sin(a) * (1.6 - y)) / m.rock.su, (z + Math.cos(a) * (1.6 - y)) / m.rock.sv] };
  }, m.rock);
  // The enclosure, open where the stairs begin.
  const radius = 9.6;
  const count = 64;
  const gate = (1.05 / radius) * 1.02;
  const step = (Math.PI * 2 - gate * 2) / count;
  for (let i = 0; i <= count; i++) {
    const a = CAVE.turn + gate + i * step;
    s.box(Math.sin(a) * radius, 0.62, Math.cos(a) * radius, 0.09, 1.05, 0.09, m.timber, a);
    if (i === count) break;
    const mid = a + step / 2;
    for (const [y, thick] of [[0.12, 0.16], [1.15, 0.12]]) s.box(Math.sin(mid) * radius, y, Math.cos(mid) * radius, step * radius + 0.02, thick, thick, m.timber, mid);
  }
  // Around it the visitor stays under the arches, except on the way to the stairs.
  const ring = DOME_RADIUS + 0.45;
  const free = (CAVE.width / 2 + 0.05) / ring;
  const parts = 28;
  const part = (Math.PI * 2 - free * 2) / parts;
  for (let i = 0; i < parts; i++) s.at(0, 0, 0, CAVE.turn + free + (i + 0.5) * part, () => s.rect(0, ring, part * (ring + 0.5), 1, -1, 3, 0, "rock"));
}

/** The room inside the eight walls, for the rows of the carpet. */
const SIDES = Array.from({ length: 8 }, (_, k) => [ROCK.bearing + k * 45, INNER - 0.35]);

function carpet(s, m) {
  ring(s, [[0.02, DOME_RADIUS + 0.9], [0.02, (a) => octagonAt(INNER, a)]], m.carpet);
}

function lamps(s, m) {
  for (let i = 0; i < 16; i++) {
    const a = ((i + 0.5) / 16) * Math.PI * 2;
    const r = i % 2 ? 20.8 : 14.2;
    const [x, z] = [Math.sin(a) * r, Math.cos(a) * r];
    s.box(x, 7.6, z, 0.025, 3.2, 0.025, m.gilt);
    turned(s, x, 5.55, z, [[0, 0.05], [0.12, 0.17], [0.34, 0.12], [0.46, 0.2]], m.glow, 8);
    s.lamp(x, 5.8, z, 1.5, 9);
  }
}

export function buildDomeOfTheRock(s, m) {
  const heading = facing(ROCK.bearing);
  s.at(ROCK.east, FLOOR, -ROCK.north, heading, () => {
    crown(s, m);
    for (let k = 0; k < 8; k++) {
      s.at(0, 0, 0, (-k * Math.PI) / 4, () => {
        outerSide(s, m, ["south", null, "west", null, "north", null, "east", null][k]);
        if (k % 2 === 0) porch(s, m, k === 0);
        obstacles(s, k);
      });
    }
    s.near("dome-of-the-rock", () => {
      innerCircle(s, m);
      theRock(s, m);
      carpet(s, m);
      ring(s, [[CEILING, DOME_RADIUS + 0.5], [CEILING, (a) => octagonAt(OCTAGON, a)]], m.crimson);
      ring(s, [[CEILING, (a) => octagonAt(OCTAGON, a)], [CEILING, (a) => octagonAt(INNER, a)]], m.timber);
      lamps(s, m);
      for (let k = 0; k < 8; k++) {
        s.at(0, 0, 0, (-k * Math.PI) / 4, () => {
          innerSide(s, m, k % 2 === 0);
          innerOctagonSide(s, m);
        });
      }
    });
    buildCave(s, m);
    // Finer work, one group for each side so that a phone loads only the side in front of it.
    for (let k = 0; k < 8; k++) {
      s.at(0, 0, 0, (-k * Math.PI) / 4, () => s.near(`dome-of-the-rock-${k}`, () => s.detail(1, () => sideDetail(s, m, k % 2 === 0))));
    }
  });
  s.near("dome-of-the-rock", () => s.at(ROCK.east, FLOOR, -ROCK.north, 0, () => prayerRows(s, m.carpetLine, SIDES, DOME_RADIUS + 1.1)));
  caveCarpet(s, m);
  s.zones.push({ id: "cave", x0: ROCK.east - 9, x1: ROCK.east + 9, z0: -ROCK.north - 9, z1: -ROCK.north + 9, lo: 0, hi: FLOOR - 1, shade: 1 });
  // Darker than the courtyard: the engine opens the eye a little here.
  s.zones.push({ id: "dome-of-the-rock", x0: ROCK.east - 17, x1: ROCK.east + 17, z0: -ROCK.north - 17, z1: -ROCK.north + 17, lo: FLOOR - 1, hi: FLOOR + 5, shade: 0.8 });
}

/** Window lattices of eight-pointed stars and frames around the marble panels. */
function sideDetail(s, m, hasDoor) {
  const back = OUTER - NICHE.depth;
  for (let i = 0; i < BAYS; i++) {
    const c = bayCentre(i);
    if (i > 0 && i < BAYS - 1) {
      for (let row = 0; row < 5; row++) {
        for (let k = -1; k <= 1; k++) star(s, c + k * 0.42, 5.86 + row * 0.42, back + 0.06, 0.2, m.white);
      }
      star(s, c, 7.7 + 0.1, back + 0.06, 0.13, m.white);
    }
    if (hasDoor && i === (BAYS - 1) / 2) continue;
    for (const [y, h] of [[0.5, 1.1], [1.9, 2.9]]) {
      for (const x of [-0.8, 0.8]) s.box(c + x, y + h / 2, back + 0.02, 0.07, h, 0.05, m.rose);
      for (const e of [y, y + h]) s.box(c, e, back + 0.02, 1.67, 0.07, 0.05, m.rose);
    }
    star(s, c, 3.35, back + 0.02, 0.5, m.rose);
  }
}
