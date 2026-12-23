// Footsteps on stone and tiles: eight real steps, one after the other in a single file,
// which the server hands out (api/_lib/gameSound.ts).

export const STEPS = 8;
export const SECONDS = 0.38; // of each step in the file
const LOUD = 0.5;
let last = -1;

/** Plays one of them at the time `at`, never the same twice in a row. side: -1 (left) to 1 (right). */
export function stoneStep(audio, at, volume, side) {
  const { ctx, samples, effects } = audio;
  const buffer = samples?.stone_steps;
  if (!buffer) return;
  last = (last + 1 + Math.floor(Math.random() * (STEPS - 1))) % STEPS;
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.playbackRate.value = 0.97 + Math.random() * 0.06;
  const gain = ctx.createGain();
  gain.gain.value = LOUD * volume;
  const pan = ctx.createStereoPanner();
  pan.pan.value = side;
  source.connect(gain);
  gain.connect(pan);
  pan.connect(effects);
  source.start(at, last * SECONDS, SECONDS);
}
