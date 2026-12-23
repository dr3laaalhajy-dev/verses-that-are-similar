// A calm footstep, made without any file: the sole rolls from heel to toes and nothing strikes the ground,
// so it is only the rub of the sole, with no thud below it.

const VARIANTS = 6; // steps made once; never the same one over and over
const between = (low, high) => low + Math.random() * (high - low);
const hump = (x, rise, fall) => (x <= 0 ? 0 : ((x / rise) ** 2 / (1 + (x / rise) ** 2)) * Math.exp(-x / fall));

/** Dry earth, hardly heard. low, high: what is left of the noise (Hz); rise, fall: seconds the heel takes to
 *  come and go; toe, toes: when the toes follow, and how much of the step they are. */
export const EARTH = { low: 160, high: 650, rise: 0.035, fall: 0.06, toe: 0.13, toes: 0.7, loud: 0.009 };

/** Half a second of one step; loud: its mean strength. */
export function stepWave(rate, { low, high, rise, fall, toe, toes, loud }) {
  const wave = new Float32Array(Math.round(rate / 2));
  const [at, much] = [toe * between(0.9, 1.12), toes * between(0.8, 1.2)];
  const pass = (frequency) => 1 - Math.exp((-2 * Math.PI * frequency) / rate);
  const [up, down] = [pass(high * between(0.9, 1.1)), pass(low)];
  let [a, b, c, d, rub, aim, sum] = [0, 0, 0, 0, 1, 1, 0];
  for (let i = 0; i < wave.length; i++) {
    // The rub is uneven, as a sole on the ground is.
    if (i % Math.round(rate / 180) === 0) aim = between(0.45, 1.35);
    rub += (aim - rub) * 0.01;
    a += (between(-1, 1) - a) * up;
    b += (a - b) * up;
    c += (b - c) * down;
    d += (c - d) * down;
    const time = i / rate;
    wave[i] = (b - c - (c - d) * 0.5) * rub * (hump(time, rise, fall) + much * hump(time - at, rise * 1.5, fall * 1.5));
    sum += wave[i] ** 2;
  }
  const scale = loud / Math.sqrt(sum / wave.length);
  return wave.map((v) => v * scale);
}

/** Returns play(volume, side): one step of that kind; side: -1 left, 1 right. */
export function calmSteps(audio, how) {
  const made = [];
  return (volume, side) => {
    const { ctx } = audio;
    if (made.length < VARIANTS) {
      const wave = stepWave(ctx.sampleRate, how);
      const buffer = ctx.createBuffer(1, wave.length, ctx.sampleRate);
      buffer.getChannelData(0).set(wave);
      made.push(buffer);
    }
    const source = ctx.createBufferSource();
    source.buffer = made[Math.floor(Math.random() * made.length)];
    source.playbackRate.value = between(0.94, 1.06);
    const gain = ctx.createGain();
    gain.gain.value = volume * between(0.8, 1.1);
    const pan = ctx.createStereoPanner();
    pan.pan.value = side * 0.16;
    source.connect(gain);
    gain.connect(pan);
    pan.connect(audio.effects);
    source.start();
  };
}
