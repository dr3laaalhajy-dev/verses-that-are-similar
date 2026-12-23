// What is seen over the compound walls: the Old City to the north, west and south-west, the Kidron
// valley and the Mount of Olives to the east. For looking at only: the visitor stays inside.
//
// From sources: outlines of 3127 buildings, the wall of the Old City, the main roads, the cemeteries and
// the trees marked one by one (OpenStreetMap); heights of the ground (Terrain Tiles, from SRTM). See surroundings-data.js.
//
// ESTIMATED: the height of nearly every building (the map gives it for 21 of them): 4 to 11 m by
// the size of the outline, 11 to 14 m for public buildings; which old houses carry a low dome; all
// windows; colours of the roofs and which small houses have a tiled one (about one in seven); the
// single tombs; the low walls of the digs south of the compound; the walled-up gates in its southern wall; height of the Old City wall (11 m); every measure of the towers and
// domes in LANDMARKS except the 64 m tower, whose height is on the map.
//
// Decisions for this scene: towers and domes around the compound are plain shapes of their kind, in
// stone and grey, with nothing on top of them: no emblem of any faith, no sign, no text.
import { BUILDINGS, CEMETERIES, CITY_WALLS, GROUND, ROADS, TREES_OUTSIDE } from "./surroundings-data.js";
import { WALLS, insidePolygon } from "./plan.js";
import { archPanel, ground, panel, turned } from "./shapes.js";

const CELL = 720; // side of the squares that are drawn, or skipped, as one piece
const cellOf = (east, north) => `always:town-${Math.floor(east / CELL)}-${Math.floor(north / CELL)}`;
const NEAR_CELL = 72; // windows are loaded in smaller squares, only close to the visitor (a radius over 55 m would keep them loaded)
const WINDOWS_WITHIN = 330; // from the middle of the compound; beyond it they are too small to see

/** The same "chance" for the same place every time. */
const chance = (a, b, salt) => {
  const v = Math.sin(a * 12.9898 + b * 78.233 + salt * 37.719) * 43758.5453;
  return v - Math.floor(v);
};

/** Buildings as { top, foot, roof, points: [east, north][] }, in metres. */
export function readBuildings() {
  return BUILDINGS.split(";").map((row) => {
    const n = row.split(" ").map((v) => v / 2);
    const points = [];
    let [east, north] = [0, 0];
    for (let i = 3; i < n.length; i += 2) points.push([(east += n[i]), (north += n[i + 1])]);
    return { top: n[0], foot: n[1], roof: n[2] * 2, points };
  });
}

const area = (points) =>
  points.reduce((sum, [x, y], i) => {
    const [px, py] = points.at(i - 1);
    return sum + (px * y - x * py) / 2;
  }, 0);

function land(s, m) {
  const { xs, ys, cover } = GROUND;
  const kinds = cover.split("|");
  const paint = { c: m.townGround, e: m.hill, g: m.hillGreen, s: m.graves };
  const block = 36;
  for (let j0 = 0; j0 < ys.length - 1; j0 += block) {
    for (let i0 = 0; i0 < xs.length - 1; i0 += block) {
      const [w, h] = [Math.min(block, xs.length - 1 - i0), Math.min(block, ys.length - 1 - j0)];
      s.near(`always:land-${i0}-${j0}`, () => s.grid(w, h, (u, v, i, j) => {
        const [x, y] = [xs[i0 + i], ys[j0 + j]];
        return { p: [x, HEIGHTS[j0 + j][i0 + i], -y], uv: [x / m.hill.su, y / m.hill.sv], m: paint[kinds[j0 + j][i0 + i]] };
      }, m.hill));
    }
  }
}

