// The man who feeds the pigeons: where he goes and what he does at every moment. He feeds the flock in
// front of the entrance, walks to the next one, feeds it, and so on around the southern court.
// Nothing is drawn here (walker.js does that).
import { SPOTS } from "./flock.js";
import { groundHeight } from "./plan.js";

/** Metres covered by one cycle of the walk (two steps), and how long that cycle lasts in the model. */
export const STRIDE = 0.99;
export const CYCLE = 1.1;
const LANDS = 0.04; // the part of the cycle at which the heel is down; the other foot half a cycle later
export const PACE = 0.9; // metres a second: a stroll
/** One throw of seeds: its length in the model, and when the seeds leave his hand. */
export const THROW = 4.6;
export const RELEASE = 2.42;
const THROWS = 4; // at each stop
const REACH = 1.9; // metres before him where the seeds fall
const GREET = 5; // metres before a stop at which its birds see him and come
const CALL = 16; // metres before a stop at which birds are called there, if it has none

/** spot: which of the pigeons' places. at: where he stands to feed them. way: from there to the next stop; [east, north]. */
export const STOPS = [
  { spot: 0, at: [7.6, -80.5], way: [[10.6, -80.4], [11.4, -83], [11.3, -88], [9.7, -98], [9.2, -112], [7.4, -119]] },
  { spot: 2, at: [5.9, -122.7], way: [[5.2, -120.6], [2, -120.4], [-6, -120.6], [-13, -122.8]] },
  { spot: 9, at: [-17.6, -124.4], way: [[-15.6, -126.5], [-12, -129.4], [-4, -130.8], [12, -134], [21, -138.2]] },
  { spot: 8, at: [25.5, -139.6], way: [[25.2, -137], [27, -134.4], [33, -127.5]] },
  { spot: 6, at: [38.2, -121.8], way: [[36.6, -119.6], [35.4, -116], [26, -107], [14.6, -98], [11.6, -90], [11.4, -83], [10.2, -80]] },
];

/** Rounds off the corners of a way (Chaikin); its ends stay where they are. */
function rounded(points, times = 3) {
  for (; times; times--) {
    const next = [points[0]];
    for (let i = 1; i < points.length; i++) {
      const [[ax, ay], [bx, by]] = [points[i - 1], points[i]];
      next.push([ax * 0.75 + bx * 0.25, ay * 0.75 + by * 0.25], [ax * 0.25 + bx * 0.75, ay * 0.25 + by * 0.75]);
    }
    points = [...next, points.at(-1)];
  }
  return points;
}

/** The ways between the stops: points with their distance from the start. */
export const WAYS = STOPS.map(({ at, way }, i) => {
  const points = rounded([at, ...way, STOPS[(i + 1) % STOPS.length].at]);
  let far = 0;
  return points.map(([east, north], k) => {
    if (k) far += Math.hypot(east - points[k - 1][0], north - points[k - 1][1]);
    return { x: east, z: -north, far };
  });
});

const near = (v, a, b) => Math.max(a, Math.min(b, v));
const angle = (a) => Math.atan2(Math.sin(a), Math.cos(a));

