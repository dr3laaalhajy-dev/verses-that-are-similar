// What the visitor walks on, and how it sounds. The sounds are the three footsteps of the city
// (game.js): stone and wood are its recordings, "carpet" is its soft thud, made without any file. Earth has its own (steps.js).
import { ROCK, QIBLI } from "../settings.js";
import { STAIR_FOOT, STAIR_HEAD, caveFloor, toCave } from "./cave.js";
import { PLATFORM, STAIRS, insidePolygon } from "./plan.js";
import { ROOM } from "./qibli-mosque.js";
import { FLOWER_BEDS, GROVES } from "./trees-data.js";

/** Surface to footstep. Where the city has no sound of its own for a surface, the nearest one. */
export const STEP_SOUNDS = {
  paving: "stone",
  marble: "stone", // nearest
  stairs: "stone", // nearest
  carpet: "carpet",
  cave: "carpet", // its floor is laid with carpet
  wood: "wood",
  earth: "earth", // its own, in steps.js
};
export const stepSound = (surface) => (Object.hasOwn(STEP_SOUNDS, surface) ? STEP_SOUNDS[surface] : "stone");

const RAD = Math.PI / 180;
const [SIN, COS] = [Math.sin(QIBLI.bearing * RAD), Math.cos(QIBLI.bearing * RAD)];
const EARTH = [...GROVES.map((g) => g.points), ...FLOWER_BEDS].map((points) => {
  const [xs, ys] = [0, 1].map((k) => points.map((p) => p[k]));
  return { points, x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
});

/** How far out a point lies towards the nearest of the eight walls; the middle of the Dome of the Rock is 0. */
function insideRock(dx, dy) {
  let most = 0;
  for (let k = 0; k < 4; k++) {
    const a = (ROCK.bearing + k * 45) * RAD;
    most = Math.max(most, Math.abs(dx * Math.sin(a) + dy * Math.cos(a)));
  }
  return most;
}

/** Depth from the front of the Qibli mosque and distance from its axis. */
function inQibli(east, north) {
  const [dx, dy] = [east - QIBLI.east, north - QIBLI.north];
  return [dx * SIN + dy * COS, Math.abs(dx * COS - dy * SIN)];
}
const underQibliRoof = (depth, across) => depth > ROOM.porch && depth < QIBLI.depth && across < QIBLI.half;

/** Is this point inside the Qibli mosque or the Dome of the Rock, its cave included? Their doorways count. */
export const indoorsAt = (x, z) => insideRock(x - ROCK.east, -z - ROCK.north) < ROCK.apothem || underQibliRoof(...inQibli(x, -z));

/** The surface under a point of the scene. The engine asks for it at every step. */
export function surfaceAt(x, z) {
  const [east, north] = [x, -z];
  if (caveFloor(x, z) !== null) {
    const [along] = toCave(x, z);
    return along > STAIR_FOOT && along < STAIR_HEAD ? "stairs" : "cave";
  }
  const wall = insideRock(east - ROCK.east, north - ROCK.north);
  if (wall < ROCK.apothem) return wall < ROCK.apothem - 1.3 ? "carpet" : "marble";
  const [depth, across] = inQibli(east, north);
  if (underQibliRoof(depth, across)) return depth > ROOM.from && across < ROOM.half ? "carpet" : "marble";
  for (const stair of STAIRS) {
    const [u, v] = stair.local(east, north);
    if (u > stair.head && u < stair.foot && Math.abs(v) <= stair.width / 2) return "stairs";
  }
  for (const { points, x0, x1, y0, y1 } of EARTH) {
    if (east > x0 && east < x1 && north > y0 && north < y1 && insidePolygon(points, east, north)) return insidePolygon(PLATFORM, east, north) ? "paving" : "earth";
  }
  return "paving";
}