/** Upright faces around an outline. */
function shell(s, points, foot, top, material) {
  let along = 0;
  points.forEach(([ax, ay], i) => {
    const [bx, by] = points[(i + 1) % points.length];
    const length = Math.hypot(bx - ax, by - ay);
    if (length < 0.1) return;
    const uv = [[along, foot], [along + length, foot], [along + length, top], [along, top]].map(([u, v]) => [u / material.su, v / material.sv]);
    s.poly([[ax, foot, -ay], [bx, foot, -by], [bx, top, -by], [ax, top, -ay]], material, [(by - ay) / length, 0, (bx - ax) / length], uv);
    along += length;
  });
}

const convex = (points) =>
  points.every(([bx, by], i) => {
    const [ax, ay] = points.at(i - 1);
    const [cx, cy] = points[(i + 1) % points.length];
    return (bx - ax) * (cy - by) - (by - ay) * (cx - bx) > -0.01;
  });

function building(s, m, { top, foot, roof, points }) {
  const size = area(points);
  const east = points.reduce((sum, p) => sum + p[0], 0) / points.length;
  const north = points.reduce((sum, p) => sum + p[1], 0) / points.length;
  if (roof === 2 && size > 35 && size < 260 && convex(points) && chance(east, north, 7) < 0.14) roof = 1;
  const pick = chance(east, north, 1);
  const away = Math.hypot(east, north);
  const stone = m.town[Math.floor(pick * m.town.length)];
  s.near(cellOf(east, north), () => {
    shell(s, points, foot, top, stone);
    if (roof === 1) {
      // Tiles over a pitched roof: every edge rises to the middle.
      const rise = Math.min(4, Math.sqrt(size) * 0.22);
      points.forEach((a, i) => {
        const b = points[(i + 1) % points.length];
        s.poly([[a[0], top, -a[1]], [b[0], top, -b[1]], [east, top + rise, -north]], m.tiles, null, [[0, 0], [Math.hypot(b[0] - a[0], b[1] - a[1]) / 3, 0], [1, 2]]);
      });
      return;
    }
    // Flat roofs lie a little below the edge of the walls, so that near ones show a parapet.
    const level = away < 330 ? top - 0.7 : top;
    const paint = m.roofs[Math.floor(chance(east, north, 2) * m.roofs.length)];
    if (points.length < 9 && convex(points)) s.poly(points.map(([x, y]) => [x, level, -y]), paint, [0, 1, 0], points.map(([x, y]) => [x / paint.su, y / paint.sv]));
    else ground(s, [points], level, paint);
    if (roof === 2 && size > 28 && size < 170 && chance(east, north, 3) < 0.3) {
      const r = Math.min(3.4, Math.sqrt(size) * 0.3);
      turned(s, east, level, -north, [[0, r], [r * 0.32, r * 0.93], [r * 0.58, r * 0.62], [r * 0.7, 0.05]], m.roofs[0], 9, true);
    }
  });
  if (away < WINDOWS_WITHIN) windows(s, m, points, foot, top);
}

/** Dark windows with a pale sill, in rows a storey apart. */
function windows(s, m, points, foot, top) {
  points.forEach(([ax, ay], i) => {
    const [bx, by] = points[(i + 1) % points.length];
    const length = Math.hypot(bx - ax, by - ay);
    const count = Math.floor(length / 3.4);
    if (!count) return;
    const [dx, dy] = [(bx - ax) / length, (by - ay) / length];
    for (let k = 0; k < count; k++) {
      const at = ((k + 0.5) / count) * length;
      s.near(`town-${Math.floor((ax + dx * at) / NEAR_CELL)}-${Math.floor((ay + dy * at) / NEAR_CELL)}`, () => {
        for (let y = top - 2.9, row = 0; row < 2 && y > foot + 2; y -= 3.1, row++) {
          if (chance(ax + k, ay + row, 4) < 0.25) continue;
          const plate = (half, low, high, out, material) => {
            const p = (t) => [ax + dx * t + dy * out, -(ay + dy * t - dx * out)];
            const [[x0, z0], [x1, z1]] = [p(at - half), p(at + half)];
            s.poly([[x0, low, z0], [x1, low, z1], [x1, high, z1], [x0, high, z0]], material, [dy, 0, dx], [[0, 0], [half, 0], [half, 1], [0, 1]]);
          };
          plate(0.62, y - 0.12, y + 1.62, 0.04, m.light);
          plate(0.45, y, y + 1.5, 0.07, m.glass);
        }
      });
    }
  });
}

