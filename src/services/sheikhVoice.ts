/**
 * أصوات الشيخ في تحدي الحلقة.
 * One voice at a time: a new play() always cuts whatever is still speaking. Every failure
 * (blocked audio, missing file, bad decode) is swallowed: the challenge simply goes on silently.
 */
const BASE_URL = '/audio/sheikh/';
const MUTE_KEY = 'matin_sheikh_voice_muted';
/** The longest a clip may hold up the challenge while it is still downloading. */
const LOAD_WAIT_MS = 1500;
/** The breath between a question's number and the question itself. */
const NUMBER_PAUSE_MS = 200;
/** Recorded numbers: q_01 … q_20. Later questions are read without a number. */
export const MAX_NUMBERED_QUESTIONS = 20;

const GROUPS = {
  correct: ['correct_barak', 'correct_ahsant', 'correct_mashallah', 'correct_zadak'],
  wrong: ['wrong_try_again', 'wrong_learn'],
  end: ['end_jazak', 'end_waffaq', 'end_barak_goodbye'],
} as const;

type NumberClip = `q_${number}` | `q_0${number}`;

export type SheikhClip =
  | NumberClip
  | (typeof GROUPS)[keyof typeof GROUPS][number]
  | 'start_salam'
  | 'start_welcome'
  | 'q_choose_completion'
  | 'q_surah_name'
  | 'q_surah_names'
  /** Ready for a recitation challenge; the halaqah has none today, so it is never downloaded. */
  | 'q_listen_answer'
  | 'wrong_answer_shown'
  | 'timeup'
  | 'end_salam';

const numberClip = (n: number) => `q_${String(n).padStart(2, '0')}` as NumberClip;
const isNumberClip = (clip: SheikhClip) => /^q_\d+$/.test(clip);

const START_CLIPS: SheikhClip[] = ['start_salam', 'start_welcome', numberClip(1), numberClip(2), numberClip(3)];
const REST_CLIPS: SheikhClip[] = [
  'q_choose_completion',
  'q_surah_name',
  'q_surah_names',
  ...GROUPS.correct,
  ...GROUPS.wrong,
  'wrong_answer_shown',
  'timeup',
  ...GROUPS.end,
  'end_salam',
];

const wait = (ms: number) => new Promise<null>((resolve) => setTimeout(() => resolve(null), ms));

// Compressed bytes only (~330 KB in all); a clip is decoded when it plays, to keep phone memory low.
const files = new Map<SheikhClip, Promise<ArrayBuffer | null>>();
const lastPicked: Partial<Record<keyof typeof GROUPS, SheikhClip>> = {};
const muteListeners = new Set<() => void>();

let ctx: AudioContext | null = null;
let turn = 0;
let cutCurrent: (() => void) | null = null;
let speaking = false;
let speakingListener: ((speaking: boolean) => void) | null = null;
let muted = false;
try {
  muted = localStorage.getItem(MUTE_KEY) === '1';
} catch {}

function setSpeaking(next: boolean) {
  if (speaking === next) return;
  speaking = next;
  speakingListener?.(next);
}

function load(clip: SheikhClip): Promise<ArrayBuffer | null> {
  let file = files.get(clip);
  if (!file) {
    file = fetch(`${BASE_URL}${clip}.mp3`)
      .then((res) => (res.ok ? res.arrayBuffer() : null))
      .catch(() => null)
      .then((bytes) => {
        if (!bytes) files.delete(clip); // let a later attempt retry
        return bytes;
      });
    files.set(clip, file);
  }
  return file;
}

