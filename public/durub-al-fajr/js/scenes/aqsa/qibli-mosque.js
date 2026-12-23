// The Qibli mosque (the congregational mosque of al-Aqsa) at the south of the compound.
//
// From sources: 80 m long, 55 m wide, seven aisles (WAFA; Madain Project); 11 doors: 7 in the north
// behind a porch of seven arches, 1 in the east, 2 in the west, 1 in the south (Al Jazeera
// encyclopedia; Arabic Wikipedia; WAFA); the nave twice as wide as the other aisles, a dome with lead sheeting in front of
// the mihrab, 45 columns (Wikipedia); 53 columns and 49 square piers in WAFA. Outline, axis of
// 170.3 degrees, place and width of the dome (14.6 m), 20 m to the roof and 35 m to the top of the
// dome: OpenStreetMap.
//
// ESTIMATED, no published figure was found: where each column stands (here 42 large columns, 20 square piers
// and 4 piers under the dome, an even layout that lands close to the 45 of the sources), heights of
// the aisles (9 m), nave (15 m), columns and porch, size of doors and windows, the height of the
// side buildings (7 m), how far along the long walls the three side doors stand (no source gives it:
// they are where the courtyard reaches the wall), the minbar and the ornament of the mihrab.
//
// Decisions for this scene: building and mihrab keep their real axis; the carpet rows face the
// Kaaba (carpet.js). The southern door is drawn closed: it would lead out of the compound. Bands that carry writing in reality hold eight-pointed stars, no text.
import { QIBLI } from "../settings.js";
import { prayerRows } from "./carpet.js";
import { finial } from "./dome-of-the-rock.js";
import { openable, shut } from "./doors.js";
import { archPanel, archWall, around, column, face, facing, panel, star, turned, voussoirs } from "./shapes.js";

const { half: HALF, depth: DEPTH, aisle: AISLE, dome: DOME, ceiling: CEILING, nave: NAVE, crossing: CROSSING } = QIBLI;
const PORCH = 6; // depth of the porch
const HALL = 7.5; // where the prayer hall begins
const QIBLA_WALL = DEPTH - 2.5; // leaves room for the mihrab in front of the compound wall
const INSIDE = HALF - 1.5; // axis to the inner face of the side walls
/** The carpeted room, for the sound of the steps. */
export const ROOM = { porch: PORCH, from: HALL, half: INSIDE };
const EAVES = 11;
const NAVE_EAVES = 16.4;
const RIDGE = 19.6;
const DRUM = { radius: 7.3, foot: 20, top: 24.4 };
const DOME_FROM = DOME - AISLE;
const DOME_TO = DOME + AISLE;

/** Across the front: the nave and three aisles on either side. */
const BAYS = [-3, -2, -1, 0, 1, 2, 3].map((i) => {
  const from = i === 0 ? -AISLE : i > 0 ? AISLE * i : AISLE * (i - 1);
  const to = i === 0 ? AISLE : from + AISLE;
  const outer = { from: i === -3 ? -HALF : from, to: i === 3 ? HALF : to };
  return { i, centre: (from + to) / 2, ...outer };
});
const SIDE_BAYS = 11;
const PITCH = (QIBLA_WALL - HALL) / SIDE_BAYS;

/** The seven northern doors: middle, half width, height to the spring of the arch. */
export const NORTH_DOORS = BAYS.map(({ i, centre }) => ({ x: centre, half: i ? 1.3 : 2, spring: i ? 3.4 : 4 }));
/** The doors of the long walls, in the middle of a bay so that no pier stands behind them. */
export const SIDE_DOORS = [
  { side: "east", x: 1, z: HALL + 3.5 * PITCH },
  { side: "west", x: -1, z: HALL + 1.5 * PITCH },
  { side: "west", x: -1, z: HALL + 6.5 * PITCH },
];
const SIDE_DOOR = { half: 1.2, spring: 2.6, rise: 1.2 };
/** The niche of the mihrab: half its width, and how far it goes into the wall. */
export const MIHRAB = { half: 1.3, deep: 1.25 };
const SOUTH_DOOR = 16.4; // west of the mihrab

/** Columns and piers, [x, z]; also read by the tests. */
export const NAVE_COLUMNS = [];
export const AISLE_COLUMNS = [];
export const DOME_COLUMNS = [];
export const PIERS = [];
const NAVE_BAYS = 8;
const NAVE_PITCH = (DOME_FROM - HALL) / NAVE_BAYS;
for (const side of [-1, 1]) {
  for (let i = 1; i < NAVE_BAYS; i++) NAVE_COLUMNS.push([side * AISLE, HALL + i * NAVE_PITCH]);
  for (let i = 1; i < SIDE_BAYS; i++) {
    AISLE_COLUMNS.push([side * AISLE * 2, HALL + i * PITCH]);
    PIERS.push([side * AISLE * 3, HALL + i * PITCH]);
  }
  for (const [z, turn] of [[DOME_FROM, 1], [DOME_TO, -1]]) {
    DOME_COLUMNS.push([side * (AISLE - 1.85), z], [side * AISLE, z + turn * 1.85]);
  }
}