function cityWall(s, m) {
  for (const line of CITY_WALLS) {
    for (let i = 1; i < line.length; i++) {
      const [ax, ay, az] = line[i - 1];
      const [bx, by, bz] = line[i];
      const length = Math.hypot(bx - ax, by - ay);
      if (length < 1) continue;
      s.near(cellOf((ax + bx) / 2, (ay + by) / 2), () => s.at((ax + bx) / 2, 0, -(ay + by) / 2, Math.atan2(by - ay, bx - ax), () => {
        const foot = Math.min(az, bz) - 3;
        s.box(0, (foot + Math.max(az, bz) + 11) / 2, 0, length + 1.5, Math.max(az, bz) + 11 - foot, 2.4, m.town[0]);
      }));
    }
  }
}

/** A plain tower: square or round shaft, a wider gallery, and a cap. */
const tower = (east, north, foot, height, width, cap, sides = 4) => ({ kind: "tower", east, north, foot, height, width, cap, sides });
const dome = (east, north, foot, radius, height, white) => ({ kind: "dome", east, north, foot, radius, height, white });
/** Well-known outlines on the horizon. foot: height of the ground or the roof it stands on. */
export const LANDMARKS = [
  // On the Mount of Olives; the first is 64 m high on the map.
  tower(1165.8, 126.6, 63, 64, 9, "spire"),
  tower(1325, 940, 73, 55, 11, "spire"),
  dome(912, 101, 73, 3.6, 3.4),
  dome(616, -1, 29, 3.6, 5.5),
  dome(526, 94, 24, 3.2, 7), dome(520, 88, 23, 1.8, 5), dome(532, 100, 23, 1.8, 5), dome(520, 100, 23, 1.8, 5), dome(532, 88, 23, 1.8, 5),
  // In and around the Old City.
  dome(-563, 40, 41, 10.5, 10), dome(-528, 38, 41, 6, 7),
  dome(-384, -296, 34, 8, 9, true),
  tower(-441, -8, 18, 46, 8, "spire"),
  tower(-775, 122, 44, 45, 6, "spire"),
  tower(-612, -690, 33, 34, 11, "cone", 12),
  tower(38, 690, 18, 32, 11, "flat", 8),
  // Minarets of the neighbourhood.
  tower(-541, -20, 22, 30, 4.2, "round"), tower(-560, 78, 24, 30, 4.2, "round"), tower(-700, -228, 34, 34, 5, "round", 10),
  tower(-300, 330, 4, 24, 4, "round"), tower(-255, 60, 6, 24, 4, "round"), tower(905, 118, 70, 20, 3.6, "round"),
];

