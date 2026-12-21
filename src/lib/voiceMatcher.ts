/**
 * Matching of the audio challenge, without React or a microphone: which words of which card the
 * player has recited. Each card has a pointer that only moves to the next word in order; a wrong
 * word leaves it where it is, and saying the awaited word goes on from there.
 *
 *  - Cards that begin alike move together; the first word that belongs to one card only makes it
 *    the current card. Nothing is shown before that, and only the current card may be stumbled in.
 *  - Starting the verse again runs beside the stuck pointer; whichever ends first opens the card.
 *  - The card's opening words are already on screen, so saying them is optional.
 */
import { heardWords, joinHeard, matchesJoined, matchesWord, voiceWord, type VoiceWord } from './voiceWords';

export type VoiceWordState = 'correct' | 'missed';
export type VoiceWordStates = Record<string, Record<number, VoiceWordState>>;
export interface SpeechSegment { text: string; isFinal: boolean }
export interface VoiceVerse { id: string; text: string }
/** `expected` is empty when no card was waiting for a word. */
export interface RejectedWord { expected: string; heard: string }

interface CardWord extends VoiceWord { optional: boolean }
interface Card {
  id: string;
  words: CardWord[];
  /** The pointer passes this once the words said fit no other card (Infinity: they always do). */
  ownFrom: number;
  /** Two or more words to say: one word heard by chance cannot open it. */
  long: boolean;
}
interface CardState {
  opened: boolean;
  /** Pointer of the current card: it waits for its word as long as needed. 0: never the current card. */
  main: number;
  /** First word the player said, for the words shown. */
  from: number;
  /** Pointer of an attempt from the beginning. 0: none. */
  run: number;
  runFrom: number;
  runLength: number;
  /** Set when the attempt's first word is both an opening word and the first word after the opening. */
  runOther: number;
  /** main before this attempt, and how many of its words main took as well. */
  mainBefore: number;
  mainTaken: number;
  /** Unknown words since the attempt stopped at its word. */
  gap: number;
  missed: Set<number>;
  /** Same, before we know the attempt is for this card. */
  runMissed: Set<number>;
}
interface State {
  cards: CardState[];
  active: number;
  /** A finished card that begins a longer one: opened once the player does not go on with that. */
  pending: number;
  /** Next word may begin a card without its opening words. */
  fresh: boolean;
  /** `fresh`, then only words that fit nowhere: a long card may still begin. */
  waiting: boolean;
  rejected: RejectedWord[];
}

/** Unknown words after which an attempt that is not yet for one card is dropped. */
const MAX_GAP = 6;
const MAX_JOINED = 6;

const copy = (s: State): State => ({
  ...s,
  rejected: [...s.rejected],
  cards: s.cards.map((c) => ({ ...c, missed: new Set(c.missed), runMissed: new Set(c.runMissed) })),
});

const splitVerse = (text: string): VoiceWord[] =>
  (text || '').split(' ').filter(Boolean).map((w, i) => voiceWord(w, i)).filter((w): w is VoiceWord => w !== null);

const sameWord = (a: VoiceWord, b: VoiceWord): boolean => a.main === b.main || a.sure.has(b.main);

/** Where the opening words are in the verse: [first, after last], or null. Words may be joined (يأيها / يا أيها). */
function findOpening(words: VoiceWord[], opening: string[]): [number, number] | null {
  if (opening.length === 0) return null;
  const none = new Set<string>();
  for (let start = 0; start < words.length; start++) {
    let w = start;
    let o = 0;
    while (o < opening.length && w < words.length) {
      const n = [1, 2, 3].find((k) => o + k <= opening.length && matchesWord(words[w], joinHeard(opening.slice(o, o + k)), none, false));
      if (n) { w++; o += n; continue; }
      if (w + 1 < words.length && joinHeard([words[w].main, words[w + 1].main]) === opening[o]) { w += 2; o++; continue; }
      break;
    }
    if (o === opening.length) return [start, w];
  }
  return null;
}

