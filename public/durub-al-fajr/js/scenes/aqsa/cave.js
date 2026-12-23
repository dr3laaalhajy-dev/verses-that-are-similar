// The cave under the rock (al-Maghara, the Well of Souls), and the stairs down to it.
//
// From sources (Wikipedia, "Well of Souls", after Prag 2002; Madain Project): a roughly square room
// of about 6 m a side, 1.5 to 2.5 m high; 16 marble steps from the south-eastern corner of the
// rock, beside the south-eastern pier; a round shaft 0.46 m wide in the middle of the ceiling, 1.7 m
// long up to the top of the rock; natural ceiling, floor paved with marble and carpeted.
//
// ESTIMATED: the exact line of the stairs (drawn between the pier and the column south of it), their
// width (1.6 m) and pitch, the outline of the walls, the frame of the doorway, and where the room
// lies under the rock (placed so that the shaft comes out in the south-eastern part of the rock).
//
// Decisions for this scene: the four small niches of the cave are left out, their bearings are not
// published; no writing. The carpet rows face the Kaaba like all others (carpet.js).
import { ROCK } from "../settings.js";
import { prayerRows } from "./carpet.js";
import { archCurve, archPanel, column, face, facing, panel, star, turned } from "./shapes.js";

export const STEPS = 16;
export const CAVE = {
  depth: 2.88, // floor of the cave below the floor of the building
  half: 3, // middle of the room to its walls
  high: 2.5,
  low: 1.5,
  shaft: 0.23,
  turn: 0.553, // the stairs' line, from the southern axis of the building towards the east
  middle: 2, // centre of the building to the middle of the room, along that line
  width: 1.6,
  tread: 0.27,
  ceiling: -0.38,
};
/** Along the line of the stairs, from the centre of the building. */
export const STAIR_FOOT = CAVE.middle + CAVE.half;
export const STAIR_HEAD = STAIR_FOOT + STEPS * CAVE.tread;
/** Where the rock is cut away over the stairs: headroom of about 1.9 m remains under its edge. */
export const NOTCH = { from: STAIR_FOOT + 0.85, half: CAVE.width / 2 + 0.05 };

const HEADING = facing(ROCK.bearing) + CAVE.turn;
const [COS, SIN] = [Math.cos(HEADING), Math.sin(HEADING)];
/** From the scene's axes to the cave's: along the stairs, and across them. */
export const toCave = (x, z) => {
  const [dx, dz] = [x - ROCK.east, z + ROCK.north];
  return [dx * SIN + dz * COS, dx * COS - dz * SIN];
};
/** And back, [x, z]; read by the tests. */
export const fromCave = (along, across) => [ROCK.east + along * SIN + across * COS, -ROCK.north + along * COS - across * SIN];

/** The walls bulge a little; angle 0 looks to the stairs. */
const wallAt = (a) => {
  const square = CAVE.half / (Math.abs(Math.sin(a)) ** 6 + Math.abs(Math.cos(a)) ** 6) ** (1 / 6);
  return square + 0.1 * Math.sin(a * 5 + 1) * Math.sin(a / 2) ** 2;
};

/** Height of the floor on the stairs and in the cave, below the floor of the building; else null. */
export function caveFloor(x, z) {
  const [along, across] = toCave(x, z);
  if (along > STAIR_HEAD || along < CAVE.middle - CAVE.half - 0.5) return null;
  if (along > STAIR_FOOT - 0.3) return Math.abs(across) < CAVE.width / 2 + 0.3 ? -Math.min(CAVE.depth, ((STAIR_HEAD - along) / CAVE.tread) * (CAVE.depth / STEPS)) : null;
  return Math.abs(across) < CAVE.half + 0.5 ? -CAVE.depth : null;
}

/** The opening in the floor of the building over the stairs, [east, north]. */
export const OPENING = [[NOTCH.from - 0.4, -1], [STAIR_HEAD, -1], [STAIR_HEAD, 1], [NOTCH.from - 0.4, 1]].map(([along, side]) => {
  const [x, z] = fromCave(along, (side * CAVE.width) / 2);
  return [x, -z];
});

