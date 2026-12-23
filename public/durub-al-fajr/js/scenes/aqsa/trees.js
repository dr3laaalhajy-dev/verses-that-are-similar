// The trees of the courtyard, and the open earth they stand in.
//
// From the map (OpenStreetMap, trees-data.js): 45 trees marked one by one; the outlines of 28 groves
// and 3 flower beds. Everything outside them is paved and stays empty, as does the whole platform
// of the Dome of the Rock, where the map marks no tree.
//
// ESTIMATED: the places of the trees inside the groves and beds in which the map marks no single tree,
// or only a few of them; they stand as close as aerial photographs show, and none is added to a grove
// whose trees are marked.
// Also the size and the kind of every tree: cypress, pine or olive by areas, after the photographs.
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
function free(east, north, reach) {
  if (!insidePolygon(OUTLINE, east, north) || toEdge(OUTLINE, east, north) < 4) return false;
  if (insidePolygon(PLATFORM, east, north) || toEdge(PLATFORM, east, north) < reach + 1) return false;
  if ([...GATES.map((g) => g.point), ...MINARETS.map((t) => t.at)].some(([x, y]) => Math.hypot(x - east, y - north) < 9)) return false;
  return !STAIRS.some((stair) => {
    const [u, v] = stair.local(east, north);
    return Math.abs(v) < stair.width / 2 + 3 && u > -2 && u < stair.foot + 12;
  });
}

const RADIUS = { cypress: 2.4, pine: 4.1, olive: 3.5 };
/** Which trees grow where, after aerial photographs: [cypress, pine], the rest olives. */
function mixture(east, north, needles) {
  if (needles) return [0.55, 0.45];
  if (north > 100) return east < -60 ? [0.55, 0.4] : east < 40 ? [0.15, 0.3] : [0.25, 0.6];
  if (east < -70) return [0.45, 0.5];
  if (east > 115) return [0.03, 0.12];
  if (east > 70) return north > -62 ? [0.2, 0.72] : [0.06, 0.24];
  return [0.4, 0.45];
}
const kindAt = (east, north, needles) => {
  const [cypress, pine] = mixture(east, north, needles);
  const v = chance(east, north, 5);
  return v < cypress ? "cypress" : v < cypress + pine ? "pine" : "olive";
};

/** Every tree; mapped: its place is on the map, otherwise only its grove is. */
export const TREES = [];
const plant = (east, north, needles, mapped) => {
  const kind = kindAt(east, north, needles);
  const near = (t) => Math.hypot(t.east - east, t.north - north) < (RADIUS[t.kind] + RADIUS[kind]) * 0.93;
  if (!mapped && (!free(east, north, RADIUS[kind]) || TREES.some(near))) return;
  TREES.push({ east, north, kind, mapped, size: 0.82 + 0.4 * chance(east, north, 3), turn: chance(east, north, 4) * 6.28 });
};
for (const [east, north] of MAPPED_TREES) plant(east, north, false, true);
const GAP = 4.6;
const area = (points) => Math.abs(points.reduce((sum, [x, y], i) => sum + points.at(i - 1)[0] * y - x * points.at(i - 1)[1], 0)) / 2;
/** Groves whose trees the map marks one by one need no others: at least one for every 120 m2. */
export const isMarked = (points) => MAPPED_TREES.filter(([east, north]) => insidePolygon(points, east, north)).length > area(points) / 120;
for (const { needles, points } of [...GROVES, ...FLOWER_BEDS.map((points) => ({ needles: true, points }))]) {
  if (isMarked(points)) continue;
  const [xs, ys] = [0, 1].map((k) => points.map((p) => p[k]));
  for (let x = Math.min(...xs) + GAP / 2; x < Math.max(...xs); x += GAP) {
    for (let y = Math.min(...ys) + GAP / 2; y < Math.max(...ys); y += GAP) {
      const east = x + (chance(x, y, 1) - 0.5) * GAP * 0.8;
      const north = y + (chance(x, y, 2) - 0.5) * GAP * 0.8;
      if (insidePolygon(points, east, north) && toEdge(points, east, north) > 0.8) plant(east, north, needles, false);
    }
  }
}

