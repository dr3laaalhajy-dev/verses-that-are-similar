// Where everything stands in the compound, and how high the ground is under the visitor.
// Map points are [east, north] in metres from 31.7780 N, 35.2354 E.
//
// Source of the outlines: (c) OpenStreetMap contributors, ODbL.
// ESTIMATED (no reliable figure was found, chosen to fit photographs and the map):
//   - the northern ground lies 2 m above the southern: the mapped northern stairs are only 4 m
//     long, the southern 12 m, so they cannot climb the same height;
//   - the height of the compound walls;
//   - the number of arches in each arcade: the arcades have 2 to 4 columns, so 3 to 5 arches
//     (Wikipedia, "Al-Mawazin"); each is given the number that suits its mapped width.

import { caveFloor } from "./cave.js";

/** The platform of the Dome of the Rock is about 4 m above the courtyard (Madain Project). */
export const PLATFORM_HEIGHT = 4;

export const PLATFORM = [
  [73.5, -49.4], [73.7, -60.1], [53.4, -64.8], [53.3, -53.1], [53, -51.5], [46.8, -52.6], [40.2, -53.6],
  [40.5, -55.2], [10.7, -60.3], [10.4, -58.6], [3.5, -59.7], [-3.4, -60.9], [-3.1, -62.6], [-17, -65.3],
  [-19.7, -65.8], [-30.5, -67.8], [-31.4, -62.8], [-48.6, -66.1], [-48.8, -64.8], [-52.8, -65.6],
  [-54.6, -56], [-56.8, -56.4], [-57.8, -51.1], [-63.5, -21], [-44.9, -17.8], [-42.7, -17.3], [-45.8, -2.8],
  [-48, -3.3], [-66.4, -7.2], [-68.6, 3.8], [-72.9, 25.6], [-70.4, 26.1], [-71.2, 30.2], [-73.7, 29.8],
  [-83.9, 74.9], [-81.6, 75.2], [-81.8, 77.1], [-66.1, 79.1], [-68.2, 95.6], [-31.3, 100.2], [-30.9, 96.7],
  [-25.4, 97.3], [-25.9, 100.9], [-13.4, 102.5], [10.8, 105.5], [11.2, 102.9], [18.5, 103.8], [18.2, 106.4],
  [28.1, 107.6], [69.3, 112.9], [69, 63.2], [68.9, 58], [70.2, 58], [71, 22.2], [69.9, 22.1], [70.4, 4],
  [72.5, 4], [73.4, -44],
];

/**
 * The eight arcades, each at the head of a staircase. at: centre; out: bearing of the way down;
 * run: length of the stairs on the map.
 */
export const ARCADES = [
  { id: "south", at: [3.6, -60.6], width: 14, depth: 1.7, out: 170.2, run: 12.3, arches: 4 },
  { id: "southeast", at: [46.75, -53.35], width: 13, depth: 1.6, out: 170.4, run: 11.5, arches: 3 },
  { id: "southwest", at: [-54.8, -61], width: 9.9, depth: 2.2, out: 259, run: 9.8, arches: 3 },
  { id: "west", at: [-45.4, -10.3], width: 14.9, depth: 2.2, out: 258, run: 18.9, arches: 4 },
  { id: "northwest", at: [-68.4, 87.2], width: 16.6, depth: 2.4, out: 262.8, run: 15.7, arches: 4 },
  { id: "north", at: [-19.8, 102.75], width: 12.6, depth: 2.1, out: 352.8, run: 4, arches: 3 },
  { id: "northeast", at: [23, 108.1], width: 10, depth: 2.2, out: 353, run: 4, arches: 3 },
  { id: "east", at: [71.1, 13.1], width: 18.2, depth: 1.9, out: 89, run: 14.7, arches: 5 },
];
/** OpenStreetMap gives every arcade a height of 6 m. */
export const ARCADE_HEIGHT = 6;

/** The compound walls. height is estimated. */
export const WALLS = [
  {
    side: "north", height: 8,
    path: [[157, 255], [143.3, 253.3], [74.4, 246.1], [20.1, 240.5], [-27.5, 235], [-81.9, 229.4], [-153.9, 222.1], [-160.4, 217.8]],
  },
  {
    side: "west", height: 8,
    path: [
      [-160.4, 217.8], [-155.2, 197.7], [-141.1, 127.5], [-130, 68.8], [-118.5, 6.2], [-113.8, -19.8], [-105.7, -71.9],
      [-103.5, -86.3], [-98, -116.9], [-92.3, -153.7], [-86, -185.2], [-77.8, -230.6], [-73.5, -258.5],
    ],
  },
  { side: "south", height: 6, path: [[-73.5, -258.5], [-38.3, -252.5], [37.6, -239.1], [107, -227], [204, -213]] },
  {
    side: "east", height: 6,
    path: [[204, -213], [180, 20], [171, 99], [174, 99], [172, 116], [169, 117], [165, 162], [157, 230], [159, 232], [157, 255]],
  },
];

const RAD = Math.PI / 180;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth = (a, b, v) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/** The courtyard itself. */
export const terrain = (x, z) => 2 * smooth(30, 95, -z);

export function insidePolygon(polygon, east, north) {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [ax, ay] = polygon[i];
    const [bx, by] = polygon[j];
    if (ay > north !== by > north && east < ((bx - ax) * (north - ay)) / (by - ay) + ax) inside = !inside;
  }
  return inside;
}

/** The staircases in their own axes: u runs down the stairs from the arcade's centre, v across. */
export const STAIRS = ARCADES.map((arcade) => {
  const sin = Math.sin(arcade.out * RAD);
  const cos = Math.cos(arcade.out * RAD);
  const head = arcade.depth / 2;
  const foot = head + arcade.run;
  const [e, n] = arcade.at;
  const bottom = terrain(e + sin * foot, -(n + cos * foot));
  const local = (east, north) => {
    const dx = east - e;
    const dy = north - n;
    return [dx * sin + dy * cos, dx * cos - dy * sin];
  };
  const heightAt = (u) => (u <= head ? PLATFORM_HEIGHT : PLATFORM_HEIGHT + ((bottom - PLATFORM_HEIGHT) * (u - head)) / arcade.run);
  return { ...arcade, head, foot, bottom, local, heightAt };
});

/** Height of the ground, the stairs or the platform. The engine asks for it at every step. */
export function groundHeight(x, z) {
  let height = terrain(x, z);
  for (const stair of STAIRS) {
    const [u, v] = stair.local(x, -z);
    if (Math.abs(v) <= stair.width / 2 && u >= -stair.head - 1 && u <= stair.foot) height = Math.max(height, stair.heightAt(u));
  }
  if (height < PLATFORM_HEIGHT && insidePolygon(PLATFORM, x, -z)) height = PLATFORM_HEIGHT;
  return height + (caveFloor(x, z) ?? 0);
}