function stairs(s, m) {
  const half = CAVE.width / 2;
  const riser = CAVE.depth / STEPS;
  for (let i = 0; i < STEPS; i++) {
    const z = STAIR_HEAD - i * CAVE.tread;
    const y = -(i + 1) * riser;
    panel(s, -half, half, y, y + riser, z, m.riser);
    face(s, [[-half, y, z - CAVE.tread], [half, y, z - CAVE.tread], [half, y, z], [-half, y, z]], m.marble);
  }
  for (const side of [-1, 1]) {
    const x = side * half;
    face(s, [[x, -CAVE.depth, STAIR_FOOT], [x, -CAVE.depth, STAIR_HEAD], [x, 0, STAIR_HEAD], [x, 0, STAIR_FOOT]], m.rock);
    // A rail beside the open part of the stairs.
    const rail = x + side * 0.12;
    const [from, to] = [NOTCH.from + 1.2, STAIR_HEAD + 0.75];
    s.box(rail, 1.02, (from + to) / 2, 0.08, 0.08, to - from, m.timber);
    s.box(rail, 0.1, (from + to) / 2, 0.08, 0.1, to - from, m.timber);
    s.box(rail, 0.55, (from + to) / 2, 0.035, 0.8, to - from, m.timber);
    for (let i = 0; i <= 8; i++) s.box(rail, 0.55, from + ((to - from) * i) / 8, 0.07, 1.05, 0.07, m.timber);
  }
  face(s, [[-half, CAVE.ceiling, STAIR_FOOT], [half, CAVE.ceiling, STAIR_FOOT], [half, CAVE.ceiling, NOTCH.from + 0.02], [-half, CAVE.ceiling, NOTCH.from + 0.02]], m.rock);
}

/** The pointed marble arch over the head of the stairs, on two columns with gilded capitals. */
function entrance(s, m) {
  const [z, half, spring, rise, wide, thick] = [STAIR_HEAD + 0.5, 0.88, 2.3, 1.02, 0.34, 0.17];
  for (const side of [-1, 1]) {
    column(s, side * 1.05, z, 0, spring, 0.12, m.marble, m.marble);
    turned(s, side * 1.05, 0, z, [[spring - 0.5, 0.13], [spring - 0.42, 0.16], [spring - 0.2, 0.2], [spring - 0.1, 0.27], [spring, 0.27]], m.gilt, 10);
  }
  const [inner, middle, outer] = [0, wide / 2, wide].map((w) => archCurve(0, half + w, spring, rise + w));
  const at = ([x, y], depth) => [x, y, z + depth];
  for (let i = 1; i < inner.length; i++) {
    const strip = (a, p, b, q) => face(s, [at(a[i - 1], p), at(a[i], p), at(b[i], q), at(b[i - 1], q)], m.marble);
    for (const side of [1, -1]) {
      strip(inner, side * (thick - 0.06), middle, side * (thick - 0.06));
      strip(middle, side * thick, outer, side * thick);
    }
    strip(inner, -thick, inner, thick);
    strip(outer, -thick, outer, thick);
  }
  // A marble slab closes the arch above the way through; gilded leaves and rosettes, no writing.
  archPanel(s, 0, half, 2.12, spring, rise, z, m.veined);
  archPanel(s, 0, half, 2.12, spring, rise, z - 0.05, m.veined);
  face(s, [[-half, 2.12, z - 0.05], [half, 2.12, z - 0.05], [half, 2.12, z], [-half, 2.12, z]], m.veined);
  star(s, 0, 2.86, z + 0.012, 0.12, m.gilt);
  for (const side of [-1, 1]) {
    star(s, side * 0.55, 2.48, z + 0.012, 0.13, m.gilt);
    for (let i = 0; i < 5; i++) {
      const [x, y] = [side * (0.08 + i * 0.08), 2.46 + 0.05 * Math.sin(i * 1.5)];
      face(s, [[x - 0.05, y, z + 0.012], [x, y - 0.03, z + 0.012], [x + 0.05, y, z + 0.012], [x, y + 0.05, z + 0.012]], m.gilt);
    }
  }
}

