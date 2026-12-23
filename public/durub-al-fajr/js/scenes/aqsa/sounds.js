// The city's own sound system (class Ss in game.js) with what belongs to the city left out: no water,
// birds or music. The files of the water are not even downloaded (isHeard in settings.js). Volume, mute
// and the browser's permission to play stay the city's.
// The air is one soft breeze, made here without any file. Only the low part of the noise is kept: its
// higher parts, when they run on, sound like water, and when they are broken up, like a paper bag. So the
// trees have no sound of their own; beside them the same breeze is a little fuller.
import { EARTH, calmSteps } from "./steps.js";
import { indoorsAt, stepSound } from "./surfaces.js";
import { TREES } from "./trees.js";

const INDOORS = new Set(["qibli-mosque", "dome-of-the-rock"]);
const NEAR = 20; // metres from which a tree makes the breeze fuller

/** How near the nearest tree is: 0 from twenty metres on, 1 beside it. */
export const besideTrees = (x, z) => Math.max(0, 1 - Math.min(...TREES.map((tree) => Math.hypot(tree.east - x, tree.north + z))) / NEAR);

/** The breeze, 0.2 to 1: it takes several seconds to rise and to die down, never twice in the same way. */
export const gust = (time) => 0.6 + 0.22 * Math.sin(time * 0.37) + 0.18 * Math.sin(time * 0.23 + 1.3);

/**
 * The air that a flying pigeon meets: a soft low breeze and, far away in it, a thin whistle that comes in
 * late and climbs a little with the speed. speed: 0 to 1. Volumes and pitches (Hz) of the two.
 */
export function headwind(speed, time) {
  const swell = 0.75 + 0.17 * Math.sin(time * 0.9) + 0.08 * Math.sin(time * 2.1 + 1);
  return {
    breeze: LOUD * 0.48 * speed * swell,
    low: 200 + 96 * speed,
    whistle: LOUD * 0.55 * speed ** 2 * swell,
    pitch: 340 + 170 * speed + 30 * Math.sin(time * 0.8),
  };
}
const LOUD = 0.6;

/** Eight seconds of noise that is softer the higher it is, as real wind; the city's own is harsh. */
export function softNoise(ctx) {
  const length = ctx.sampleRate * 8;
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  let [a, b, c] = [0, 0, 0];
  for (let i = 0; i < length; i++) {
    const white = Math.random() * 2 - 1;
    a = 0.99765 * a + white * 0.099;
    b = 0.963 * b + white * 0.2965;
    c = 0.57 * c + white * 1.0527;
    data[i] = (a + b + c + white * 0.1848) * 0.2;
  }
  // The end runs into the beginning, so that no click is heard where it starts again.
  const blend = 4000;
  for (let i = 0; i < blend; i++) data[length - blend + i] += (data[i] - data[length - blend + i]) * (i / blend);
  return buffer;
}

/** rush: how fast the visitor flies, 0 to 1. */
export function sceneSounds(audio, rush = () => 0) {
  const foot = audio.foot.bind(audio);
  const onEarth = calmSteps(audio, EARTH);
  let side = 1;
  audio.foot = (surface, volume) => {
    const step = stepSound(surface);
    if (step !== "earth") return foot(step, volume);
    if (audio.ctx && !audio.paused) onEarth(volume, (side = -side));
  };
  audio._startWaterLoops = () => {};
  let air = null;
  let flight = null;
  let next = 0;
  audio.ambience = () => {
    const { ctx } = audio;
    const wind = ctx.createGain();
    wind.gain.value = 0;
    wind.connect(audio.environment);
    // Two filters, one after the other, leave no hiss at all.
    const filters = [0, 1].map(() => {
      const filter = Object.assign(ctx.createBiquadFilter(), { type: "lowpass" });
      filter.frequency.value = 250;
      filter.Q.value = 0.3;
      return filter;
    });
    const source = audio.noiseSource();
    source.connect(filters[0]);
    filters[0].connect(filters[1]);
    filters[1].connect(wind);
    source.start();
    air = { wind, filters };
    // Two more streams, silent until one flies.
    const noise = softNoise(ctx);
    const stream = (type, count, q) => {
      const gain = ctx.createGain();
      gain.gain.value = 0;
      gain.connect(audio.environment);
      const passes = Array.from({ length: count }, () => {
        const filter = Object.assign(ctx.createBiquadFilter(), { type });
        filter.frequency.value = 300;
        filter.Q.value = q;
        return filter;
      });
      const from = Object.assign(ctx.createBufferSource(), { buffer: noise, loop: true });
      [from, ...passes, gain].reduce((one, other) => (one.connect(other), other));
      from.start(0, Math.random() * 5);
      return { gain: gain.gain, passes };
    };
    flight = { breeze: stream("lowpass", 2, 0.4), whistle: stream("bandpass", 1, 9) };
  };
  audio.update = (seconds, visitor, view, place) => {
    if (!audio.ctx || audio.paused) return;
    audio.last = visitor; // where a door is heard from
    // The echo of a hall or of a small room, as strong as in the city.
    const { currentTime } = audio.ctx;
    audio.hallVerb.gain.setTargetAtTime(INDOORS.has(place.id) ? 0.461 : 0.024, currentTime, 0.38);
    audio.roomVerb.gain.setTargetAtTime(place.id === "cave" ? 0.375 : 0.115, currentTime, 0.311);
    if (flight) {
      const now = headwind(rush(), currentTime);
      flight.breeze.gain.setTargetAtTime(now.breeze, currentTime, 0.4);
      flight.whistle.gain.setTargetAtTime(now.whistle, currentTime, 0.4);
      for (const { frequency } of flight.breeze.passes) frequency.setTargetAtTime(now.low, currentTime, 0.4);
      flight.whistle.passes[0].frequency.setTargetAtTime(now.pitch, currentTime, 0.4);
    }
    if (!air || currentTime < next) return;
    next = currentTime + 0.2;
    // Under a roof only a trace of it is left.
    const blow = gust(currentTime);
    const full = indoorsAt(visitor.x, visitor.z) ? 0.1 : 1 + 0.5 * besideTrees(visitor.x, visitor.z);
    air.wind.gain.setTargetAtTime(0.09 * blow * full, currentTime, 1.2);
    for (const { frequency } of air.filters) frequency.setTargetAtTime(230 + 270 * blow, currentTime, 1.2);
  };
}