/** Turns x to run along the building; z then points west. */
const alongside = (s, x, build) => s.at(x, 0, 0, -Math.PI / 2, build);

/** Even openings between supports of this width. */
const openingsOf = (from, pitch, count, support) =>
  Array.from({ length: count }, (_, i) => ({ a: from + i * pitch + support / 2, b: from + (i + 1) * pitch - support / 2 }));

/**
 * What makes a doorway plain to see, drawn facing z: a marble frame standing out of the wall, a
 * raised threshold strip, a glazed fan over a transom, and two leaves that open and close.
 * z: outer face of the wall; into: towards the room, 1 or -1; closed: the leaves are shut for good.
 */
function doorway(s, m, id, { x, half, spring, rise }, z, into, deep, closed = false) {
  const out = z - into * 0.14;
  for (const side of [-1, 1]) {
    s.box(x + side * (half + 0.17), spring / 2, z - into * 0.05, 0.34, spring, 0.34, m.marble);
    s.box(x + side * (half + 0.17), spring + 0.07, z - into * 0.07, 0.44, 0.16, 0.42, m.light);
    s.box(x + side * (half + 0.17), 0.2, z - into * 0.07, 0.44, 0.4, 0.42, m.light);
  }
  voussoirs(s, x, half, spring, rise, 0.36, out, m.light, m.rose, { segments: 10 });
  s.box(x, 0.025, z + into * (deep / 2 - 0.1), half * 2 + 0.7, 0.05, deep + 0.5, m.marble);
  const inside = z + into * (closed ? 0.12 : deep * 0.35);
  // The fan: glass behind ribs that spread like rays.
  archPanel(s, x, half, spring, spring + 0.01, rise, inside, m.glass, { segments: 10 });
  s.box(x, spring, inside, half * 2, 0.16, 0.16, m.timber);
  for (let k = 1; k < 6; k++) {
    const a = (k / 6) * Math.PI;
    const tip = [x - Math.cos(a) * half * 0.97, spring + Math.sin(a) * rise * 0.97];
    const [dx, dy] = [Math.sin(a) * 0.035, Math.cos(a) * 0.035];
    face(s, [[x - dx, spring - dy, inside - into * 0.03], [x + dx, spring + dy, inside - into * 0.03], [tip[0] + dx, tip[1] + dy, inside - into * 0.03], [tip[0] - dx, tip[1] - dy, inside - into * 0.03]], m.gilt);
  }
  const height = spring - 0.13;
  if (closed) shut(s, m, x, z + into * 0.1, half, height);
  else openable(s, m, id, x, inside, half, height);
}

function front(s, m) {
  for (const { i, centre, from, to } of BAYS) {
    const main = i === 0;
    const half = main ? 2.9 : 2.2;
    const spring = main ? 5.2 : 4.5;
    const rise = main ? 3.5 : 2.6;
    const top = main ? 13.6 : 10.2;
    archWall(s, { from, to, openings: [{ a: centre - half, b: centre + half }], spring, rise, top, front: 0, back: 1.2, material: m.honey, soffit: m.light });
    voussoirs(s, centre, half, spring, rise, 0.38, -0.02, m.light, m.rose);
    voussoirs(s, centre, half + 0.5, spring, rise + 0.5, 0.22, -0.03, m.light, m.light);
    for (const side of [-1, 1]) column(s, centre + side * (half + 0.28), -0.1, 0, spring, 0.17, m.marble, m.light, 8);
    s.box((from + to) / 2, top + 0.08, 0.5, to - from + 0.1, 0.16, 1.5, m.coping);
    const merlons = Math.round((to - from) / 1.5);
    for (let k = 0; k < merlons; k++) s.box(from + ((k + 0.5) * (to - from)) / merlons, top + 0.56, 0.35, 0.8, 0.8, 0.45, m.honey);
    if (main) {
      // A blind gallery over the main arch, and the step of the raised middle.
      for (let k = -3; k <= 3; k++) {
        archPanel(s, k * 1.35, 0.5, 10.2, 11.7, 0.6, -0.03, m.light, { segments: 8 });
        archPanel(s, k * 1.35, 0.38, 10.35, 11.7, 0.46, -0.05, m.glass, { segments: 8 });
      }
      for (const x of [from, to]) face(s, [[x, 10.2, 0], [x, 10.2, 1.2], [x, top, 1.2], [x, top, 0]], m.honey);
    } else archPanel(s, centre, 0.42, 7.9, 8.8, 0.5, -0.03, m.glass, { segments: 8 });
    // The doors at the back of the porch.
    const { half: width, spring: height } = NORTH_DOORS[i + 3];
    archWall(s, { from, to, openings: [{ a: centre - width, b: centre + width }], spring: height, rise: width, top: main ? NAVE : EAVES, front: PORCH, back: HALL, material: m.honey, soffit: m.light, segments: 10 });
    doorway(s, m, `qibli-north-${i + 4}`, { x: centre, half: width, spring: height, rise: width }, PORCH, 1, HALL - PORCH);
    for (const side of [-1, 1]) {
      for (const [z, depth, open] of [[0.6, 1.2, half], [(PORCH + HALL) / 2, HALL - PORCH, width]]) {
        const [a, b] = side < 0 ? [from, centre - open] : [centre + open, to];
        s.rect((a + b) / 2, z, b - a, depth, -1, 9);
      }
    }
  }
  face(s, [[-HALF, 0.015, 0], [HALF, 0.015, 0], [HALF, 0.015, HALL], [-HALF, 0.015, HALL]], m.slabs);
  face(s, [[-HALF, CEILING, 1], [HALF, CEILING, 1], [HALF, CEILING, PORCH], [-HALF, CEILING, PORCH]], m.light);
  face(s, [[-HALF, 10, 1], [HALF, 10, 1], [HALF, 10, PORCH], [-HALF, 10, PORCH]], m.lead);
}

