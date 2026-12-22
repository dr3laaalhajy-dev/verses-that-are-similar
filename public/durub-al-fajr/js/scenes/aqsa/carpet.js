// Prayer rows. Every carpet in the scene is marked by this one function, so that all rows are
// square to the direction of the Kaaba (157.3 degrees) whatever the axis of the building.
import { QIBLA_BEARING, bearingToDirection } from "../qibla.js";
import { face } from "./shapes.js";

export const CARPET_BEARING = QIBLA_BEARING;
const ROW = 1.25; // from one row to the next
const NICHE = 0.66; // from one niche to the next along a row
const WIDTH = 0.11; // thinner lines break into dashes on a phone

/**
 * Draws the rows inside a convex room, around the current origin, which must not be turned.
 * niches: draws a row of small prayer niches of this material between the lines instead.
 * sides: [bearing of the wall, distance from the origin]; hole: radius left free in the middle.
 */
export function prayerRows(s, material, sides, hole = 0, niches = null) {
  const [fx, fz] = bearingToDirection(CARPET_BEARING); // the way people face
  const [rx, rz] = [-fz, fx]; // along the row
  const walls = sides.map(([bearing, distance]) => [...bearingToDirection(bearing), distance]);
  const reach = Math.max(...sides.map(([, distance]) => distance)) * 1.5;
  const line = (d, from, to) => {
    if (to - from < 0.4) return;
    const at = (t, w) => [fx * (d + w) + rx * t, 0.035, fz * (d + w) + rz * t];
    face(s, [at(from, -WIDTH / 2), at(to, -WIDTH / 2), at(to, WIDTH / 2), at(from, WIDTH / 2)], material);
  };
  const span = (d) => {
    let [from, to] = [-reach * 2, reach * 2];
    for (const [nx, nz, distance] of walls) {
      const slope = rx * nx + rz * nz;
      const left = distance - d * (fx * nx + fz * nz);
      if (slope > 1e-6) to = Math.min(to, left / slope);
      else if (slope < -1e-6) from = Math.max(from, left / slope);
    }
    return [from, to];
  };
  for (let d = -reach; d < reach; d += ROW) {
    const [from, to] = span(d);
    if (niches) {
      const next = span(d + ROW);
      const [first, last] = [Math.max(from, next[0]), Math.min(to, next[1])];
      for (let k = Math.ceil(first / NICHE + 0.5); (k + 0.5) * NICHE < last; k++) {
        const at = ([t, w]) => [fx * (d + w) + rx * (k * NICHE + t), 0.04, fz * (d + w) + rz * (k * NICHE + t)];
        face(s, [[-0.26, 0.17], [0.26, 0.17], [0.26, 0.82], [0, 1.08], [-0.26, 0.82]].map(at), niches);
      }
      continue;
    }
    if (Math.abs(d) < hole) {
      const gap = Math.sqrt(hole * hole - d * d);
      line(d, from, -gap);
      line(d, gap, to);
    } else line(d, from, to);
  }
}
