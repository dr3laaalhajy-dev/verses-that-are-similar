// How fast the visitor goes: the further the stick is pushed, the faster, from a slow walk to a run.
// Speeds in metres a second. The engine's own walk and run, and the steps heard with each, are kept.
export const WALK = 2.33;
export const RUN = 7.2;

/** Pushes from 0 (the middle of the stick) to 1 (its rim). */
export const DEAD = 0.1; // a mere touch moves nobody
export const HALF = 0.5; // the ordinary walk
export const RUN_ZONE = 0.7; // from here the stick shows that this is a run
export const FULL = 0.8; // the whole run, well before the rim: a thumb seldom reaches it

/** Speed for a push of the stick: one unbroken curve, without a jump or a corner at the ordinary walk. */
export function stickSpeed(push) {
  if (!(push > DEAD)) return 0;
  if (push < HALF) {
    const t = (push - DEAD) / (HALF - DEAD);
    return WALK * t * t * (3 - 2 * t);
  }
  const t = Math.min(1, (push - HALF) / (FULL - HALF));
  return WALK + (RUN - WALK) * t * t;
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
 * push: 0 to 1. stick: moved by the stick, else by the keyboard, where sprint is the Shift key.
 * indoors: under the roof of a mosque nobody goes faster than the ordinary walk.
 */
export function pace(push, stick, sprint, indoors) {
  const wanted = stick ? stickSpeed(push) : (sprint ? RUN : WALK) * push;
  const speed = indoors ? Math.min(wanted, WALK) : wanted;
  return { speed, ...footsteps(speed), running: stick && !indoors && push >= RUN_ZONE };
}