/** The parts of a long wall between its doors, [from, to] in depth. */
const wallParts = (side) => {
  const doors = SIDE_DOORS.filter((door) => door.x === side);
  const ends = [0, ...doors.flatMap(({ z }) => [z - SIDE_DOOR.half, z + SIDE_DOOR.half]), DEPTH];
  return Array.from({ length: doors.length + 1 }, (_, i) => [ends[i * 2], ends[i * 2 + 1]]);
};
const sideOpenings = (side, at) =>
  SIDE_DOORS.filter((door) => door.x === side)
    .map(({ z }) => ({ a: at(z) - SIDE_DOOR.half, b: at(z) + SIDE_DOOR.half }))
    .sort((p, q) => p.a - q.a);

/** The long walls, east and west, with one window to each bay. */
function longWalls(s, m) {
  for (const side of [-1, 1]) {
    s.at(0, 0, 0, (side * Math.PI) / 2, () => {
      const at = (z) => -side * z;
      const [from, to] = [at(0), at(DEPTH)].sort((a, b) => a - b);
      archWall(s, { from, to, openings: sideOpenings(side, at), ...SIDE_DOOR, top: EAVES, front: HALF, back: HALF - 0.75, material: m.honey, soffit: m.light, segments: 10 });
      for (const [i, door] of SIDE_DOORS.entries()) if (door.x === side) doorway(s, m, `qibli-${door.side}-${i + 1}`, { x: at(door.z), ...SIDE_DOOR }, HALF, -1, 1.5);
      s.box(at(DEPTH / 2), EAVES + 0.1, HALF - 0.4, DEPTH, 0.2, 1.1, m.coping);
      for (let i = 0; i < SIDE_BAYS; i++) {
        const x = at(HALL + (i + 0.5) * PITCH);
        archPanel(s, x, 1.05, 4.4, 6.9, 1.2, HALF + 0.03, m.light, { segments: 8 });
        archPanel(s, x, 0.85, 4.6, 6.9, 1, HALF + 0.05, m.glass, { segments: 8 });
      }
      // A blind arch at the end of the porch.
      archPanel(s, at(3.6), 1.4, 0, 3.6, 1.5, HALF + 0.03, m.light, { segments: 8 });
    });
    for (const [from, to] of wallParts(side)) s.rect(side * (HALF - 0.75), (from + to) / 2, 1.5, to - from, -1, 9);
  }
  panel(s, -HALF, HALF, -0.5, EAVES, DEPTH, m.honey);
  // From the wall of the mihrab, with its frames and columns, to the outer wall.
  const near = QIBLA_WALL - 0.2;
  const end = DEPTH + 0.3;
  const { half, deep } = MIHRAB;
  for (const side of [-1, 1]) s.rect((side * (half + HALF)) / 2, (near + end) / 2, HALF - half, end - near, -1, 9);
  // The mihrab can be entered: its curved wall in short straight pieces, standing behind what is drawn.
  const parts = 10;
  const at = (i) => [Math.sin((i / parts - 0.5) * Math.PI) * half, QIBLA_WALL + Math.cos((i / parts - 0.5) * Math.PI) * deep];
  for (let i = 0; i < parts; i++) {
    const [[ax, az], [bx, bz]] = [at(i), at(i + 1)];
    const [dx, dz] = [bx - ax, bz - az];
    const length = Math.hypot(dx, dz);
    s.rect((ax + bx) / 2 - (dz / length) * 0.2, (az + bz) / 2 + (dx / length) * 0.2, length + 0.1, 0.4, -1, 9, Math.atan2(-dz, dx));
  }
}

