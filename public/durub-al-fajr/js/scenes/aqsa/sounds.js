// The city's own sound system (class Ss in game.js) with what belongs to the city left out: no water,
// birds or music. The files of the water are not even downloaded (isHeard in settings.js). Volume, mute
// and the browser's permission to play stay the city's.
// The air is one soft breeze, made here without any file. Only the low part of the noise is kept: its
// higher parts, when they run on, sound like water, and when they are broken up, like a paper bag. So the
// trees have no sound of their own; beside them the same breeze is a little fuller.
import { indoorsAt, stepSound } from "./surfaces.js";
import { TREES } from "./trees.js";

const INDOORS = new Set(["qibli-mosque", "dome-of-the-rock"]);
const NEAR = 20; // metres from which a tree makes the breeze fuller

/** How near the nearest tree is: 0 from twenty metres on, 1 beside it. */
export const besideTrees = (x, z) => Math.max(0, 1 - Math.min(...TREES.map((tree) => Math.hypot(tree.east - x, tree.north + z))) / NEAR);

/** The breeze, 0.2 to 1: it takes several seconds to rise and to die down, never twice in the same way. */
export const gust = (time) => 0.6 + 0.22 * Math.sin(time * 0.37) + 0.18 * Math.sin(time * 0.23 + 1.3);

export function sceneSounds(audio) {
  const foot = audio.foot.bind(audio);
  audio.foot = (surface, volume) => foot(stepSound(surface), volume);
  audio._startWaterLoops = () => {};
  let air = null;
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
  };
  audio.update = (seconds, visitor, view, place) => {
    if (!audio.ctx || audio.paused) return;
    audio.last = visitor; // where a door is heard from
    // The echo of a hall or of a small room, as strong as in the city.
    const { currentTime } = audio.ctx;
    audio.hallVerb.gain.setTargetAtTime(INDOORS.has(place.id) ? 0.461 : 0.024, currentTime, 0.38);
    audio.roomVerb.gain.setTargetAtTime(place.id === "cave" ? 0.375 : 0.115, currentTime, 0.311);
    if (!air || currentTime < next) return;
    next = currentTime + 0.2;
    // Under a roof only a trace of it is left.
    const blow = gust(currentTime);
    const full = indoorsAt(visitor.x, visitor.z) ? 0.1 : 1 + 0.5 * besideTrees(visitor.x, visitor.z);
    air.wind.gain.setTargetAtTime(0.09 * blow * full, currentTime, 1.2);
    for (const { frequency } of air.filters) frequency.setTargetAtTime(230 + 270 * blow, currentTime, 1.2);
  };
}