/** A lumpy mass of leaves around an upright axis. rows: [height, radius] from the bottom up. */
function mass(s, material, x, z, rows, sides, seed, rough, tile) {
  s.grid(sides, rows.length - 1, (u, v, i, j) => {
    const a = (i / sides) * Math.PI * 2 + (j % 2) * 0.3;
    const [y, radius] = rows[j];
    const r = radius * (1 - rough / 2 + rough * chance(i % sides, j, seed));
    return { p: [x + Math.sin(a) * r, y, z + Math.cos(a) * r], n: [Math.sin(a) * 0.8, 0.2 + 0.6 * v, Math.cos(a) * 0.8], uv: [u * tile, y / material.sv], ao: 0.5 + 0.5 * v };
  }, material);
}

function cypress(s, m, size, seed) {
  const h = 11.5 * size;
  turned(s, 0, -0.1, 0, [[0, 0.24], [1.4, 0.18]], m.bark, 5);
  const shape = (k) => [[0.7, 0.35], [h * 0.14, 1], [h * 0.4, 1.12], [h * 0.68, 0.78], [h * 0.88, 0.36], [h, 0.03]].map(([y, r]) => [y, r * size * k]);
  // A dark core, so that the sky does not show through the leaves.
  mass(s, m.shade, 0, 0, shape(0.74), 6, seed, 0.2, 2);
  mass(s, m.cypress, 0, 0, shape(1.12), 7, seed, 0.4, 12);
}

function pine(s, m, size, seed) {
  const h = 9.5 * size;
  turned(s, 0, -0.1, 0, [[0, 0.34 * size], [h * 0.55, 0.2 * size]], m.bark, 5);
  const ball = (r, y, tall, k = 1) => [[-1, 0.1], [-0.72, 0.8], [0, 1], [0.6, 0.72], [1, 0.08]].map(([v, w]) => [y + v * tall * k, r * w * k]);
  mass(s, m.shade, 0, 0, ball(2 * size, h * 0.66, 1.9 * size), 6, seed, 0.3, 2);
  mass(s, m.pine, 0.2, 0, ball(3.5 * size, h * 0.66, 3.1 * size), 8, seed, 0.45, 18);
  mass(s, m.pineDark, 0, 0, ball(2.8 * size, h * 0.68, 2.6 * size), 7, seed + 5, 0.4, 15);
  mass(s, m.pineDark, 1.5 * Math.sin(seed) * size, 1.5 * Math.cos(seed) * size, ball(2.4 * size, h * 0.5, 1.9 * size), 7, seed + 2, 0.45, 13);
}

const OLIVE_LEAVES = [0x7d8a63, 0x74825c, 0x87926d, 0x6b7a55];

/** Trees and minarets are drawn by quarters, so that those behind the visitor cost nothing. */
const quarter = (east, north) => `${north > 0 ? "north" : "south"}${east > 0 ? "east" : "west"}`;

/** Earth and thin grass where the map shows trees or flowers; the rest of the courtyard is stone. */
function openGround(s, m) {
  const lay = (points, lift, material) => ground(s, [points], (east, north) => terrain(east, -north) + lift, material, 10);
  GROVES.forEach(({ points }, i) => lay(points, 0.03 + (i % 3) * 0.006, i % 4 === 1 ? m.grass : m.soil));
  for (const points of FLOWER_BEDS) lay(points, 0.05, m.soil);
}

/** tree: the engine's own tree, as in the city (x, z, height, radius, fine, colours). */
export function buildTrees(s, m, tree) {
  openGround(s, m);
  for (const { east, north, kind, size, turn } of TREES) {
    s.near(`always:${quarter(east, north)}`, () => s.at(east, terrain(east, -north), -north, turn, () => {
      if (kind === "cypress") cypress(s, m, size, turn);
      else if (kind === "pine") pine(s, m, size, turn);
      else tree(s, 0, 0, 3.7 * size, 2.5 * size, false, OLIVE_LEAVES);
      s.circle(0, 0, 0.45, -1, 6);
    }));
  }
}