function roofs(s, m) {
  const step = AISLE + 0.4;
  const low = EAVES + 0.1;
  const high = EAVES + 1.2;
  for (const side of [-1, 1]) {
    face(s, [[side * HALF, low, PORCH], [side * step, high, PORCH], [side * step, high, DEPTH], [side * HALF, low, DEPTH]], m.lead);
    face(s, [[side * HALF, 9.9, PORCH], [side * step, 9.9, PORCH], [side * step, high, PORCH], [side * HALF, low, PORCH]], m.honey);
    // The nave stands above the aisles, with its own windows.
    s.at(0, 0, 0, (side * Math.PI) / 2, () => {
      const at = (z) => -side * z;
      panel(s, at(PORCH), at(DEPTH), high - 0.4, NAVE_EAVES, step, m.honey);
      for (let i = 0; i < NAVE_BAYS; i++) {
        const x = at(HALL + (i + 0.5) * NAVE_PITCH);
        archPanel(s, x, 0.95, 12.9, 14.6, 1, step + 0.03, m.light, { segments: 8 });
        archPanel(s, x, 0.76, 13.05, 14.6, 0.82, step + 0.05, m.glass, { segments: 8 });
      }
    });
    face(s, [[side * (step + 0.35), NAVE_EAVES - 0.1, PORCH - 0.4], [0, RIDGE, PORCH - 0.4], [0, RIDGE, DOME_FROM], [side * (step + 0.35), NAVE_EAVES - 0.1, DOME_FROM]], m.lead);
  }
  panel(s, -step, step, 9.9, NAVE_EAVES, PORCH, m.honey);
  face(s, [[-step, NAVE_EAVES, PORCH], [step, NAVE_EAVES, PORCH], [0, RIDGE - 0.1, PORCH]], m.honey);
  for (const x of [-2.2, 0, 2.2]) {
    archPanel(s, x, 0.75, 14.75, 15.6 + (x ? 0 : 0.7), 0.85, PORCH - 0.03, m.light, { segments: 8 });
    archPanel(s, x, 0.58, 14.9, 15.6 + (x ? 0 : 0.7), 0.68, PORCH - 0.05, m.glass, { segments: 8 });
  }
  // Behind the dome.
  face(s, [[-step, NAVE_EAVES, DOME_TO], [step, NAVE_EAVES, DOME_TO], [step, NAVE_EAVES, DEPTH], [-step, NAVE_EAVES, DEPTH]], m.lead);
  panel(s, -step, step, EAVES, NAVE_EAVES, DEPTH, m.honey);
}

/** The lead dome over its drum. */
function dome(s, m) {
  const block = DRUM.radius + 0.35;
  s.at(0, 0, DOME, 0, () => {
    for (let k = 0; k < 4; k++) s.at(0, 0, 0, (k * Math.PI) / 2, () => panel(s, -block, block, EAVES, DRUM.foot, block, m.honey));
    // The flat corners between the square and the drum; open in the middle for the dome.
    s.grid(48, 1, (u, v) => {
      const a = u * Math.PI * 2;
      const d = v ? 7 : (block + 0.15) / Math.max(Math.abs(Math.sin(a)), Math.abs(Math.cos(a)));
      return { p: [Math.sin(a) * d, DRUM.foot + 0.05, Math.cos(a) * d], uv: [Math.sin(a) * d, Math.cos(a) * d] };
    }, m.coping);
    const { radius, foot, top } = DRUM;
    turned(s, 0, 0, 0, [[foot, radius], [top - 0.4, radius]], m.honey, 48);
    turned(s, 0, 0, 0, [[top - 0.4, radius], [top - 0.35, radius + 0.3], [top, radius + 0.3], [top, radius - 0.2]], m.coping, 48);
    const bend = around(radius);
    const round = Math.PI * 2 * radius;
    for (let i = 0; i < 16; i++) {
      const options = { map: bend, segments: 8 };
      archPanel(s, (round * i) / 16, 0.66, foot + 0.9, foot + 2.7, 0.75, 0.03, m.light, options);
      archPanel(s, (round * i) / 16, 0.52, foot + 1.02, foot + 2.7, 0.6, 0.05, m.glass, options);
    }
    const outline = Array.from({ length: 15 }, (_, i) => {
      const a = (i / 14) * (Math.PI / 2) * 0.985;
      return [top + 8.6 * Math.sin(a), (radius + 0.05) * Math.cos(a) ** 0.9];
    });
    turned(s, 0, 0, 0, outline, m.lead, 48, true);
    finial(s, m.gilt, outline.at(-1)[0] - 0.05, 35);
  });
}

