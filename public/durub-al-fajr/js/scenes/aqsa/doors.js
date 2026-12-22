// The doors that open and close. The door itself is the city's own (kit.door in game.js): the same
// swing, the same reach and the same way of blocking the visitor. Only the look of a leaf is drawn here.
//
// Each leaf is one mesh, so an ordinary double door costs two draw calls, and only near the visitor.
import { face, panel, star } from "./shapes.js";

const THICK = 0.08;
export const SILL = 0.05; // the leaves hang above the threshold
const JAMB = 0.07; // an open leaf stands this far from the side of the opening

/** One leaf from its hinge at x = 0 towards side * width: a frame, two panels with eight-pointed stars. */
export function leaf(s, width, height, side, m) {
  const [z, w] = [THICK / 2, width - 0.012];
  const [a, b] = side > 0 ? [0, w] : [-w, 0];
  const middle = (a + b) / 2;
  for (const front of [1, -1]) {
    const at = (depth) => front * (z + depth);
    panel(s, a, b, 0, height, at(0), m.timber);
    for (const [y, h] of [[0.27, 0.36], [0.7, 0.34]]) {
      const [x, tall] = [w * 0.36, (height * h) / 2];
      panel(s, middle - x, middle + x, height * y - tall, height * y + tall, at(0.012), m.gilt);
      panel(s, middle - x + 0.05, middle + x - 0.05, height * y - tall + 0.05, height * y + tall - 0.05, at(0.022), m.timber);
      star(s, middle, height * y, at(0.034), w * 0.2, m.gilt);
    }
    // The plate of the handle, by the meeting edge.
    const plate = side * (w - 0.09);
    panel(s, plate - 0.035, plate + 0.035, 0.98, 1.3, at(0.03), m.gilt);
  }
  for (const x of [a, b]) face(s, [[x, 0, -z], [x, 0, z], [x, height, z], [x, height, -z]], m.timber);
  for (const y of [0, height]) face(s, [[a, y, -z], [b, y, -z], [b, y, z], [a, y, z]], m.timber);
}

/** A double door across an opening of this half width, at x and z of the current frame. */
export function openable(s, m, id, x, z, half, height) {
  s.at(x, SILL, z, 0, () => s.door(s, id, (half - JAMB) * 2, height, m, true, false, leaf));
  // Narrow posts close the gap that lets an open leaf stand clear of the wall.
  for (const side of [-1, 1]) s.box(x + side * (half - JAMB / 2), (height + SILL) / 2, z, JAMB, height + SILL, THICK, m.timber);
}

/** The same leaves, shut for good: no hinges, nothing to press. */
export function shut(s, m, x, z, half, height) {
  for (const side of [-1, 1]) s.at(x - side * half, SILL, z, 0, () => leaf(s, half, height, side, m));
}

/** The two doors nearest to a place: what the engine's shader has room for (4 doors, 5 leaves). */
export function nearestDoors(doors, { x, z }) {
  let [first, second] = [null, null];
  let [d1, d2] = [Infinity, Infinity];
  for (const door of doors) {
    const d = (door.center.x - x) ** 2 + (door.center.z - z) ** 2;
    if (d < d1) [first, d1, second, d2] = [door, d, first, d1];
    else if (d < d2) [second, d2] = [door, d];
  }
  return [first, second].filter(Boolean);
}