export class VoiceRound {
  private cards: Card[];
  private cardWords = new Set<string>();
  private opening: string[];
  /** Before the current recognition session; its results are replayed on this each time they change. */
  private base: State;
  private now: State;
  private session: unknown = null;
  private skip = { segments: 0, words: 0 };
  private rejectedSent = 0;
  private onRejected?: (word: RejectedWord) => void;

  constructor(opening: string, verses: VoiceVerse[], options: { onRejected?: (word: RejectedWord) => void } = {}) {
    this.onRejected = options.onRejected;
    const openingWords = splitVerse(opening);
    this.opening = openingWords.map((w) => w.main);
    this.cards = verses.map((v) => {
      const words = splitVerse(v.text);
      const at = findOpening(words, this.opening);
      const whole = at !== null && at[0] === 0 && at[1] === words.length;
      return {
        id: v.id,
        ownFrom: 0,
        long: false,
        words: words.map((w, i) => ({ ...w, optional: at !== null && !whole && i >= at[0] && i < at[1] })),
      };
    });
    for (const c of this.cards) for (const w of c.words) w.sure.forEach((s) => this.cardWords.add(s));
    const required = this.cards.map((c) => c.words.map((_, i) => i).filter((i) => !c.words[i].optional));
    this.cards.forEach((c, i) => {
      let shared = 0;
      this.cards.forEach((other, j) => {
        if (i === j) return;
        let n = 0;
        while (n < required[i].length && n < required[j].length
          && sameWord(c.words[required[i][n]], other.words[required[j][n]])) n++;
        shared = Math.max(shared, n);
      });
      c.long = required[i].length > 1;
      c.ownFrom = shared < required[i].length ? required[i][shared] : Infinity;
    });
    this.base = {
      cards: this.cards.map(() => ({
        opened: false, main: 0, from: 0, run: 0, runFrom: 0, runLength: 0, runOther: 0, mainBefore: 0, mainTaken: 0, gap: 0,
        missed: new Set<number>(), runMissed: new Set<number>(),
      })),
      active: -1, pending: -1, fresh: true, waiting: false, rejected: [],
    };
    this.now = copy(this.base);
  }

  /** Everything heard so far belongs to the previous question. */
  skipHeard(session: unknown, segments: SpeechSegment[]) {
    this.session = session;
    const last = segments.length - 1;
    this.skip = last < 0 ? { segments: 0, words: 0 } : { segments: last, words: heardWords(segments[last].text).length };
  }

  /**
   * All results of a recognition session, each time they change. Returns the cards opened by this
   * call, in order. Red marks come from final results only.
   */
  hear(session: unknown, segments: SpeechSegment[]): string[] {
    if (session !== this.session) {
      this.base = copy(this.now);
      if (this.base.pending >= 0) this.open(this.base, this.base.pending);
      this.session = session;
      this.skip = { segments: 0, words: 0 };
    }
    const openedBefore = this.now.cards.map((c) => c.opened);
    const s = copy(this.base);
    const openCount = () => s.cards.filter((c) => c.opened).length;
    let previous: string[] = [];
    let openBefore = 0;
    segments.forEach((segment, i) => {
      if (i < this.skip.segments) return;
      let words = heardWords(segment.text);
      const all = words;
      if (i === this.skip.segments && this.skip.words > 0) words = words.slice(this.skip.words);
      // Chrome on Android may send each result again with the words before it. (Not after a card
      // opened: the player may well begin the next one with the same words.)
      else if (openBefore === openCount() && previous.length > 0 && all.length > previous.length && previous.every((w, k) => w === all[k])) {
        words = words.slice(previous.length);
      }
      previous = all;
      openBefore = openCount();
      s.fresh = true;
      s.waiting = false;
      this.listen(s, words, segment.isFinal);
      if (segment.isFinal && s.pending >= 0) this.open(s, s.pending);
    });
    // An opened card stays open even if the recognizer changes its mind.
    const openedNow = s.cards.map((c, i) => (c.opened && !openedBefore[i] ? i : -1)).filter((i) => i >= 0);
    s.cards.forEach((c, i) => { if (openedBefore[i]) c.opened = true; });
    if (s.active >= 0 && s.cards[s.active].opened) s.active = -1;
    this.now = s;
    if (this.onRejected) s.rejected.slice(this.rejectedSent).forEach(this.onRejected);
    this.rejectedSent = Math.max(this.rejectedSent, s.rejected.length);
    return openedNow.map((i) => this.cards[i].id);
  }