/** Rows of arches along the building: nave, aisle columns, aisle piers. */
function arcades(s, m) {
  const shared = { material: m.honey, soffit: m.light, segments: 8 };
  for (const side of [-1, 1]) {
    alongside(s, side * AISLE, () => {
      const openings = openingsOf(HALL, NAVE_PITCH, NAVE_BAYS, 0.9);
      archWall(s, { ...shared, from: HALL, to: DOME_FROM, openings, spring: 5.2, rise: 3.2, top: NAVE, front: 0.4, back: -0.4 });
      archWall(s, { ...shared, from: DOME_TO, to: QIBLA_WALL, openings: [{ a: DOME_TO + 1.1, b: QIBLA_WALL - 0.4 }], spring: 5.2, rise: 1.1, top: NAVE, front: 0.4, back: -0.4 });
      s.rect(DOME_TO + 0.55, 0, 1.1, 0.8, -1, 7);
      const inner = side * 0.42; // z points west, so this is the face towards the nave
      for (const { a, b } of openings) {
        const c = (a + b) / 2;
        voussoirs(s, c, (b - a) / 2, 5.2, 3.2, 0.32, inner, m.white, m.rose, { segments: 8 });
        archPanel(s, c, 0.98, 10.6, 12.9, 1.05, inner, m.gilt, { segments: 8 });
        archPanel(s, c, 0.8, 10.8, 12.9, 0.86, inner * 1.05, m.daylight, { segments: 8 });
      }
      panel(s, HALL, DOME_FROM, 9.2, 10.1, inner, m.mosaicGreen);
      for (let i = 0; i < 48; i++) star(s, HALL + ((i + 0.5) / 48) * (DOME_FROM - HALL), 9.65, inner * 1.05, i % 2 ? 0.17 : 0.32, m.gilt);
      // Tie beams.
      s.box((HALL + DOME_FROM) / 2, 5.32, 0, DOME_FROM - HALL, 0.2, 0.3, m.timber);
    });
    for (const [row, support] of [[2, 0.9], [3, 1.2]]) {
      alongside(s, side * AISLE * row, () => {
        archWall(s, { ...shared, from: HALL, to: QIBLA_WALL, openings: openingsOf(HALL, PITCH, SIDE_BAYS, support), spring: 5, rise: 2.8, top: CEILING, front: 0.4, back: -0.4 });
        s.box((HALL + QIBLA_WALL) / 2, 5.1, 0, QIBLA_WALL - HALL, 0.18, 0.28, m.timber);
      });
    }
  }
  const stand = (points, height, radius, shaft) => {
    for (const [i, [x, z]] of points.entries()) {
      column(s, x, z, 0, height, radius, shaft(i), m.gilt, 10);
      s.circle(x, z, radius * 1.6, -1, 5);
    }
  };
  stand(NAVE_COLUMNS, 5.2, 0.42, () => m.marble);
  stand(AISLE_COLUMNS, 5, 0.38, () => m.marble);
  stand(DOME_COLUMNS, 7.4, 0.34, (i) => (i % 2 ? m.rose : m.veined));
  for (const [x, z] of PIERS) s.rect(x, z, 0.8, 1.2, -1, 5);
}

/** Four arches carry the dome; the square closes into the round of the drum. */
function crossing(s, m) {
  s.at(0, 0, DOME, 0, () => {
    for (let k = 0; k < 4; k++) {
      s.at(0, 0, 0, (k * Math.PI) / 2, () => {
        archWall(s, { from: -AISLE, to: AISLE, openings: [{ a: -5.1, b: 5.1 }], spring: 7.4, rise: 5.9, top: CROSSING, front: AISLE + 0.45, back: AISLE - 0.45, material: m.honey, soffit: m.mosaic, segments: 16 });
        voussoirs(s, 0, 5.1, 7.4, 5.9, 0.45, AISLE - 0.47, m.mosaic, m.mosaicGreen, { segments: 16 });
        if (k % 2) {
          // East and west the arch is taller than the aisle beyond: its head is a window wall.
          panel(s, -AISLE, AISLE, CEILING, CROSSING, AISLE + 0.44, m.veined);
          for (const x of [-2.4, 0, 2.4]) {
            archPanel(s, x, 0.75, 9.9, 11.2 + (x ? 0 : 0.6), 0.8, AISLE + 0.42, m.gilt, { segments: 8 });
            archPanel(s, x, 0.6, 10.05, 11.2 + (x ? 0 : 0.6), 0.65, AISLE + 0.4, m.daylight, { segments: 8 });
          }
        }
        s.box(AISLE - 0.05, 3.7, AISLE - 0.05, 1.3, 7.4, 1.3, m.veined);
        s.rect(AISLE - 0.05, AISLE - 0.05, 1.3, 1.3, -1, 7);
        // The feet of the arch on either side of its opening.
        for (const side of [-1, 1]) s.rect(side * (5.1 + AISLE) / 2, AISLE, AISLE - 5.1, 0.9, -1, 7);
      });
    }
    const r = 6.2;
    s.grid(48, 1, (u, v) => {
      const a = u * Math.PI * 2;
      const square = (AISLE + 0.4) / Math.max(Math.abs(Math.sin(a)), Math.abs(Math.cos(a)));
      const d = v ? r : square;
      return { p: [Math.sin(a) * d, CROSSING, Math.cos(a) * d], uv: [Math.sin(a) * d, Math.cos(a) * d] };
    }, m.mosaic);
    turned(s, 0, 0, 0, [[CROSSING, r], [17.6, r]], m.mosaicGreen, 40);
    turned(s, 0, 0, 0, [[17.6, r], [20.6, r]], m.mosaic, 40);
    turned(s, 0, 0, 0, [[20.6, r], [20.65, r - 0.15], [20.9, r - 0.15], [20.95, r]], m.gilt, 40);
    const bend = around(r);
    const round = Math.PI * 2 * r;
    for (let i = 0; i < 32; i++) star(s, (round * i) / 32, 16.8, -0.04, i % 2 ? 0.2 : 0.4, m.gilt, bend);
    for (let i = 0; i < 16; i++) {
      archPanel(s, (round * i) / 16, 0.6, 18, 19.5, 0.65, -0.03, m.gilt, { map: bend, segments: 8 });
      archPanel(s, (round * i) / 16, 0.46, 18.1, 19.5, 0.52, -0.06, m.daylight, { map: bend, segments: 8 });
    }
    turned(s, 0, 0, 0, Array.from({ length: 11 }, (_, i) => {
      const a = (i / 10) * (Math.PI / 2) * 0.99;
      return [20.95 + 7.4 * Math.sin(a), r * Math.cos(a) ** 0.95];
    }), m.mosaicGreen, 40, true);
    for (let row = 1; row < 6; row++) {
      const a = (row / 6.6) * (Math.PI / 2);
      const y = 20.85 + 7.4 * Math.sin(a);
      const radius = r * Math.cos(a) ** 0.95 - 0.12;
      const lean = Math.sin(a) * 0.9;
      for (let i = 0; i < 24; i++) {
        star(s, (2 * Math.PI * radius * (i + (row % 2) / 2)) / 24, 0, 0, (0.42 * radius) / r + 0.05, m.gilt, (x, up) => {
          const d = radius - up * lean;
          return [Math.sin(x / radius) * d, y + up * Math.cos(lean), Math.cos(x / radius) * d];
        });
      }
    }
  });
}