export function stroll() {
  const [east, north] = STOPS[0].at;
  const man = { x: east, z: -north, y: groundHeight(east, -north), yaw: 0, stop: 0, doing: "feed", speed: 0, turning: 0, gone: 0, time: 0, hand: 0, step: 0.3 * CYCLE, calm: 0, walk: 0, feed: 1, blocked: false, footfall: 0 };
  const facing = (x, z) => Math.atan2(x - man.x, z - man.z);
  const spotOf = (stop) => ({ x: SPOTS[STOPS[stop].spot][0], z: -SPOTS[STOPS[stop].spot][1] });
  man.yaw = facing(spotOf(0).x, spotOf(0).z);

  /** Turns him towards an angle, never abruptly. Returns what is left. */
  function turn(want, dt, most) {
    const off = angle(want - man.yaw);
    man.turning += (near(off * 3, -most, most) - man.turning) * Math.min(1, dt * 7);
    man.yaw = angle(man.yaw + man.turning * dt);
    return Math.abs(off);
  }

  function along(way, far) {
    let k = 1;
    while (k < way.length - 1 && way[k].far < far) k++;
    const [a, b] = [way[k - 1], way[k]];
    const t = near((far - a.far) / (b.far - a.far || 1), 0, 1);
    return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
  }

  function leave() {
    Object.assign(man, { doing: "leave", stop: (man.stop + 1) % STOPS.length, gone: 0, time: 0 });
  }

  /** Someone stands in his way: he waits. */
  function inTheWay(visitor) {
    if (!visitor || Math.abs(visitor.y - man.y) > 1.6) return false;
    const [dx, dz] = [visitor.x - man.x, visitor.z - man.z];
    const [sin, cos] = [Math.sin(man.yaw), Math.cos(man.yaw)];
    const ahead = dx * sin + dz * cos;
    return ahead > 0 && ahead < (man.blocked ? 1.7 : 1.4) && Math.abs(dx * cos - dz * sin) < 0.75;
  }

  return {
    man,
    /**
     * The spot he feeds, or is about to: { spot, x, z } with the place of the seeds; null on the way.
     * His birds see him coming: the last metres of the way count as well. */
    feeding() {
      const way = WAYS[(man.stop + STOPS.length - 1) % STOPS.length];
      if (man.doing === "leave" || (man.doing === "walk" && way.at(-1).far - man.gone > GREET)) return null;
      const { spot, at } = STOPS[man.stop];
      const [east, north] = SPOTS[spot];
      const far = Math.hypot(east - at[0], north - at[1]);
      return { spot, x: at[0] + ((east - at[0]) / far) * REACH, z: -(at[1] + ((north - at[1]) / far) * REACH) };
    },
    /** The birds have flown: he lets his hand down and goes on to the next stop. */
    giveUp() {
      if (man.doing === "feed") leave();
    },
    /** The spot of the next stop once he is near it. */
    awaited() {
      const way = WAYS[(man.stop + STOPS.length - 1) % STOPS.length];
      return man.doing === "walk" && way.at(-1).far - man.gone < CALL ? STOPS[man.stop].spot : null;
    },
    /** Returns true at the moment the seeds leave his hand. */
    update(dt, visitor = null) {
      let thrown = false;
      let step = 0; // how fast his feet go
      const was = man.time;
      man.blocked = false;
      if (man.doing === "feed") {
        man.time += dt;
        man.turning = 0;
        const k = Math.floor(man.time / THROW);
        thrown = k < THROWS && was - k * THROW < RELEASE && man.time - k * THROW >= RELEASE;
        man.hand = man.time;
        if (man.time >= THROWS * THROW) leave();
      } else {
        const way = WAYS[(man.stop + STOPS.length - 1) % STOPS.length];
        const end = way.at(-1).far;
        if (man.doing === "leave") {
          man.time += dt;
          const ahead = along(way, 0.7);
          // The bag comes down first, then he turns.
          if (man.time > 0.5) {
            step = 0.5;
            if (turn(facing(ahead.x, ahead.z), dt, 1.5) < 0.3) man.doing = "walk";
          }
        } else if (man.doing === "walk") {
          man.blocked = inTheWay(visitor);
          const wanted = man.blocked ? 0 : Math.min(PACE, 0.12 + Math.sqrt(1.3 * Math.max(0, end - man.gone)));
          man.speed += near(wanted - man.speed, -2.2 * dt, 0.9 * dt);
          man.gone += man.speed * dt;
          Object.assign(man, along(way, man.gone));
          const ahead = along(way, Math.min(end, man.gone + 0.6));
          if (man.speed > 0.05 && end - man.gone > 0.3) turn(facing(ahead.x, ahead.z), dt, 1.9);
          else man.turning = 0;
          step = man.speed;
          if (man.gone >= end - 0.02) Object.assign(man, { doing: "arrive", speed: 0 });
        } else {
          step = 0.4;
          const { x, z } = spotOf(man.stop);
          if (turn(facing(x, z), dt, 1.5) < 0.06) Object.assign(man, { doing: "feed", time: 0 });
        }
        man.y = groundHeight(man.x, man.z);
      }
      man.calm += dt;
      const steps = () => Math.floor((man.step / CYCLE - LANDS) * 2);
      const before = steps();
      man.step += (step / STRIDE) * CYCLE * dt;
      // A foot comes down: how hard, or 0. Softer while he turns on the spot.
      man.footfall = steps() === before || man.walk < 0.3 ? 0 : man.doing === "walk" ? 1 : 0.5;
      // How much of each movement is seen. Standing is what is left.
      const walk = man.doing === "walk" ? near(man.speed / 0.6, 0, 1) : man.doing !== "feed" && step ? 0.55 : 0;
      man.walk += (walk - man.walk) * Math.min(1, dt * 7);
      man.feed = near(man.feed + (man.doing === "feed" ? 1.8 : -2) * dt, 0, 1);
      return thrown;
    },
  };
}
