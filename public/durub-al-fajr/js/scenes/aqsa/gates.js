// The gates of the compound, seen from inside. Places: OpenStreetMap. Which gates are open today, and
// that the Golden Gate (Bab al-Rahma) is walled up: Wikipedia ("Al-Aqsa", "Gates of the Temple Mount").
//
// ESTIMATED: the size and shape of every portal.
// Decision of the project's owner: no gate of the outer wall opens; the leaves are drawn closed.
import { WALLS, terrain } from "./plan.js";
import { archPanel, archWall, facing, panel, turned, voussoirs } from "./shapes.js";

export const GATES = [
  { id: "asbat", at: [146, 249] },
  { id: "hitta", at: [23, 237] },
  { id: "atm", at: [-23, 232] },
  { id: "ghawanima", at: [-157, 214] },
  { id: "nazir", at: [-137, 125] },
  { id: "hadid", at: [-122, 45] },
  { id: "qattanin", at: [-113, -1], grand: true },
  { id: "mathara", at: [-110, -19] },
  { id: "salam", at: [-103.8, -73.5] },
  { id: "silsila", at: [-103, -80.6] },
  { id: "magharba", at: [-87, -178] },
  { id: "rahma", at: [168, 106], double: true },
].map((gate) => ({ ...gate, ...onWall(gate.at) }));

/** The nearest point of the compound wall and the bearing that looks into the compound from it. */
function onWall([east, north]) {
  let best = { distance: Infinity };
  for (const { path } of WALLS) {
    for (let i = 1; i < path.length; i++) {
      const [ax, ay] = path[i - 1];
      const [bx, by] = path[i];
      const [dx, dy] = [bx - ax, by - ay];
      const t = Math.max(0, Math.min(1, ((east - ax) * dx + (north - ay) * dy) / (dx * dx + dy * dy)));
      const [x, y] = [ax + dx * t, ay + dy * t];
      const distance = Math.hypot(x - east, y - north);
      if (distance >= best.distance) continue;
      // Of the two directions square to the wall, the one towards the middle of the compound.
      const inward = dy * (0 - x) - dx * (0 - y) > 0 ? [dy, -dx] : [-dy, dx];
      best = { distance, point: [x, y], inward: (Math.atan2(inward[0], inward[1]) * 180) / Math.PI };
    }
  }
  return best;
}

const WALL_FACE = 0.9;

function doorway(s, m, x, half, spring, rise, front) {
  archPanel(s, x, half, 0, spring, rise, WALL_FACE + 0.04, m.timber, { segments: 10 });
  s.box(x, (spring + rise) / 2 - 0.1, WALL_FACE + 0.08, 0.09, spring + rise - 0.3, 0.08, m.gilt);
  for (const y of [0.7, spring - 0.3]) s.box(x, y, WALL_FACE + 0.07, half * 1.9, 0.1, 0.05, m.gilt);
  voussoirs(s, x, half, spring, rise, 0.4, front + 0.02, m.light, m.rose, { segments: 10 });
}

export function buildGates(s, m) {
  for (const { point, inward, grand, double } of GATES) {
    const [east, north] = point;
    const half = grand ? 2.3 : double ? 1.9 : 1.6;
    const spring = grand ? 3.4 : 2.7;
    const rise = half * 1.1;
    const front = grand ? 2.5 : 1.8;
    const centres = double ? [-2.5, 2.5] : [0];
    const wide = half + (grand ? 1.6 : 1) + (double ? 2.5 : 0);
    const top = grand ? 7.2 : 5.5;
    s.at(east, terrain(east, -north), -north, facing(inward), () => {
      const openings = centres.map((x) => ({ a: x - half, b: x + half }));
      archWall(s, { from: -wide, to: wide, openings, spring, rise, top, front, back: WALL_FACE - 0.2, material: m.honey, soffit: m.light, segments: 10 });
      for (const side of [-1, 1]) s.box(side * wide, top / 2, (front + WALL_FACE) / 2, 0.16, top, front - WALL_FACE + 0.1, m.light);
      s.box(0, top + 0.1, (front + WALL_FACE) / 2, wide * 2 + 0.4, 0.2, front - WALL_FACE + 0.4, m.coping);
      for (const x of centres) doorway(s, m, x, half, spring, rise, front);
      if (grand) for (let i = 0; i < 9; i += 2) for (const side of [-1, 1]) panel(s, side * wide - (side > 0 ? 1.4 : 0), side * wide + (side > 0 ? 0 : 1.4), i * 0.42, (i + 1) * 0.42, front + 0.015, m.rose);
      if (double) {
        for (const x of centres) turned(s, x, top + 0.2, -0.6, [[0, 2.1], [0.7, 2.05], [1.4, 1.55], [1.9, 0.8], [2.1, 0.02]], m.coping, 20, true);
        s.box(0, top / 2 + 0.6, -0.6, wide * 2, top + 1.2, 2.6, m.honey);
      }
      // Solid between and beside the openings.
      const edges = [-wide, ...openings.flatMap(({ a, b }) => [a, b]), wide];
      for (let i = 0; i < edges.length; i += 2) {
        const [a, b] = [edges[i], edges[i + 1]];
        s.rect((a + b) / 2, (front + WALL_FACE) / 2, b - a, front - WALL_FACE, -1, 6);
      }
    });
  }
}