/** Mihrab in the southern wall, on the axis of the building, with the minbar on its western side. */
function qiblaWall(s, m) {
  const z = QIBLA_WALL;
  const { half, deep } = MIHRAB;
  const spring = 3.7;
  archWall(s, { from: -INSIDE, to: INSIDE, openings: [{ a: -half, b: half }], spring, rise: half, top: CEILING, front: z, back: z + 0.05, material: m.veined });
  panel(s, -AISLE, AISLE, CEILING, NAVE, z, m.mosaic);
  // The carpet of the hall goes on inside the niche.
  const rim = Array.from({ length: 13 }, (_, i) => [Math.sin((i / 12 - 0.5) * Math.PI) * half, 0.028, z + Math.cos((i / 12 - 0.5) * Math.PI) * deep]);
  face(s, rim, m.carpetGround);
  const strips = [m.marble, m.rose];
  for (let i = 0; i < 9; i++) {
    const angle = (t) => ((i + t) / 9 - 0.5) * Math.PI;
    s.grid(2, 1, (u, v) => ({ p: [Math.sin(angle(u)) * half, v * spring, z + Math.cos(angle(u)) * deep], uv: [u, v * 2] }), strips[i % 2]);
  }
  s.grid(12, 6, (u, v) => {
    const a = (u - 0.5) * Math.PI;
    const b = (v * Math.PI) / 2;
    return { p: [Math.sin(a) * Math.cos(b) * half, spring + Math.sin(b) * half, z + Math.cos(a) * Math.cos(b) * deep] };
  }, m.mosaic);
  voussoirs(s, 0, half, spring, half, 0.42, z - 0.04, m.gilt, m.deepBlue);
  for (const side of [-1, 1]) {
    column(s, side * (half + 0.3), z - 0.2, 0, spring, 0.15, m.rose, m.gilt, 10);
    for (const x of [2.5, 4.2]) {
      panel(s, side * x - 0.7, side * x + 0.7, 0.6, 4.6, z - 0.02, m.rose);
      panel(s, side * x - 0.6, side * x + 0.6, 0.7, 4.5, z - 0.04, m.marble);
    }
  }
  s.box(0, 5.75, z - 0.05, 11, 0.12, 0.12, m.gilt);
  panel(s, -5.5, 5.5, 5.8, 6.7, z - 0.03, m.deepBlue);
  s.box(0, 6.75, z - 0.05, 11, 0.12, 0.12, m.gilt);
  for (let i = 0; i < 17; i++) star(s, (i - 8) * 0.64, 6.25, z - 0.05, i % 2 ? 0.17 : 0.32, m.gilt);
  for (const x of [-4, 0, 4]) {
    archPanel(s, x, 0.95, 9.8, 12.2, 1, z - 0.03, m.gilt);
    archPanel(s, x, 0.78, 9.95, 12.2, 0.84, z - 0.05, m.daylight);
  }
  for (const { i, centre } of BAYS) {
    if (!i) continue;
    archPanel(s, centre, 0.95, 5.4, 7, 1, z - 0.02, m.gilt, { segments: 8 });
    archPanel(s, centre, 0.78, 5.55, 7, 0.84, z - 0.04, m.daylight, { segments: 8 });
  }
  minbar(s, m, -3.6);
  doorway(s, m, "qibli-south", { x: -SOUTH_DOOR, half: 0.95, spring: 2.5, rise: 0.95 }, z - 0.17, 1, 0.1, true);
}