function room(s, m) {
  const door = Math.atan2(CAVE.width / 2, CAVE.half);
  const rows = [[0, 1, 0], [0.8, 1.02, 0], [CAVE.low, 0.985, 0], [1.95, 0.86, 1], [2.25, 0.6, 1], [2.45, 0.3, 1], [CAVE.high, 0, 1]];
  const point = (a, [y, out, roof], least = 0) => {
    const r = CAVE.shaft + (wallAt(a) - CAVE.shaft) * out;
    const rough = roof && out ? 0.07 * Math.sin(a * 7 + out * 9) : 0;
    return [Math.sin(a) * r, Math.min(CAVE.high, Math.max(least, y + rough)), Math.cos(a) * r];
  };
  // The texture is unfolded outwards from the shaft, so that it is not stretched on the steep parts.
  const unfold = (a, p) => [0, 2].map((k) => (p[k] + [Math.sin(a), 0, Math.cos(a)][k] * (CAVE.high - p[1])) / m.rock.su);
  s.grid(36, rows.length - 1, (u, v, i, j) => {
    const a = door + u * (Math.PI * 2 - door * 2);
    const p = point(a, rows[j]);
    return { p, uv: unfold(a, p) };
  }, m.rock);
  // Over the doorway the ceiling stays high up to the passage.
  const lintel = 2.12;
  const roof = [[CAVE.low, 1, 1], ...rows.slice(3)];
  s.grid(6, roof.length - 1, (u, v, i, j) => {
    const a = (u * 2 - 1) * door;
    const p = point(a, roof[j], lintel);
    if (!j) p.splice(0, 3, Math.tan(a) * (CAVE.half + 0.1), lintel, CAVE.half + 0.1);
    return { p, uv: unfold(a, p) };
  }, m.rock);
  for (const side of [-1, 1]) {
    // The step between the low walls and the high doorway, behind a marble post.
    const a = side * door;
    const low = rows.filter(([y]) => y < lintel).map((row) => point(a, row));
    for (let i = 1; i < low.length; i++) {
      const [p, q] = [low[i - 1], low[i]];
      face(s, [p, q, [q[0], Math.max(q[1], lintel), q[2]], [p[0], lintel, p[2]]], m.rock);
    }
    s.box(side * (CAVE.width / 2 - 0.06), 1.05, CAVE.half + 0.05, 0.14, 2.1, 0.32, m.marble);
  }
  s.box(0, 2.19, CAVE.half + 0.05, CAVE.width + 0.1, 0.18, 0.34, m.marble);
  // The shaft up to the open air of the dome.
  turned(s, 0, 0, 0, [[CAVE.high, CAVE.shaft], [CAVE.depth + 1.45, CAVE.shaft]], m.rock, 16);
  face(s, [[-3.3, 0, -3.3], [3.3, 0, -3.3], [3.3, 0, 3.02], [-3.3, 0, 3.02]], m.marble);
  face(s, Array.from({ length: 24 }, (_, i) => {
    const a = (i / 24) * Math.PI * 2;
    return [Math.sin(a) * (wallAt(a) - 0.12), 0.012, Math.cos(a) * (wallAt(a) - 0.12)];
  }), m.carpet);
  // Two small lamps, only glowing glass.
  for (const [x, z] of [[-1.7, -1.5], [1.7, -1.5]]) {
    s.box(x, 2.15, z, 0.02, 0.5, 0.02, m.gilt);
    turned(s, x, 1.8, z, [[0, 0.03], [0.05, 0.08], [0.14, 0.06], [0.18, 0.09]], m.glow, 8);
  }
}

/** Walls for the visitor: the stairs' sides, and the room a little inside its low edges. */
function obstacles(s) {
  const top = 0;
  for (const side of [-1, 1]) {
    const x = side * (CAVE.width / 2 + 0.2);
    s.rect(x, (STAIR_FOOT + STAIR_HEAD + 0.8) / 2, 0.4, STAIR_HEAD + 0.8 - STAIR_FOOT, -CAVE.depth - 1, 1.1);
    const wide = CAVE.half - CAVE.width / 2 + 0.5;
    s.rect(side * (CAVE.width / 2 + wide / 2), STAIR_FOOT + 0.05, wide, 0.7, -CAVE.depth - 1, top);
    s.rect(side * (CAVE.half + 0.05), CAVE.middle, 0.7, CAVE.half * 2, -CAVE.depth - 1, top);
  }
  s.rect(0, CAVE.middle - CAVE.half - 0.05, CAVE.half * 2, 0.7, -CAVE.depth - 1, top);
}

/** Drawn around the centre of the building, on its floor, turned like the building. */
export function buildCave(s, m) {
  s.at(0, 0, 0, CAVE.turn, () => {
    obstacles(s);
    s.near("cave", () => {
      stairs(s, m);
      entrance(s, m);
      s.at(0, -CAVE.depth, CAVE.middle, 0, () => room(s, m));
    });
  });
}

/** The rows, in compass axes. */
export function caveCarpet(s, m) {
  const [x, z] = fromCave(CAVE.middle, 0);
  const line = ROCK.bearing - (CAVE.turn * 180) / Math.PI;
  s.near("cave", () => s.at(x, ROCK.floor - CAVE.depth, z, 0, () => prayerRows(s, m.carpetLine, [0, 90, 180, 270].map((k) => [line + k, CAVE.half - 0.15]))));
}