function landmarks(s, m) {
  for (const it of LANDMARKS) {
    s.near(cellOf(it.east, it.north), () => s.at(it.east, it.foot, -it.north, 0.17, () => {
      if (it.kind === "dome") {
        const { radius: r, height: h } = it;
        turned(s, 0, 0, 0, [[-6, r * 0.96], [h * 0.35, r * 0.96]], m.town[1], 14);
        turned(s, 0, h * 0.35, 0, Array.from({ length: 7 }, (_, i) => [r * 0.92 * Math.sin((i / 6) * 1.55), r * Math.cos((i / 6) * 1.55)]), it.white ? m.roofs[0] : m.lead, 16, true);
        return;
      }
      const { height: h, width: w, cap, sides } = it;
      const r = sides === 4 ? w * 0.707 : w / 2;
      const turnedSquare = (profile, material) => s.at(0, 0, 0, sides === 4 ? Math.PI / 4 : 0, () => turned(s, 0, 0, 0, profile, material, sides));
      const body = { spire: 0.76, cone: 0.7, flat: 1, round: 0.8 }[cap] * h;
      turnedSquare([[-6, r], [body, r * 0.92]], m.town[1]);
      turnedSquare([[body - 0.6, r * 1.02], [body, r * 1.16], [body + 0.9, r * 1.16], [body + 0.9, 0.1]], m.town[2]);
      for (let k = 0; k < 4; k++) s.at(0, 0, 0, (k * Math.PI) / 2, () => s.box(0, body - h * 0.1, r * (sides === 4 ? 0.69 : 0.97), w * 0.24, h * 0.09, 0.3, m.glass));
      if (cap === "spire") turnedSquare([[body + 0.9, r * 0.9], [h, 0.06]], m.lead);
      if (cap === "cone") turnedSquare([[body + 0.9, r * 1.1], [h, 0.1]], m.lead);
      if (cap === "round") {
        turned(s, 0, 0, 0, [[body + 0.9, r * 0.66], [h * 0.93, r * 0.62]], m.town[1], 8);
        turned(s, 0, h * 0.93, 0, [[0, r * 0.68], [r * 0.45, r * 0.5], [r * 0.72, 0.04]], m.lead, 8, true);
      }
    }));
  }
}

function trees(s, m) {
  for (const [east, north, foot] of TREES_OUTSIDE) {
    const size = 0.85 + 0.5 * chance(east, north, 5);
    s.near(cellOf(east, north), () => {
      turned(s, east, foot - 1, -north, [[0, 0.3], [2.8, 0.2]], m.bark, 3);
      const paint = chance(east, north, 6) < 0.5 ? m.farLeaves : m.farLeavesDark;
      turned(s, east, foot, -north, [[1.4, 0.1], [2.6 * size, 2.1 * size], [4.4 * size, 1.9 * size], [5.8 * size, 0.1]], paint, 6, true);
    });
  }
}

const HEIGHTS = GROUND.heights.split(";").map((row) => row.split(" ").map(Number));
/** Height of the land outside the walls. */
export function landAt(east, north) {
  const cell = (list, v) => Math.max(0, Math.min(list.length - 2, list.findIndex((edge) => edge > v) - 1));
  const [i, j] = [cell(GROUND.xs, east), cell(GROUND.ys, north)];
  const u = (east - GROUND.xs[i]) / (GROUND.xs[i + 1] - GROUND.xs[i]);
  const v = (north - GROUND.ys[j]) / (GROUND.ys[j + 1] - GROUND.ys[j]);
  const row = (k) => HEIGHTS[k][i] * (1 - u) + HEIGHTS[k][i + 1] * u;
  return row(j) * (1 - v) + row(j + 1) * v;
}

/** The outer face of the compound walls, down to the land below: great courses of stone. */
function outerFaces(s, m) {
  for (const { side, path } of WALLS) {
    for (let i = 1; i < path.length; i++) {
      const [[ax, ay], [bx, by]] = [path[i - 1], path[i]];
      const length = Math.hypot(bx - ax, by - ay);
      const middle = [(ax + bx) / 2, (ay + by) / 2];
      const [nx, ny] = [(by - ay) / length, -(bx - ax) / length];
      const foot = Math.min(...[0, 0.5, 1].map((t) => landAt(ax + (bx - ax) * t + nx * 6, ay + (by - ay) * t + ny * 6))) - 4;
      s.near(cellOf(...middle), () => s.at(middle[0], 0, -middle[1], Math.atan2(by - ay, bx - ax), () => {
        for (const z of [1.02, -1.02]) panel(s, -length / 2 - 1, length / 2 + 1, foot, 0.3, z, m.megalith);
        if (side !== "south" || length < 90) return;
        // Walled-up gates: one arch, and three together.
        for (const x of length < 100 ? [length / 2 - 34] : []) gateArch(s, m, x, foot + 6);
        if (length < 100) for (const x of [-36, -29, -22]) gateArch(s, m, x, foot + 6);
      }));
    }
  }
}
function gateArch(s, m, x, y) {
  archPanel(s, x, 2.9, y - 6, y + 3.4, 2.9, 1.06, m.town[2]);
  archPanel(s, x, 2.3, y - 6, y + 3.4, 2.3, 1.09, m.town[3]);
}