/** Resolves true only if the clip was really heard. */
async function playClip(clip: SheikhClip, isCurrent: () => boolean): Promise<boolean> {
  const audio = ctx;
  if (!audio) return false;
  try {
    if (audio.state !== 'running') {
      await Promise.race([audio.resume(), wait(300)]);
      if ((audio.state as string) !== 'running') return false;
    }
    const bytes = await Promise.race([load(clip), wait(LOAD_WAIT_MS)]);
    if (!bytes || !isCurrent()) return false;
    // An iPhone may never answer this when its sound was taken by a call or another app.
    const buffer = await Promise.race([audio.decodeAudioData(bytes.slice(0)), wait(LOAD_WAIT_MS)]);
    if (!buffer || !isCurrent() || muted) return false;
    await new Promise<void>((resolve) => {
      const source = audio.createBufferSource();
      source.buffer = buffer;
      source.connect(audio.destination);
      const finish = () => {
        clearTimeout(guard);
        cutCurrent = null;
        source.onended = null;
        try {
          source.stop();
        } catch {}
        source.disconnect();
        resolve();
      };
      // `ended` never fires if the system suspends audio mid-clip.
      const guard = setTimeout(finish, buffer.duration * 1000 + 700);
      source.onended = finish;
      cutCurrent = finish;
      source.start();
      setSpeaking(true);
    });
    return true;
  } catch {
    return false;
  }
}

export const sheikhVoice = {
  /** Must run inside a tap/click/key press: browsers block sound until then. */
  unlock() {
    try {
      ctx ||= new AudioContext();
      if (ctx.state !== 'running') void ctx.resume().catch(() => {});
    } catch {}
  },

  preloadStart() {
    if (!muted) START_CLIPS.forEach((clip) => void load(clip));
  },

  /** One file after another, so it never competes with the game for the connection. */
  async preloadRest() {
    for (const clip of REST_CLIPS) {
      if (muted) return;
      await load(clip);
    }
  },

  /** Downloads the numbers a challenge of `count` questions will need, and no more. */
  async preloadNumbers(count: number) {
    for (let n = 1; n <= Math.min(count, MAX_NUMBERED_QUESTIONS); n++) {
      if (muted) return;
      await load(numberClip(n));
    }
  },

  /** What he says for the question at `index` (from 0): its number, if recorded, then the question. */
  questionClips(index: number, question: SheikhClip): SheikhClip[] {
    return index < MAX_NUMBERED_QUESTIONS ? [numberClip(index + 1), question] : [question];
  },

  /** Speaks the clips in order. Resolves true if it ran to the end, false if something cut it. */
  async play(clips: SheikhClip[], onClip?: (clip: SheikhClip) => void): Promise<boolean> {
    sheikhVoice.stop();
    const mine = turn;
    const isCurrent = () => mine === turn;
    for (const clip of clips) {
      onClip?.(clip);
      const heard = !muted && (await playClip(clip, isCurrent));
      if (heard && isNumberClip(clip) && isCurrent() && !muted) await wait(NUMBER_PAUSE_MS);
      if (!isCurrent()) return false;
    }
    setSpeaking(false);
    return true;
  },

  stop() {
    turn++;
    cutCurrent?.();
    setSpeaking(false);
  },

  /** A random clip of the group, never the one picked just before it. */
  pick(group: keyof typeof GROUPS): SheikhClip {
    const choices = (GROUPS[group] as readonly SheikhClip[]).filter((c) => c !== lastPicked[group]);
    const clip = choices[Math.floor(Math.random() * choices.length)];
    lastPicked[group] = clip;
    return clip;
  },

  isMuted: () => muted,

  setMuted(next: boolean) {
    muted = next;
    try {
      localStorage.setItem(MUTE_KEY, next ? '1' : '0');
    } catch {}
    // Cut only the sound; the sequence itself runs on, so nothing waiting on it gets stuck.
    if (next) {
      cutCurrent?.();
      setSpeaking(false);
    }
    muteListeners.forEach((listener) => listener());
  },

  subscribeMuted(listener: () => void) {
    muteListeners.add(listener);
    return () => {
      muteListeners.delete(listener);
    };
  },

  onSpeaking(listener: ((speaking: boolean) => void) | null) {
    speakingListener = listener;
  },

  dispose() {
    sheikhVoice.stop();
    speakingListener = null;
    void ctx?.close().catch(() => {});
    ctx = null;
  },
};
