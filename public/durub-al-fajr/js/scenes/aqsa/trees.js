// The trees of the courtyard, and the open earth they stand in.
//
// From the map (OpenStreetMap, trees-data.js): 45 trees marked one by one; the outlines of 28 groves
// and 3 flower beds. Everything outside them is paved and stays empty, as does the whole platform
// of the Dome of the Rock, where the map marks no tree.
//
// ESTIMATED: the trees of the 25 groves in which the map marks no single tree. They are kept to a
// wide spacing, and none is added to a grove whose trees are marked. Also the size of all trees, and
// which are cypresses where the map does not say (needle-leaved or not).
import { PLATFORM, STAIRS, WALLS, insidePolygon, terrain } from "./plan.js";
import { GATES } from "./gates.js";
import { MINARETS } from "./minarets.js";
import { ground, turned } from "./shapes.js";
import { FLOWER_BEDS, GROVES, MAPPED_TREES } from "./trees-data.js";

/** The same "chance" for the same place every time. */
const chance = (a, b, salt) => {
  const v = Math.sin(a * 12.9898 + b * 78.233 + salt * 37.719) * 43758.5453;
  return v - Math.floor(v);
};

const OUTLINE = WALLS.flatMap(({ path }) => path.slice(0, -1));

function toEdge(polygon, east, north) {
  let least = Infinity;
  for (let i = 0; i < polygon.length; i++) {
    const [ax, ay] = polygon[i];
    const [bx, by] = polygon[(i + 1) % polygon.length];
    const [dx, dy] = [bx - ax, by - ay];
    const t = Math.max(0, Math.min(1, ((east - ax) * dx + (north - ay) * dy) / (dx * dx + dy * dy || 1)));
    least = Math.min(least, Math.hypot(ax + dx * t - east, ay + dy * t - north));
  }
  return least;
}

/** Free ground: inside the walls, off the platform, clear of stairs, gates and minarets. */
function free(east, north) {
  if (!insidePolygon(OUTLINE, east, north) || toEdge(OUTLINE, east, north) < 4) return false;
  if (insidePolygon(PLATFORM, east, north) || toEdge(PLATFORM, east, north) < 3.5) return false;
  if ([...GATES.map((g) => g.point), ...MINARETS.map((t) => t.at)].some(([x, y]) => Math.hypot(x - east, y - north) < 9)) return false;
  return !STAIRS.some((stair) => {
    const [u, v] = stair.local(east, north);
    return Math.abs(v) < stair.width / 2 + 3 && u > -2 && u < stair.foot + 12;
  });
}

/** Every tree; mapped: its place is on the map, otherwise only its grove is. */
export const TREES = [];
const plant = (east, north, needles, mapped) => {
  if (!mapped && (!free(east, north) || TREES.some((t) => Math.hypot(t.east - east, t.north - north) < 7))) return;
  TREES.push({ east, north, needles, mapped, size: 0.8 + 0.45 * chance(east, north, 3), turn: chance(east, north, 4) * 6.28 });
};
for (const [east, north] of MAPPED_TREES) plant(east, north, false, true);
const SPACING = 15;
const NEEDLE_SPACING = 11;
for (const { needles, points } of GROVES) {
  if (MAPPED_TREES.some(([east, north]) => insidePolygon(points, east, north))) continue;
  const gap = needles ? NEEDLE_SPACING : SPACING;
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  for (let x = Math.min(...xs) + gap / 2; x < Math.max(...xs); x += gap) {
    for (let y = Math.min(...ys) + gap / 2; y < Math.max(...ys); y += gap) {
      const east = x + (chance(x, y, 1) - 0.5) * gap * 0.6;
      const north = y + (chance(x, y, 2) - 0.5) * gap * 0.6;
      if (insidePolygon(points, east, north) && toEdge(points, east, north) > 1) plant(east, north, needles || chance(x, y, 5) < 0.12, false);
    }
  }
}

/** A loose ball of leaves. */
function crown(s, material, x, y, z, rx, ry, seed) {
  s.grid(7, 5, (u, v) => {
    const a = (u % 1) * Math.PI * 2;
    const b = (v - 0.5) * Math.PI;
    const lump = 0.86 + 0.34 * chance(Math.round((u % 1) * 7), Math.round(v * 5), seed);
    const [nx, ny, nz] = [Math.sin(a) * Math.cos(b), Math.sin(b), Math.cos(a) * Math.cos(b)];
    return { p: [x + nx * rx * lump, y + ny * ry * lump, z + nz * rx * lump], n: [nx * 0.8, ny * 0.8 + 0.35, nz * 0.8], uv: [u * rx * 5.5, v * ry * 3], ao: 0.55 + 0.45 * v };
  }, material);
}

/** Trees and minarets are drawn by quarters, so that those behind the visitor cost nothing. */
const quarter = (east, north) => `${north > 0 ? "north" : "south"}${east > 0 ? "east" : "west"}`;

/** Earth and thin grass where the map shows trees or flowers; the rest of the courtyard is stone. */
function openGround(s, m) {
  const lay = (points, lift, material) => ground(s, [points], (east, north) => terrain(east, -north) + lift, material, 10);
  GROVES.forEach(({ points }, i) => lay(points, 0.03 + (i % 3) * 0.006, i % 4 === 1 ? m.grass : m.soil));
  for (const points of FLOWER_BEDS) lay(points, 0.05, m.grass);
}

export function buildTrees(s, m) {
  openGround(s, m);
  for (const { east, north, needles, size, turn } of TREES) {
    s.near(`always:${quarter(east, north)}`, () => s.at(east, terrain(east, -north), -north, turn, () => {
      if (needles) {
        const h = 9.5 * size;
        turned(s, 0, -0.1, 0, [[0, 0.24], [1.6, 0.18]], m.bark, 5);
        // A dark core, so that the sky does not show through the needles.
        turned(s, 0, 0, 0, [[1.3, 0.1], [2.1, 0.8 * size], [h * 0.45, 0.9 * size], [h * 0.75, 0.5 * size], [h * 0.95, 0.02]], m.shade, 6, true);
        turned(s, 0, 0, 0, [[1.1, 0.25], [2, 1.05 * size], [h * 0.45, 1.15 * size], [h * 0.75, 0.7 * size], [h, 0.05]], m.needles, 8, true);
      } else {
        turned(s, 0, -0.1, 0, [[0, 0.42 * size], [0.5, 0.28 * size], [2.4 * size, 0.2 * size]], m.bark, 6);
        crown(s, m.leaves, 0.3 * size, 3.7 * size, 0, 2.1 * size, 1.5 * size, turn);
        crown(s, m.leavesDark, -1.1 * size, 3.1 * size, 0.7 * size, 1.45 * size, 1.1 * size, turn + 2);
        crown(s, m.leaves, 0.4 * size, 3.1 * size, -1.3 * size, 1.4 * size, 1.05 * size, turn + 4);
      }
      s.circle(0, 0, 0.45, -1, 6);
    }));
  }
}