function roads(s, m) {
  for (const line of ROADS) {
    for (let i = 1; i < line.length; i++) {
      const [[ax, ay], [bx, by]] = [line[i - 1], line[i]];
      const length = Math.hypot(bx - ax, by - ay);
      if (length < 1) continue;
      const [nx, ny] = [(-(by - ay) / length) * 4.5, ((bx - ax) / length) * 4.5];
      const parts = Math.ceil(length / 18);
      const at = (t, w) => {
        const [x, y] = [ax + (bx - ax) * t + nx * w, ay + (by - ay) * t + ny * w];
        return [x, landAt(x, y) + 0.7, -y];
      };
      s.near(cellOf(ax, ay), () => {
        for (let k = 0; k < parts; k++) {
          const [t0, t1] = [k / parts - 0.02, (k + 1) / parts + 0.02];
          s.poly([at(t0, -1), at(t1, -1), at(t1, 1), at(t0, 1)], m.asphalt, [0, 1, 0], [[0, 0], [3, 0], [3, 1.5], [0, 1.5]]);
        }
      });
    }
  }
}

/** A low block of stone, without its underside. */
function block(s, east, north, along, wide, high, turn, material) {
  const [c, k] = [Math.cos(turn), Math.sin(turn)];
  const foot = landAt(east, north) - 0.6;
  const corner = (a, b) => [east + (a * along * c - b * wide * k) / 2, north + (a * along * k + b * wide * c) / 2];
  const points = [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)];
  shell(s, points, foot, foot + 0.6 + high, material);
  s.poly(points.map(([x, y]) => [x, foot + 0.6 + high, -y]), material, [0, 1, 0], points.map(([x, y]) => [x / material.su, y / material.sv]));
}

/** Plain pale slabs, close together near the walls. */
function tombs(s, m) {
  for (const outline of CEMETERIES) {
    const [xs, ys] = [0, 1].map((k) => outline.map((p) => p[k]));
    for (let x = Math.max(170, Math.min(...xs)); x < Math.min(470, Math.max(...xs)); x += 7.5) {
      for (let y = Math.max(-330, Math.min(...ys)); y < Math.min(300, Math.max(...ys)); y += 5) {
        const [east, north] = [x + chance(x, y, 8) * 4, y + chance(x, y, 9) * 2.6];
        if (chance(x, y, 10) < 0.25 || !insidePolygon(outline, east, north)) continue;
        s.near(cellOf(east, north), () => block(s, east, north, 2.6, 1.3, 0.8, 0.1 + 0.3 * chance(x, y, 11), m.tomb));
      }
    }
  }
}

/** The digs below the southern wall: low broken walls of rooms and streets. */
function digs(s, m) {
  for (let x = -60; x < 185; x += 9) {
    for (let y = -345; y < -238; y += 7.5) {
      const [east, north] = [x + chance(x, y, 12) * 2, y + chance(x, y, 13) * 1.5];
      // Between the wall and the road, which both climb to the east.
      if (north > -262 + (east + 60) * 0.13 || north < -345 + Math.max(0, east - 60) * 0.72) continue;
      const turn = 0.17 + (chance(x, y, 14) < 0.5 ? Math.PI / 2 : 0);
      s.near(cellOf(east, north), () => block(s, east, north, 5 + 5 * chance(x, y, 15), 0.8, 0.5 + 1.7 * chance(x, y, 16), turn, m.town[Math.floor(chance(x, y, 17) * 5)]));
    }
  }
}

export function buildSurroundings(s, m) {
  outerFaces(s, m);
  roads(s, m);
  tombs(s, m);
  digs(s, m);
  land(s, m);
  for (const it of readBuildings()) building(s, m, it);
  cityWall(s, m);
  landmarks(s, m);
  trees(s, m);
}
