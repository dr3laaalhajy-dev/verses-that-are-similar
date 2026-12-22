// How fast the visitor goes. Inside the ring of the stick one walks; a finger that keeps pulling beyond the
// ring goes faster and faster with the distance, up to the run. Speeds in metres a second. The engine's own
// walk and run, and the steps heard with each, are kept.
export const WALK = 2.33;
export const RUN = 7.2;

/** Pushes: 0 is the middle of the stick, 1 its rim, and more is a finger outside the ring. */
export const DEAD = 0.1; // a mere touch moves nobody
export const HALF = 0.5; // the ordinary walk, from here to the rim
export const REACH = 2.5; // the whole run: a pull of one and a half radii beyond the rim

/** How much of the way from the walk to the run: 0 at the rim, 1 at the end of the reach. */
const haste = (push) => Math.min(1, Math.max(0, (push - 1) / (REACH - 1)));

/** Speed for a push of the stick: one unbroken curve. */
export function stickSpeed(push) {
  if (!(push > DEAD)) return 0;
  const t = Math.min(1, (push - DEAD) / (HALF - DEAD));
  return WALK * t * t * (3 - 2 * t) + (RUN - WALK) * haste(push);
}

/** Metres between two footsteps, and how loud they are: short and soft when slow, long and loud in a run. */
export function footsteps(speed) {
  if (speed > WALK) {
    const t = (speed - WALK) / (RUN - WALK);
    return { stride: 0.887 + 0.663 * t, volume: 0.74 + 0.3 * t };
  }
  // One who has just stopped takes no further step, so 0 counts as the ordinary walk.
  const t = speed > 0 ? speed / WALK : 1;
  return { stride: 0.5 + 0.387 * t, volume: 0.34 + 0.4 * t };
}

/**
 * push: see above. stick: moved by the stick, else by the keyboard, where sprint is the Shift key.
 * indoors: under the roof of a mosque nobody goes faster than the ordinary walk.
 */
export function pace(push, stick, sprint, indoors) {
  const wanted = stick ? stickSpeed(push) : (sprint ? RUN : WALK) * push;
  const speed = indoors ? Math.min(wanted, WALK) : wanted;
  // running, 0 to 1, colours the stick.
  return { speed, ...footsteps(speed), running: stick && !indoors ? haste(push) : 0 };
}
