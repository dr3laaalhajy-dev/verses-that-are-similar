// The city's own sound system (class Ss in game.js) with everything but footsteps and doors left out:
// no water, wind, birds or music. The files of the water are not even downloaded (isHeard in
// settings.js). Volume, mute and the browser's permission to play stay the city's.
import { stepSound } from "./surfaces.js";

const INDOORS = new Set(["qibli-mosque", "dome-of-the-rock"]);

export function stepsAndDoors(audio) {
  const foot = audio.foot.bind(audio);
  audio.foot = (surface, volume) => foot(stepSound(surface), volume);
  audio.ambience = () => {};
  audio._startWaterLoops = () => {};
  audio.update = (seconds, visitor, view, place) => {
    if (!audio.ctx || audio.paused) return;
    audio.last = visitor; // where a door is heard from
    // The echo of a hall or of a small room, as strong as in the city.
    const { currentTime } = audio.ctx;
    audio.hallVerb.gain.setTargetAtTime(INDOORS.has(place.id) ? 0.461 : 0.024, currentTime, 0.38);
    audio.roomVerb.gain.setTargetAtTime(place.id === "cave" ? 0.375 : 0.115, currentTime, 0.311);
  };
}
