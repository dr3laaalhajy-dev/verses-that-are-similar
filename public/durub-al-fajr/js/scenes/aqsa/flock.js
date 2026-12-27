// The pigeons of the courts. They walk about and peck in small flocks on open paving; when the visitor
// comes near, the nearest fly up first and the others after them, and the flock settles somewhere else.
import { groundHeight } from "./plan.js";
import { closedTop, openTop } from "./tops.js";

/** Open paving, clear of trees, stairs and buildings, [east, north]. The first is in front of the entrance. */
export const SPOTS = [
  [7, -83], [25, 45], [5, -125], [-30, 50], [38, -28], [-35, -35], [40, -120], [45, 65], [28, -140], [-20, -125], [52, 20], [-55, 30], [60, -100], [-25, 78],
];
export const FLOCKS = 7;
export const BIRDS = 9; // in each flock
export const SCARE = 5.5; // metres at which a pigeon flies up
export const TAME = 2.2; // the same while they are being fed
const ALARM = 6; // and takes along those within so many metres of it
const SPREAD = 3.4; // metres around the middle of the flock
const SPEED = 8.5;
const COATS = [[1, 1, 1], [1, 1, 1], [0.75, 0.75, 0.8], [1.15, 1.15, 1.12], [1, 1, 1], [1.25, 0.85, 0.7], [1, 1, 1], [2.1, 1.95, 1.75]];

/** What is under a bird: the ground, or the roof it is above. */
const under = (x, z) => Math.max(groundHeight(x, z), closedTop(x, -z), openTop(x, -z));

