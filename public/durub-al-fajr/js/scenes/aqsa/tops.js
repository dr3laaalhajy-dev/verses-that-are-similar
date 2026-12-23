// How high the buildings are for a bird: over each point, the top of what is built there. The figures are
// those of the files that draw the buildings; small porches and finials are left out.
import { QIBLI, ROCK } from "../settings.js";
import { CHAIN } from "./dome-of-the-chain.js";
import { DOME_OUTLINE } from "./dome-of-the-rock.js";
import { MINARETS } from "./minarets.js";
import { ARCADE_HEIGHT, PLATFORM_HEIGHT, STAIRS, insidePolygon, terrain } from "./plan.js";
import { NEIGHBOURS, NEIGHBOUR_HEIGHT } from "./qibli-mosque.js";

const RAD = Math.PI / 180;
/** Height of a round dome at a distance from its middle. */
const cap = (radius, foot, tall, r) => foot + tall * Math.sqrt(Math.max(0, 1 - (r / radius) ** 2));
const DOME = DOME_OUTLINE.at(1)[1];

function rock(east, north) {
  const [dx, dy] = [east - ROCK.east, north - ROCK.north];
  const r = Math.hypot(dx, dy);
  if (r > 26) return -Infinity;
  if (r < DOME + 0.3) return ROCK.floor + cap(DOME + 0.3, 20, 13.5, r);
  let out = 0;
  for (let k = 0; k < 4; k++) out = Math.max(out, Math.abs(dx * Math.sin((ROCK.bearing + k * 45) * RAD) + dy * Math.cos((ROCK.bearing + k * 45) * RAD)));
  return out < ROCK.apothem + 0.3 ? ROCK.floor + 13.4 : -Infinity;
}

const [SIN, COS] = [Math.sin(QIBLI.bearing * RAD), Math.cos(QIBLI.bearing * RAD)];
function qibli(east, north) {
  const [dx, dy] = [east - QIBLI.east, north - QIBLI.north];
  const depth = dx * SIN + dy * COS;
  const across = Math.abs(dx * COS - dy * SIN);
  if (depth < -0.3 || depth > QIBLI.depth + 0.3 || across > QIBLI.half + 0.3) return -Infinity;
  const r = Math.hypot(depth - QIBLI.dome, across);
  if (r < 7.8) return cap(7.8, 24.4, 9.6, r);
  if (Math.max(Math.abs(depth - QIBLI.dome), across) < 7.8) return 20;
  return across < QIBLI.aisle + 0.8 && depth > 5.5 ? 19.7 - across * 0.45 : 12.3;
}

/** The top of a closed building, which a bird cannot enter, or -Infinity. */
export function closedTop(east, north) {
  let top = Math.max(rock(east, north), qibli(east, north));
  for (const { at, height } of MINARETS) if (Math.hypot(east - at[0], north - at[1]) < 3.6) top = Math.max(top, terrain(at[0], -at[1]) + height);
  for (const outline of NEIGHBOURS) if (insidePolygon(outline, east, north)) top = Math.max(top, NEIGHBOUR_HEIGHT + 0.3);
  return top;
}

/** The top of what stands on columns only: one may fly under it, or sit on it. */
export function openTop(east, north) {
  const r = Math.hypot(east - CHAIN.east, north - CHAIN.north);
  if (r < 7) return PLATFORM_HEIGHT + (r < 3.3 ? cap(3.3, 11, 3.6, r) : 7.4);
  for (const stair of STAIRS) {
    const [u, v] = stair.local(east, north);
    if (Math.abs(u) < stair.head + 0.2 && Math.abs(v) < stair.width / 2) return PLATFORM_HEIGHT + ARCADE_HEIGHT + 0.2;
  }
  return -Infinity;
}
