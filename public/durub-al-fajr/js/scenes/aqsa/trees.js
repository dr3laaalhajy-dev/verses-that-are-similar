// The trees of the courtyard. Where the groves are, and 41 of the trees one by one: OpenStreetMap.
// ESTIMATED: the other trees, spread evenly through the mapped groves with a fixed pattern, their
// size, and which are olives and which cypresses where the map does not say (needle-leaved or not).
import { PLATFORM, STAIRS, WALLS, insidePolygon, terrain } from "./plan.js";
import { GATES } from "./gates.js";
import { MINARETS } from "./minarets.js";
import { turned } from "./shapes.js";

const MAPPED = [
  [-151.6, 203.4], [-145.4, 205.8], [-143.3, 200], [-136.9, 209.1], [-136.2, 201.8], [-142.8, 181.9], [146.5, 214.1], [150.6, 208.5],
  [150.5, 193.9], [137.8, 196.4], [137.1, 204.3], [131.2, 184], [123.8, 181.4], [136.9, 178], [135.9, 164.3], [137.6, 157.4],
  [123.8, 160.3], [125.1, 135.9], [131.4, 136.8], [136.6, 138], [143.4, 138], [126.3, 127.3], [137.5, 129.3], [148.1, 131.5],
  [148.5, 125], [142.8, 123.6], [132, 122.7], [157.7, 139.4], [159.2, 132.5], [160.6, 125.8], [152.8, 140.9], [132.3, 152.5],
  [151.7, 181.4], [141.2, 185.8], [148.3, 226.2], [148.4, 220.4], [111.5, 211.9], [116.3, 216.3], [121.1, 220.4], [126.6, 225.2], [131.8, 232],
];

/** Groves, simplified from the map. gap: metres between trees. */
const GROVES = [
  { gap: 10, points: [[82.5, -89.9], [91, -95.4], [95.7, -125.2], [83, -127.4], [77.9, -97.3]] },
  { gap: 10, points: [[73.9, -60.3], [72.5, 4], [83.3, 3.8], [88.3, -70.2], [85.2, -81.2], [56.3, -87.8], [53.4, -64.8]] },
  { gap: 11, points: [[88, 82], [88.1, 129.5], [108.5, 165.4], [113, 164.8], [120, 117.9], [114.7, 95.6], [108.9, 81.3]] },
  { gap: 11, points: [[69.3, 113], [35.3, 108.6], [24.6, 133.4], [25.9, 154.5], [71.5, 156.9], [87.6, 137.7], [83.7, 102.6]] },
  { gap: 13, points: [[140.7, 16.5], [172.6, 20.3], [183.9, -77.6], [169.8, -36], [142.7, -51.1]] },
  { gap: 12, points: [[24.2, 159.8], [25.3, 215.8], [94.8, 227.3], [139.6, 239.9], [109.6, 181.4], [76.8, 167.5]] },
  { gap: 11, points: [[-73.2, -103.8], [-11.1, -138.7], [-13, -157.8], [-31.5, -161.5], [-58.8, -166.9], [-70.3, -146], [-79.4, -123.2]] },
  { gap: 12, points: [[-26.1, 222.3], [-23.4, 152.8], [-119.7, 135.3], [-130.9, 149.7], [-137.7, 196], [-74.2, 196], [-59.1, 218.5]] },
  { gap: 9, needles: true, points: [[-120.4, 82.7], [-102.3, 89.6], [-93, 73.8], [-114.8, 57.1]] },
  { gap: 9, needles: true, points: [[-93, 73.8], [-82, 33.2], [-106.6, 27.5], [-111.2, 57.2]] },
  { gap: 11, points: [[-109.3, 132.2], [-77.9, 138.1], [-73.3, 95.9], [-82.3, 104], [-115.8, 114]] },
  { gap: 9, points: [[-98, 28.8], [-83.7, 27], [-79.9, 5], [-96.3, 3.2]] },
  { gap: 11, points: [[-77.1, 138.2], [-23.3, 148.4], [-27, 109.6], [-68.5, 103.2]] },
  { gap: 11, points: [[96.3, -98.6], [139.6, -91.6], [161.7, -108.6], [124.3, -147.6], [97.7, -136.4]] },
  { gap: 11, points: [[20.7, 221.2], [20.2, 159.4], [-16.8, 153.6], [-19.2, 188.9], [-5.3, 218.7]] },
  { gap: 11, points: [[136.3, 87.7], [165.2, 90.3], [173.6, 25.4], [140.4, 19.3]] },
  { gap: 9, points: [[71, 22.2], [84.6, 25], [84.7, 95.3], [73.9, 88], [68.9, 58.1]] },
  { gap: 11, points: [[-18.7, 148.8], [15.6, 153.3], [0, 122.8], [-11.3, 110.5]] },
  { gap: 11, points: [[88, 72.9], [99.5, 73.2], [100.1, 23.9], [87.9, 23.4]] },
  { gap: 11, points: [[88.7, 12.1], [92.1, -76.8], [109.4, -75.4], [111.5, 12.9]] },
  { gap: 12, points: [[115.2, 85.5], [129.9, 86], [138.5, -53.7], [114, -57.7]] },
];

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

export const TREES = [];
const plant = (east, north, needles) => {
  if (!free(east, north) || TREES.some((t) => Math.hypot(t.east - east, t.north - north) < 5.5)) return;
  TREES.push({ east, north, needles, size: 0.8 + 0.45 * chance(east, north, 3), turn: chance(east, north, 4) * 6.28 });
};
for (const [east, north] of MAPPED) plant(east, north, false);
for (const { gap, needles, points } of GROVES) {
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  for (let x = Math.min(...xs) + gap / 2; x < Math.max(...xs); x += gap) {
    for (let y = Math.min(...ys) + gap / 2; y < Math.max(...ys); y += gap) {
      const east = x + (chance(x, y, 1) - 0.5) * gap * 0.7;
      const north = y + (chance(x, y, 2) - 0.5) * gap * 0.7;
      if (insidePolygon(points, east, north)) plant(east, north, needles ? chance(x, y, 5) < 0.8 : chance(x, y, 5) < 0.14);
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

export function buildTrees(s, m) {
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
