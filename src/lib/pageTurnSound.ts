/**
 * The sound of a page being turned: a real recording, public/sounds/page-turn.mp3
 * ("PageFlip_01" by shatner4, https://freesound.org/s/366513/, licence CC0).
 * The leaf (components/mushaf/PageLeaf) turns for exactly as long as the paper is heard.
 * It can be switched off from the Mushaf's info window.
 */
const FILE = '/sounds/page-turn.mp3';
const OFF_KEY = 'matin_page_turn_sound_off';

/** The recording is silent before this moment and after the end of the turn. */
const SOUND_START = 0.1;
export const PAGE_TURN_SECONDS = 0.68;
/** Where in the turn (0..1) the paper snaps over: the loudest moment of the recording. */
export const PAGE_TURN_SNAP = (0.48 - SOUND_START) / PAGE_TURN_SECONDS;

export function isPageTurnSoundOn(): boolean {
  try { return localStorage.getItem(OFF_KEY) !== '1'; } catch { return true; }
}

export function setPageTurnSoundOn(on: boolean): void {
  try {
    if (on) localStorage.removeItem(OFF_KEY);
    else localStorage.setItem(OFF_KEY, '1');
  } catch { /* private mode: stays as it is */ }
}

let ctx: AudioContext | null = null;
let buffer: AudioBuffer | null = null;
let loading: Promise<void> | null = null;
let playing: AudioBufferSourceNode | null = null;

/** Gets the sound ready, so the first page is not late. Call it on a touch: browsers ask for one. */
export function preparePageTurnSound(): Promise<void> {
  if (!isPageTurnSoundOn()) return Promise.resolve();
  try {
    const Ctor = window.AudioContext || (window as any).webkitAudioContext;
    if (!Ctor) return Promise.resolve();
    if (!ctx) ctx = new Ctor();
    const audio = ctx;
    if (!loading) {
      loading = fetch(FILE)
        .then((res) => { if (!res.ok) throw new Error(String(res.status)); return res.arrayBuffer(); })
        .then((data) => audio.decodeAudioData(data))
        .then((decoded) => { buffer = decoded; })
        .catch(() => { loading = null; }); // tried again on the next touch
    }
    const running = audio.state === 'running' ? null : audio.resume().catch(() => {});
    return Promise.all([loading, running]).then(() => {});
  } catch {
    return Promise.resolve();
  }
}

export function playPageTurn(): void {
  if (!isPageTurnSoundOn()) return;
  const start = () => {
    if (!ctx || !buffer) return;
    try { playing?.stop(); } catch { /* already over */ }
    const source = ctx.createBufferSource();
    const gain = ctx.createGain();
    source.buffer = buffer;
    gain.gain.value = 1.6; // the recording is quiet
    source.connect(gain).connect(ctx.destination);
    source.start(0, SOUND_START, PAGE_TURN_SECONDS);
    playing = source;
  };
  if (ctx?.state === 'running' && buffer) return start();
  // A sound that comes after the page has turned is worse than none.
  const asked = Date.now();
  void preparePageTurnSound().then(() => { if (ctx?.state === 'running' && Date.now() - asked < 120) start(); });
}