  /** By card id, then by the word's index in the verse text. Mistakes appear once the card is open. */
  wordStates(): VoiceWordStates {
    const out: VoiceWordStates = {};
    this.now.cards.forEach((c, i) => {
      const states: Record<number, VoiceWordState> = {};
      this.cards[i].words.forEach((w, k) => {
        if (c.opened) states[w.display] = c.missed.has(k) ? 'missed' : 'correct';
        else if (k >= c.from && k < c.main) states[w.display] = 'correct';
      });
      if (Object.keys(states).length > 0) out[this.cards[i].id] = states;
    });
    return out;
  }

  private listen(s: State, words: string[], isFinal: boolean) {
    let i = 0;
    while (i < words.length) {
      let used = 0;
      for (let n = 1; n <= MAX_JOINED && i + n <= words.length && !used; n++) {
        if (this.step(s, joinHeard(words.slice(i, i + n)), n > 1)) used = n;
      }
      if (!used) this.unknown(s, words[i], isFinal);
      i += used || 1;
    }
  }

  /** The pointer after hearing the word at `from`, or -1. Optional words may be passed over. */
  private next(card: Card, from: number, heard: string, joined: boolean): number {
    for (let q = from; q < card.words.length; q++) {
      if (matchesWord(card.words[q], heard, this.cardWords, !joined)) return q + 1;
      const after = card.words[q + 1];
      if (after && matchesJoined(joinHeard([card.words[q].main, after.main]), heard)) return q + 2;
      if (!card.words[q].optional) break;
    }
    return -1;
  }

  /** The attempt's pointer after hearing the word, or -1. */
  private nextOfRun(c: CardState, card: Card, heard: string, joined: boolean): number {
    const n = this.next(card, c.run, heard, joined);
    return n < 0 && c.runLength === 1 && c.runOther > 0 ? this.next(card, c.runOther, heard, joined) : n;
  }

  private startRun(c: CardState, card: Card, start: number, heard: string) {
    const first = this.awaited(card, 0);
    c.run = start;
    c.runLength = 1;
    c.gap = 0;
    c.runOther = start <= first && matchesWord(card.words[first], heard, this.cardWords, false) ? first + 1 : 0;
  }

  /** The word the pointer waits for. */
  private awaited(card: Card, from: number): number {
    let q = from;
    while (q < card.words.length - 1 && card.words[q].optional) q++;
    return q;
  }

  private repeats(card: Card, pointer: number, heard: string): boolean {
    return pointer > 0 && matchesWord(card.words[pointer - 1], heard, this.cardWords, false);
  }

  private has(card: Card, heard: string, from = 0): boolean {
    return card.words.some((w, i) => i >= from && w.sure.has(heard));
  }

  private stopRun(c: CardState) {
    c.run = 0; c.runLength = 0; c.gap = 0;
  }

  private open(s: State, index: number) {
    const c = s.cards[index];
    if (c.run > c.main || c.main === 0) c.runMissed.forEach((m) => c.missed.add(m));
    c.opened = true;
    s.pending = -1;
    s.active = -1;
    s.fresh = true;
    s.cards.forEach((x) => { this.stopRun(x); x.runMissed.clear(); });
  }

