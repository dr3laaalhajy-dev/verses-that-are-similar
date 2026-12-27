// What the man who feeds the pigeons says to the visitor, and when. One sentence at a time, from where he is.

/** The recordings, in assets/voice. */
export const LINES = ["salam-1", "salam-2", "feed-2", "fly-1", "bye-1"];
export const voiceFile = (line) => `/durub-al-fajr/assets/voice/${line}.mp3`;

// Metres from him. His birds are before him and take fright at TAME (flock.js), so he calls out early
// enough to be heard to the end by someone who walks towards them.
export const WARN = 15; // to someone who comes nearer while he feeds: quiet steps, please
export const MEET = 7; // he greets
const TALK = 9; // he goes on talking to someone this near
export const PART = 11; // further than this the visitor is leaving
const GONE = 18; // too far for a farewell
const LOAD = 40; // the recordings are fetched when the visitor is this near
const COMING = 0.3; // metres a second towards him
const PAUSE = 0.6; // seconds between two sentences
export const AGAIN_AFTER = 120; // seconds until a visitor who left is greeted anew
const AGAIN = { "feed-2": 60, "fly-1": 40 }; // seconds before the same is said again
const PATIENCE = 4; // seconds after which the birds' flight is no longer worth a word

/** How loud he is from so many metres away. */
export const carries = (metres) => (metres > 30 ? 0 : 1 / (1 + (metres / 10) ** 2));

async function fetched(line) {
  const answer = await fetch(voiceFile(line));
  if (!answer.ok) throw new Error(`${line}: ${answer.status}`);
  return answer.arrayBuffer();
}

export function voice({ read = fetched } = {}) {
  const sounds = {}; // null: could not be loaded, and is passed over in silence
  const said = {}; // when each was said last
  let asked = false;
  let clock = 0;
  let before = Infinity; // how far the visitor was
  let quiet = 0; // the time from which he may speak again
  let now = null; // what is heard: { gain, pan }
  let met = false;
  let welcomed = false;
  let parted = -Infinity;
  let flown = -Infinity;

  function load(ctx) {
    asked = true;
    for (const line of LINES) {
      read(line)
        .then((bytes) => ctx.decodeAudioData(bytes))
        .then((sound) => (sounds[line] = sound))
        .catch(() => (sounds[line] = null));
    }
  }

  const rested = (line) => clock - (said[line] ?? -Infinity) > AGAIN[line];

  /** False while the recording is still on its way. */
  function say(line, { ctx, effects }) {
    const sound = sounds[line];
    if (sound === undefined) return false;
    said[line] = clock;
    if (!sound) return true;
    const source = ctx.createBufferSource();
    const gain = ctx.createGain();
    const pan = ctx.createStereoPanner();
    source.buffer = sound;
    source.connect(gain);
    gain.connect(pan);
    pan.connect(effects);
    now = { gain, pan };
    quiet = clock + sound.duration + PAUSE;
    source.start();
    return true;
  }

  function choose(far, warn, audio) {
    if (clock - flown < PATIENCE && far < GONE && rested("fly-1")) {
      // After that a welcome would come too late.
      if (!say("fly-1", audio)) return;
      said["feed-2"] = clock;
      welcomed = true;
    } else if (!met && far < MEET && clock - parted > AGAIN_AFTER) {
      if (say("salam-1", audio)) [met, welcomed] = [true, false];
    } else if (met && far > PART) {
      if (far > GONE || say("bye-1", audio)) [met, parted] = [false, clock];
    } else if (met && !welcomed && far < TALK) {
      if (say("salam-2", audio)) welcomed = true;
    } else if (warn && far < WARN && rested("feed-2")) say("feed-2", audio);
  }

  return {
    /** The visitor has driven his birds away. */
    birdsFled() {
      flown = clock;
    },
    /** visitor: null for one who is not to be spoken to. ear: from where he is heard. */
    update(dt, man, visitor, ear, audio) {
      if (!audio?.ctx || audio.paused) return;
      clock += dt;
      const far = Math.hypot(man.x - ear.x, man.y - ear.y, man.z - ear.z);
      if (!asked && far < LOAD) load(audio.ctx);
      const coming = before - far > COMING * dt;
      before = far;
      if (visitor && clock >= quiet) choose(far, coming && man.doing === "feed", audio);
      if (!now) return;
      now.gain.gain.value = carries(far);
      now.pan.pan.value = audio.panTo(man.x, man.z);
      if (clock >= quiet) now = null;
    },
  };
}