function minbar(s, m, x) {
  const [foot, head] = [QIBLA_WALL - 3.5, QIBLA_WALL - 1.1];
  const steps = 9;
  for (let i = 0; i < steps; i++) {
    const a = foot + ((head - foot) * i) / steps;
    const h = ((i + 1) * 2.1) / steps;
    s.box(x, h / 2, a + (head - foot) / steps / 2, 0.86, h, (head - foot) / steps, m.timber);
  }
  for (const side of [-1, 1]) {
    const at = x + side * 0.46;
    face(s, [[at, 0, foot], [at, 0, QIBLA_WALL], [at, 3, QIBLA_WALL], [at, 3, head], [at, 0.9, foot]], m.timber);
    s.at(at, 0, 0, -Math.PI / 2, () => {
      for (const [z, y] of [[head - 0.3, 1.2], [head + 0.5, 1.2], [head + 0.5, 2.2]]) star(s, z, y, -side * 0.03, 0.26, m.gilt);
    });
    for (const z of [head + 0.06, QIBLA_WALL - 0.1]) s.box(at, 3.4, z, 0.08, 2, 0.08, m.timber);
    s.box(at, 1.2, foot, 0.1, 2.4, 0.1, m.timber);
  }
  s.box(x, 1.05, (head + QIBLA_WALL) / 2, 0.86, 2.1, QIBLA_WALL - head, m.timber);
  s.box(x, 2.45, foot, 1.1, 0.16, 0.16, m.timber);
  s.box(x, 4.45, (head + QIBLA_WALL) / 2, 1.1, 0.14, QIBLA_WALL - head + 0.1, m.timber);
  turned(s, x, 4.5, (head + QIBLA_WALL) / 2, [[0, 0.42], [0.35, 0.4], [0.7, 0.2], [1, 0.02]], m.gilt, 16, true);
  s.rect(x, (foot + QIBLA_WALL) / 2, 1.05, QIBLA_WALL - foot, -1, 4);
}

function room(s, m) {
  const flat = (x0, x1, z0, z1, y, material) => face(s, [[x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1]], material);
  for (const side of [-1, 1]) {
    flat(side * AISLE, side * INSIDE, HALL, QIBLA_WALL, CEILING, m.timber);
    s.at(0, 0, 0, (side * Math.PI) / 2, () => {
      const at = (z) => -side * z;
      const [from, to] = [at(HALL), at(QIBLA_WALL)].sort((a, b) => a - b);
      const openings = sideOpenings(side, at);
      archWall(s, { from, to, openings, ...SIDE_DOOR, top: 4, front: INSIDE, back: INSIDE + 0.75, material: m.veined, soffit: m.light, segments: 10 });
      panel(s, from, to, 4, CEILING, INSIDE, m.light);
      s.box(at((HALL + QIBLA_WALL) / 2), 4, INSIDE - 0.04, QIBLA_WALL - HALL, 0.16, 0.08, m.rose);
      for (const { a, b } of openings) voussoirs(s, (a + b) / 2, SIDE_DOOR.half, SIDE_DOOR.spring, SIDE_DOOR.rise, 0.3, INSIDE - 0.02, m.light, m.rose, { segments: 10 });
      for (let i = 0; i < SIDE_BAYS; i++) {
        const x = at(HALL + (i + 0.5) * PITCH);
        archPanel(s, x, 1, 4.5, 6.9, 1.1, INSIDE - 0.02, m.gilt, { segments: 8 });
        archPanel(s, x, 0.82, 4.65, 6.9, 0.92, INSIDE - 0.04, m.daylight, { segments: 8 });
      }
    });
  }
  for (const [a, b] of [[HALL, DOME_FROM], [DOME_TO, QIBLA_WALL]]) flat(-AISLE, AISLE, a, b, NAVE, m.timber);
  for (let i = 0; i < 16; i++) {
    const z = HALL + ((i + 0.5) / 16) * (DOME_FROM - HALL);
    s.box(0, NAVE - 0.12, z + 1.7, AISLE * 2, 0.24, 0.3, m.gilt);
    for (const x of [-4.4, -2.2, 0, 2.2, 4.4]) star(s, x, z, 0, 0.5, m.gilt, (px, py) => [px, NAVE - 0.03, py]);
  }
}

/** Lamps are only glowing glass: they cost a phone nothing, the light itself is in settings.js. */
function lamps(s, m) {
  const lantern = (x, y, z, top) => {
    s.box(x, (y + top) / 2 + 0.2, z, 0.025, top - y - 0.4, 0.025, m.gilt);
    turned(s, x, y, z, [[0, 0.05], [0.12, 0.17], [0.34, 0.12], [0.46, 0.2]], m.glow, 8);
  };
  for (let i = 0; i < SIDE_BAYS; i += 2) {
    const z = HALL + (i + 0.5) * PITCH;
    for (const { i: bay, centre } of BAYS) if (bay) lantern(centre, 4.6, z, CEILING);
  }
  for (const z of [16, 30, 44, 57, DOME]) {
    const wide = z === DOME ? 2.2 : 1.4;
    const y = z === DOME ? 7 : 6.4;
    const top = z === DOME ? 28 : NAVE;
    s.box(0, (y + top) / 2, z, 0.04, top - y, 0.04, m.gilt);
    s.hoop(0, y, z, wide, 0.05, m.gilt, 24, 4);
    for (const a of [0, 1]) s.box(0, y, z, a ? 0.05 : wide * 2, 0.05, a ? wide * 2 : 0.05, m.gilt);
    for (let k = 0; k < 16; k++) {
      const a = (k * Math.PI) / 8;
      turned(s, Math.sin(a) * wide, y + 0.05, z + Math.cos(a) * wide, [[0, 0.06], [0.22, 0.09], [0.3, 0.04]], m.glow, 6);
    }
  }
}