  /** One heard word. False when it fits nowhere; the state is then unchanged. */
  private step(s: State, heard: string, joined: boolean): boolean {
    if (s.pending >= 0) {
      const goesOn = s.cards.some((c, i) => i !== s.pending && c.run > 0 && this.nextOfRun(c, this.cards[i], heard, joined) > 0);
      if (goesOn) s.pending = -1;
      else if (!joined) this.open(s, s.pending);
    }

    const active = s.active >= 0 ? s.cards[s.active] : null;
    const activeCard = active ? this.cards[s.active] : null;
    let taken = false;
    if (active && activeCard) {
      const result = this.stepActive(active, activeCard, heard, joined);
      if (active.main >= activeCard.words.length && this.mainHolds(active)) { this.open(s, s.active); return true; }
      if (result === 'own') {
        s.cards.forEach((c, i) => { if (i !== s.active) this.stopRun(c); });
        s.fresh = false;
        return true;
      }
      taken = result === 'shared';
    }

    // Attempts of the other cards.
    const ate: number[] = [];
    s.cards.forEach((c, i) => {
      if (i === s.active) return;
      const card = this.cards[i];
      if (c.run > 0) {
        const n = this.nextOfRun(c, card, heard, joined);
        if (n > 0) { c.run = n; c.runLength++; c.gap = 0; ate.push(i); return; }
        if (this.repeats(card, c.run, heard)) { ate.push(i); return; }
      }
      const start = this.next(card, 0, heard, joined);
      if (start <= 0) return;
      const byOpening = card.words[start - 1].optional;
      const retry = c.run > this.awaited(card, 0);
      const ofActive = activeCard !== null && active !== null && this.has(activeCard, heard, active.main);
      // The first word of a verse is a beginning wherever it is said, like the opening words.
      const begins = s.fresh || (card.long && (s.waiting || start === 1));
      if (!byOpening && !retry && (!begins || ofActive)) return;
      if (!retry) c.runMissed.clear();
      this.startRun(c, card, start, heard);
      c.runFrom = start - 1;
      ate.push(i);
    });

    if (ate.length === 0) {
      if (taken) s.fresh = false;
      return taken;
    }
    s.fresh = this.opening.includes(heard);
    s.waiting = false;
    s.cards.forEach((c, i) => {
      if (i !== s.active && !ate.includes(i) && c.run > 0 && !this.has(this.cards[i], heard, c.run)) this.stopRun(c);
    });

    const own = ate.find((i) => s.cards[i].run > this.cards[i].ownFrom);
    if (own !== undefined) this.makeActive(s, own);
    else {
      const done = ate.filter((i) => s.cards[i].run >= this.cards[i].words.length && !s.cards[i].opened);
      if (done.length > 0) {
        const longer = ate.some((i) => !s.cards[i].opened && s.cards[i].run < this.cards[i].words.length);
        if (longer) s.pending = done[0];
        else this.open(s, done[0]);
      }
    }
    return true;
  }

  private makeActive(s: State, index: number) {
    if (s.active >= 0 && s.active !== index) {
      const old = s.cards[s.active];
      if (old.run > 0 && old.runLength >= 2 && old.mainTaken !== old.runLength) old.main = old.mainBefore;
    }
    const c = s.cards[index];
    s.active = index;
    s.cards.forEach((x, i) => { if (i !== index) { this.stopRun(x); x.runMissed.clear(); } });
    c.runMissed.forEach((m) => c.missed.add(m));
    c.runMissed.clear();
    if (c.run >= c.main) {
      if (c.main === 0) c.from = c.runFrom;
      c.main = c.run;
      this.stopRun(c);
    } else {
      c.mainBefore = c.main; c.mainTaken = 0;
    }
    if (c.main >= this.cards[index].words.length) {
      if (c.opened) { s.active = -1; s.fresh = true; }
      else this.open(s, index);
    }
  }

  /** main is not a guess: no attempt from the beginning explains its last words better. */
  private mainHolds(c: CardState): boolean {
    return c.run === 0 || c.runLength < 2 || c.mainTaken === c.runLength;
  }