export function flocks(random = Math.random) {
  const between = (a, b) => a + (b - a) * random();
  const place = ([east, north]) => {
    const [a, r] = [between(0, Math.PI * 2), SPREAD * Math.sqrt(random())];
    return [east + Math.sin(a) * r, -(north + Math.cos(a) * r)];
  };
  const all = Array.from({ length: FLOCKS }, (_, i) => ({ spot: i }));
  const birds = all.flatMap((flock) =>
    Array.from({ length: BIRDS }, (_, i) => {
      const [x, z] = place(SPOTS[flock.spot]);
      return { flock, x, z, y: groundHeight(x, z), yaw: between(0, 6.28), pitch: 0, roll: 0, spread: 0, flap: 0, nod: 0, coat: COATS[(i * 3 + flock.spot) % COATS.length], state: "stand", wait: between(0, 3), beat: between(0, 6), alarm: Infinity, size: between(0.95, 1.1) };
    }));

  let keeper = null; // the man who feeds them: they are not afraid of him, but step aside
  let seeds = null; // { spot, x, z } while he throws
  let grains = []; // the seeds themselves: { x, z, lies, taken, eaten }
  let fright = false; // the visitor has driven away those he feeds
  const isFed = (flock) => seeds !== null && flock.spot === seeds.spot;
  const fromKeeper = (x, z) => (keeper ? Math.hypot(x - keeper.x, z - keeper.z) : Infinity);
  /** A place of the flock where he does not stand. */
  function clearPlace(spot) {
    let at = place(spot);
    for (let i = 0; i < 6 && fromKeeper(...at) < 1.2; i++) at = place(spot);
    return at;
  }
  function walkTo(bird, goal, haste) {
    Object.assign(bird, { state: "walk", goal, haste, wait: 6, beat: 0 });
  }
  const BEAK = 0.17; // metres from the middle of a pigeon to where it pecks
  /** To the nearest seed nobody else goes for, or, when none lies there, to a place among the others. */
  function toSeeds(bird) {
    bird.seed = null;
    let least = Infinity;
    for (const seed of grains) {
      if (!seed.lies || seed.taken || fromKeeper(seed.x, seed.z) < 0.9) continue;
      const far = Math.hypot(seed.x - bird.x, seed.z - bird.z) + between(0, 0.5);
      if (far < least) [least, bird.seed] = [far, seed];
    }
    if (bird.seed) {
      bird.seed.taken = true;
      const [dx, dz] = [bird.seed.x - bird.x, bird.seed.z - bird.z];
      const far = Math.hypot(dx, dz) || 1;
      const go = Math.max(0.06, far - BEAK);
      return walkTo(bird, [bird.x + (dx / far) * go, bird.z + (dz / far) * go], far > 1.2 ? between(2.2, 2.8) : between(1.1, 1.6));
    }
    const [a, r] = [between(0, 6.28), 0.3 + 1 * Math.sqrt(random())];
    const goal = [seeds.x + Math.sin(a) * r, seeds.z + Math.cos(a) * r];
    if (fromKeeper(...goal) > 0.9) walkTo(bird, goal, Math.hypot(bird.x - seeds.x, bird.z - seeds.z) > 1.4 ? between(2, 2.8) : 1);
    else bird.wait = 0;
  }
  /** Fed birds are close together, but not inside one another. */
  function makeRoom(bird, dt) {
    for (const other of birds) {
      if (other === bird || other.flock !== bird.flock || other.state === "fly") continue;
      const [dx, dz] = [bird.x - other.x, bird.z - other.z];
      const apart = Math.hypot(dx, dz);
      if (apart > 0.24 || apart < 1e-4) continue;
      const push = Math.min(0.24 - apart, 0.35 * dt) / apart;
      bird.x += dx * push;
      bird.z += dz * push;
      bird.y = groundHeight(bird.x, bird.z);
    }
  }

  /** A free place away from the visitor, one of the nearest three. */
  function leave(flock, visitor) {
    const [east, north] = SPOTS[flock.spot];
    const free = SPOTS.map((at, i) => ({ i, at }))
      .filter(({ i, at }) => !all.some((other) => other.spot === i) && Math.hypot(at[0] - visitor.x, at[1] + visitor.z) > 25)
      .sort((a, b) => Math.hypot(a.at[0] - east, a.at[1] - north) - Math.hypot(b.at[0] - east, b.at[1] - north));
    if (free.length) flock.spot = free[Math.floor(random() * Math.min(3, free.length))].i;
  }

  function startle(bird, visitor) {
    if (bird.seed) bird.seed.taken = false;
    bird.seed = null;
    const away = Math.atan2(bird.x - visitor.x, bird.z - visitor.z) + between(-0.7, 0.7);
    const [x, z] = clearPlace(SPOTS[bird.flock.spot]);
    Object.assign(bird, {
      state: "fly", alarm: Infinity, nod: 0, speed: 2.5, climb: 3.2, over: between(6, 11),
      path: [[bird.x + Math.sin(away) * between(12, 20), bird.z + Math.cos(away) * between(12, 20)], [x, z]],
    });
    bird.yaw = away + Math.PI;
  }

  function onGround(bird, dt) {
    bird.wait -= dt;
    bird.beat += dt;
    const close = fromKeeper(bird.x, bird.z);
    if (close < 0.8 && !(bird.state === "walk" && bird.haste > 2.9)) {
      // Out from under his feet, to the side.
      const away = Math.atan2(bird.x - keeper.x, bird.z - keeper.z) + between(-0.5, 0.5);
      if (bird.seed) bird.seed.taken = false;
      bird.seed = null;
      walkTo(bird, [bird.x + Math.sin(away) * 0.9, bird.z + Math.cos(away) * 0.9], 3);
    }
    if (bird.state === "walk") {
      const [dx, dz] = [bird.goal[0] - bird.x, bird.goal[1] - bird.z];
      const far = Math.hypot(dx, dz);
      if (far > 0.05 && bird.wait > 0) {
        const want = Math.atan2(-dx, -dz);
        bird.yaw += Math.atan2(Math.sin(want - bird.yaw), Math.cos(want - bird.yaw)) * Math.min(1, dt * 6);
        const step = Math.min(far, 0.38 * (bird.haste ?? 1) * dt);
        bird.x += (dx / far) * step;
        bird.z += (dz / far) * step;
        bird.y = groundHeight(bird.x, bird.z);
        bird.nod = 0.12 + 0.12 * Math.sin(bird.beat * 14); // the head goes with every step
        return;
      }
      bird.wait = 0;
      if (bird.seed) {
        // It has reached its seed: a few pecks.
        Object.assign(bird, { state: "peck", beat: 0, wait: between(0.7, 1.4), haste: 1 });
      }
    }
    bird.nod = bird.state === "peck" ? Math.max(0, Math.sin(bird.beat * 7)) * 1.25 : bird.nod * Math.exp(-dt * 8);
    if (bird.wait > 0) return;
    if (bird.seed) {
      bird.seed.eaten = true;
      bird.seed = null;
    }
    const more = () => grains.some((seed) => seed.lies && !seed.taken);
    if (isFed(bird.flock) && (Math.hypot(bird.x - seeds.x, bird.z - seeds.z) > 1.4 || more() || random() < 0.3)) return toSeeds(bird);
    const what = isFed(bird.flock) ? random() * 0.5 : random();
    bird.haste = 1;
    bird.state = what < 0.45 ? "peck" : what < 0.75 ? "walk" : "stand";
    bird.beat = 0;
    bird.wait = bird.state === "walk" ? 6 : between(1, 3.5);
    if (bird.state === "walk") {
      const a = between(0, 6.28);
      const goal = [bird.x + Math.sin(a) * 0.9, bird.z + Math.cos(a) * 0.9];
      const [east, north] = SPOTS[bird.flock.spot];
      bird.goal = Math.hypot(goal[0] - east, goal[1] + north) < SPREAD ? goal : place(SPOTS[bird.flock.spot]);
    }
  }

  function inAir(bird, dt) {
    const last = bird.path.length === 1;
    const [dx, dz] = [bird.path[0][0] - bird.x, bird.path[0][1] - bird.z];
    const far = Math.hypot(dx, dz);
    const floor = under(bird.x, bird.z);
    if (!last && far < 5) bird.path.shift();
    if (last && far < 0.5 && bird.y - floor < 0.25) {
      Object.assign(bird, { state: "stand", wait: between(0.5, 2), y: groundHeight(bird.x, bird.z), pitch: 0, roll: 0, spread: 0, flap: 0 });
      return;
    }
    // Slower as it comes down.
    const wanted = last ? Math.min(SPEED, 0.7 + far * 0.6) : SPEED;
    bird.speed += (wanted - bird.speed) * Math.min(1, dt * 2.2);
    const want = Math.atan2(-dx, -dz);
    const off = Math.atan2(Math.sin(want - bird.yaw), Math.cos(want - bird.yaw));
    const turn = Math.max(-1, Math.min(1, off * 2)) * (last && far < 9 ? 5 : 2.4);
    bird.yaw += turn * dt;
    const step = Math.min(bird.speed * dt * (last ? Math.max(0.15, Math.cos(off)) : 1), Math.max(far, 0.02));
    bird.x -= Math.sin(bird.yaw) * step;
    bird.z -= Math.cos(bird.yaw) * step;
    // Over whatever stands in the way, then down along a slope.
    let clear = floor;
    for (const ahead of [4, 9, 15]) if (ahead < far) clear = Math.max(clear, under(bird.x - Math.sin(bird.yaw) * ahead, bird.z - Math.cos(bird.yaw) * ahead));
    const high = last ? Math.min(clear + bird.over, Math.max(clear + (far > 6 ? 2 : 0), floor + far * 0.55)) : clear + bird.over;
    const climb = Math.max(-3.4, Math.min(5.5, (high - bird.y) * 1.6));
    bird.climb += (climb - bird.climb) * Math.min(1, dt * 4);
    bird.y = Math.max(under(bird.x, bird.z), bird.y + bird.climb * dt);
    const effort = bird.climb > 0.6 || (last && far < 7) ? 1 : 0.55;
    bird.beat += dt * (30 + 22 * effort);
    const gliding = bird.climb < -0.5 && far > 7;
    bird.flap += ((gliding ? 0.22 : 0.15 + 0.85 * Math.sin(bird.beat)) - bird.flap) * Math.min(1, dt * (gliding ? 8 : 60));
    bird.spread = Math.min(1, bird.spread + dt * 7);
    bird.pitch += ((last && far < 4 ? 0.45 : bird.climb * 0.09) - bird.pitch) * Math.min(1, dt * 5);
    bird.roll += (turn * 0.28 - bird.roll) * Math.min(1, dt * 5);
  }

  return {
    birds,
    /** The man and, while he feeds a flock, where his seeds fall: { spot, x, z }, and the seeds. */
    attend(man, food, thrownSeeds = []) {
      keeper = man;
      grains = thrownSeeds;
      if (food && !isFed({ spot: food.spot })) {
        seeds = food;
        fright = false;
        // They notice one after the other.
        for (const bird of birds) if (bird.flock.spot === food.spot && bird.state !== "fly") bird.wait = Math.min(bird.wait, between(0.3, 2.4));
      } else seeds = food;
    },
    /** A handful is in the air: heads up, and those without a seed run. */
    thrown() {
      for (const bird of birds) if (isFed(bird.flock) && bird.state !== "fly" && !bird.seed) bird.wait = Math.min(bird.wait, between(0.6, 1.3));
    },
    /** Has the visitor driven away the birds he feeds? */
    fled: () => fright,
    /** Is this the place of any flock, even one still on its way there? */
    lives: (spot) => all.some((flock) => flock.spot === spot),
    /** Brings the nearest settled flock to a spot that has none, unless the visitor stands there. */
    call(spot, visitor) {
      const [east, north] = SPOTS[spot];
      if (all.some((flock) => flock.spot === spot) || Math.hypot(visitor.x - east, visitor.z + north) < SCARE + SPREAD) return;
      const far = (flock) => Math.hypot(SPOTS[flock.spot][0] - east, SPOTS[flock.spot][1] - north);
      const settled = all.filter((flock) => birds.every((bird) => bird.flock !== flock || (bird.state !== "fly" && bird.alarm === Infinity)));
      const flock = settled.sort((a, b) => far(a) - far(b))[0];
      if (!flock) return;
      flock.spot = spot;
      for (const bird of birds) if (bird.flock === flock) bird.alarm = between(0.1, 1.6);
    },
    /** visitor: x, y, z. Pigeons are not afraid of another pigeon. */
    update(dt, visitor, afraid = true) {
      for (const bird of birds) {
        if (bird.state === "fly") {
          inAir(bird, dt);
          continue;
        }
        if (afraid && bird.alarm === Infinity && Math.abs(visitor.y - bird.y) < 3 && Math.hypot(bird.x - visitor.x, bird.z - visitor.z) < (isFed(bird.flock) ? TAME : SCARE)) {
          bird.alarm = between(0, 0.15);
          if (isFed(bird.flock)) fright = true;
          const still = birds.filter((other) => other.flock === bird.flock && other.state !== "fly");
          // Those already in the air have chosen the next place.
          if (still.length === BIRDS && still.every((other) => other === bird || other.alarm === Infinity)) leave(bird.flock, visitor);
          for (const other of still) if (other.alarm === Infinity && Math.hypot(other.x - bird.x, other.z - bird.z) < ALARM) other.alarm = between(0.1, 0.9);
        }
        bird.alarm -= dt;
        if (bird.alarm <= 0) startle(bird, visitor);
        else {
          onGround(bird, dt);
          if (isFed(bird.flock)) makeRoom(bird, dt);
        }
      }
    },
  };
}