/** Neighbours closed to the visitor, as plain masses on their mapped outlines: [east, north]. */
export const NEIGHBOURS = [
  // West: the women's mosque. East: the small halls beside the mihrab.
  [[-3, -226.4], [0.25, -245.5], [-38.3, -252.6], [-41.2, -232.9]],
  [[50.6, -211], [54.8, -210.2], [55.9, -216.5], [59.7, -215.9], [60.4, -219.8], [77.9, -222.8], [79.5, -231.7], [54.9, -236.1]],
  // The Islamic museum, which carries the Fakhriyya minaret.
  [[-79.8, -184.1], [-63.6, -181.3], [-54.3, -235.2], [-41.2, -232.9], [-38.3, -252.6], [-73.3, -258.5], [-77.8, -230.7], [-72.2, -229.7], [-79.7, -184.8]],
];
export const NEIGHBOUR_HEIGHT = 7;

function neighbours(s, m) {
  for (const outline of NEIGHBOURS) {
    s.rotate(0, 0, 0, -Math.PI / 2, 0, 0, () => s.extrude(outline, NEIGHBOUR_HEIGHT, 0.2, m.coping));
    outline.forEach(([ax, ay], i) => {
      const [bx, by] = outline[(i + 1) % outline.length];
      const length = Math.hypot(bx - ax, by - ay);
      s.at((ax + bx) / 2, 0, -(ay + by) / 2, Math.atan2(by - ay, bx - ax), () => {
        panel(s, -length / 2, length / 2, -0.5, NEIGHBOUR_HEIGHT, 0, m.honey);
        s.rect(0, 0, length + 0.4, 0.5, -1, 6);
        const windows = Math.floor(length / 5);
        for (let k = 0; k < windows; k++) {
          const x = ((k + 0.5) / windows - 0.5) * length;
          for (const z of [0.04, -0.04]) archPanel(s, x, 0.6, 2.4, 4.2, 0.65, z, m.glass, { segments: 8 });
        }
      });
    });
  }
}

export function buildQibliMosque(s, m) {
  s.at(QIBLI.east, 0, -QIBLI.north, facing(QIBLI.bearing), () => {
    front(s, m);
    longWalls(s, m);
    roofs(s, m);
    dome(s, m);
    // The carpet is always there, so that the open doors never show an empty shell.
    face(s, [[-INSIDE, 0.02, HALL], [INSIDE, 0.02, HALL], [INSIDE, 0.02, QIBLA_WALL], [-INSIDE, 0.02, QIBLA_WALL]], m.carpet);
    s.near("qibli-mosque", () => {
      face(s, [[-INSIDE, 0.028, HALL], [INSIDE, 0.028, HALL], [INSIDE, 0.028, QIBLA_WALL], [-INSIDE, 0.028, QIBLA_WALL]], m.carpetGround);
      room(s, m);
      arcades(s, m);
      crossing(s, m);
      qiblaWall(s, m);
      lamps(s, m);
    });
  });
  // Rows in compass axes, from the middle of the hall.
  const middle = (HALL + QIBLA_WALL) / 2;
  const axis = (QIBLI.bearing * Math.PI) / 180;
  // The hall is 71 m long: measured from near its doors, a phone has it loaded about 30 m before them
  // and still keeps it at the mihrab.
  s.entrances.set("qibli-mosque", [QIBLI.east + Math.sin(axis) * 25, -(QIBLI.north + Math.cos(axis) * 25)]);
  const long = (QIBLA_WALL - HALL) / 2 - 0.2;
  const sides = [[QIBLI.bearing, long], [QIBLI.bearing + 180, long], [QIBLI.bearing + 90, INSIDE - 0.2], [QIBLI.bearing - 90, INSIDE - 0.2]];
  // Lines alone from afar; inside, red niches on a pale ground.
  for (const [group, niches] of [["always:qibli", null], ["qibli-mosque", m.carpet]]) {
    s.near(group, () => s.at(QIBLI.east + Math.sin(axis) * middle, 0, -(QIBLI.north + Math.cos(axis) * middle), 0, () => prayerRows(s, m.carpetLine, sides, 0, niches)));
  }
  s.zones.push({ id: "qibli-mosque", x0: 0, x1: 42, z0: -QIBLI.north + 9, z1: -QIBLI.north + 78, lo: -1, hi: 5, shade: 0.8 });
  neighbours(s, m);
}