  /**
   * 'own': the word is this card's alone. 'shared': it may also begin another card. 'no': not for it.
   * While an attempt from the beginning runs, main may take the same words by coincidence; it goes
   * back when the attempt proves longer.
   */
  private stepActive(c: CardState, card: Card, heard: string, joined: boolean): 'own' | 'shared' | 'no' {
    const mainNext = c.main < card.words.length ? this.next(card, c.main, heard, joined) : -1;
    if (c.run > 0) {
      const runNext = this.nextOfRun(c, card, heard, joined);
      if (runNext > 0) {
        c.run = runNext;
        c.runLength++;
        if (mainNext > 0) { c.main = mainNext; c.mainTaken++; }
        const own = c.run > card.ownFrom;
        if (c.run >= c.mainBefore) {
          c.main = Math.max(c.run, c.mainTaken === c.runLength ? c.main : 0);
          this.stopRun(c);
        }
        return own ? 'own' : 'shared';
      }
      if (mainNext > 0 && this.mainHolds(c)) { c.main = mainNext; this.stopRun(c); return 'own'; }
      if (c.runLength >= 2 && c.mainTaken !== c.runLength) {
        // The new attempt stumbled too: the first pointer still waits for its own word.
        const back = this.next(card, c.mainBefore, heard, joined);
        if (back > 0) { c.main = back; this.stopRun(c); return 'own'; }
      }
      if (this.repeats(card, c.run, heard)) return 'own';
    } else if (this.repeats(card, c.main, heard) && mainNext <= 0) {
      return 'own';
    }

    const start = this.next(card, 0, heard, joined);
    if (c.run > 0 && start <= 0) return 'no';
    if (start > 0) {
      if (c.run > 0 && c.runLength >= 2 && c.mainTaken !== c.runLength) c.main = c.mainBefore;
      c.mainBefore = c.main;
      c.mainTaken = 0;
      this.startRun(c, card, start, heard);
      if (mainNext > 0) { c.main = mainNext; c.mainTaken = 1; }
      return 'shared';
    }
    if (mainNext > 0) { c.main = mainNext; return 'own'; }
    return 'no';
  }

  /** A word that fits nowhere: every pointer stays where it is. */
  private unknown(s: State, heard: string, isFinal: boolean) {
    const reject = (card: Card, at: number, marks: Set<number>) => {
      marks.add(at);
      if (this.onRejected) s.rejected.push({ expected: card.words[at].text, heard });
    };
    const elsewhere = this.cards.map((c) => this.has(c, heard));
    s.waiting = s.active < 0 && (s.fresh || s.waiting);
    s.fresh = this.opening.includes(heard);
    const before = s.rejected.length;
    if (s.active >= 0) {
      const c = s.cards[s.active];
      const card = this.cards[s.active];
      if (c.run > 0) {
        if (isFinal && c.runLength >= 2) reject(card, this.awaited(card, c.run), c.missed);
        if (c.runLength >= 2 && c.mainTaken !== c.runLength) c.main = c.mainBefore;
        this.stopRun(c);
      } else if (isFinal && !c.opened && !s.fresh && c.main < card.words.length) {
        reject(card, this.awaited(card, c.main), c.missed);
      }
    }
    s.cards.forEach((c, i) => {
      if (i === s.active || c.run === 0) return;
      const card = this.cards[i];
      const ofOther = elsewhere.some((e, k) => e && k !== i) && !this.has(card, heard, c.run);
      if (ofOther || ++c.gap > MAX_GAP) { this.stopRun(c); c.runMissed.clear(); return; }
      if (isFinal && !c.opened && c.run < card.words.length) reject(card, this.awaited(card, c.run), c.runMissed);
    });
    // No card was waiting for a word: logged too, or a card that never begins would leave no trace.
    if (this.onRejected && isFinal && s.rejected.length === before) s.rejected.push({ expected: '', heard });
  }
}
