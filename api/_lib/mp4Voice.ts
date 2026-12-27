/**
 * An MP4 recording with AAC, as Safari writes it (and Chrome, where the device can). Used by chatVoiceFile.ts alone.
 *
 * MP4 is boxes inside boxes: a length, four letters, then the content. The sound is in mdat; the tables that say where each piece
 * of it lies are in moov for the whole file, or in a moof before each part of it. Both are read. Every box that is not on the list
 * below becomes free, of the same length, with zeros in it, and so do the bytes of mdat that no table points to.
 * Each piece of AAC-LC is 1,024 samples: the length of the sound is their number, and it is compared with the times of the tables.
 */
import { broken, wrongCodec } from './voiceError.js';

/** What stays, by the box around it. */
const KEPT: Record<string, ReadonlySet<string>> = {
  file: new Set(['ftyp', 'moov', 'moof', 'mdat']),
  moov: new Set(['mvhd', 'trak', 'mvex']),
  mvex: new Set(['mehd', 'trex']),
  trak: new Set(['tkhd', 'edts', 'mdia']),
  edts: new Set(['elst']),
  mdia: new Set(['mdhd', 'hdlr', 'minf']),
  minf: new Set(['smhd', 'dinf', 'stbl']),
  dinf: new Set(['dref']),
  stbl: new Set(['stsd', 'stts', 'stsc', 'stsz', 'stco', 'co64', 'sgpd', 'sbgp']),
  mp4a: new Set(['esds']),
  moof: new Set(['mfhd', 'traf']),
  traf: new Set(['tfhd', 'tfdt', 'trun', 'sgpd', 'sbgp']),
};
const SAMPLES_IN_PIECE = 1024;
const RATES = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350];
/** A minute at 96 kHz has 5,700 pieces. */
const PIECES_MAX = 7000;
const BOXES_MAX = 10_000;

interface Box { type: string; at: number; data: number; end: number }
interface Track { rate: number; scale: number }

export function cleanMp4(file: Buffer): number {
  let boxes = 0;
  let track: Track | null = null;
  const sound: [start: number, end: number][] = [];
  /** Where the pieces lie. */
  const used: [start: number, end: number][] = [];
  let pieces = 0;
  /** The end of the last piece, in the units of the track. */
  let until = 0;
  let defaults = { duration: 0, size: 0 };

  /** The boxes between two places. What is not kept is blanked. */
  function inside(from: number, end: number, around: string): Box[] {
    const kept: Box[] = [];
    for (let at = from; at < end;) {
      boxes += 1;
      if (boxes > BOXES_MAX || at + 8 > end) return broken();
      let length = file.readUInt32BE(at);
      let data = at + 8;
      if (length === 1) { length = Number(file.readBigUInt64BE(data)); data += 8; }
      // Zero: to the end of the file. Only for the sound
      else if (length === 0 && around === 'file') length = end - at;
      const until = at + length;
      if (until < data || until > end) return broken();
      const type = file.toString('latin1', at + 4, at + 8);
      if (KEPT[around].has(type)) {
        kept.push({ type, at, data, end: until });
      } else {
        file.write('free', at + 4, 'latin1');
        file.fill(0, data, until);
      }
      at = until;
    }
    return kept;
  }
  const only = (list: Box[], type: string): Box => { const found = list.filter((b) => b.type === type); return found.length === 1 ? found[0] : broken(); };
  const maybe = (list: Box[], type: string): Box | undefined => (list.some((b) => b.type === type) ? only(list, type) : undefined);
  /** Numbers of 32 bits, all inside the box. */
  const word = (box: Box, offset: number): number => (box.data + offset + 4 > box.end ? broken() : file.readUInt32BE(box.data + offset));
  const long = (box: Box, offset: number): number => word(box, offset) * 2 ** 32 + word(box, offset + 4);
  const versionOf = (box: Box) => word(box, 0) >>> 24;
  const flagsOf = (box: Box) => word(box, 0) & 0xffffff;
  /** How many entries a table says it has. They must fill it exactly: nothing is hidden after them. */
  function entries(box: Box, size: number, max: number, start = 4): number {
    const count = word(box, start);
    return count <= max && box.data + start + 4 + count * size === box.end ? count : broken();
  }
  function piece(start: number, size: number): void {
    pieces += 1;
    if (pieces > PIECES_MAX || size < 1) return broken();
    used.push([start, start + size]);
  }

  /** AAC-LC in one or two channels, from the description of the decoder (ISO 14496-1): numbers with a length, one inside the other. */
  function readDecoder(box: Box): number {
    let at = box.data + 4;
    const part = (tag: number): number => {
      if (file.readUInt8(at) !== tag) return broken();
      at += 1;
      let length = 0;
      for (let i = 0; ; i += 1) {
        const byte = file.readUInt8(at);
        at += 1;
        length = length * 128 + (byte & 127);
        if (!(byte & 128)) break;
        if (i === 3) return broken();
      }
      return at + length > box.end ? broken() : length;
    };
    part(3);
    // Flags of things a file of one track does not have
    if (file.readUInt8(at + 2) & 0xe0) return broken();
    at += 3;
    part(4);
    if (file.readUInt8(at) !== 0x40) return wrongCodec();
    at += 13;
    if (part(5) < 2) return broken();
    const config = file.readUInt16BE(at);
    const rate = RATES[(config >> 7) & 15];
    const channels = (config >> 3) & 15;
    if (config >> 11 !== 2 || !rate || channels < 1 || channels > 2) return wrongCodec();
    return rate;
  }

  function readTrack(trak: Box): void {
    const parts = inside(trak.data, trak.end, 'trak');
    const edit = maybe(parts, 'edts');
    if (edit) inside(edit.data, edit.end, 'edts');
    const mdia = only(parts, 'mdia');
    const media = inside(mdia.data, mdia.end, 'mdia');
    const kind = only(media, 'hdlr');
    if (word(kind, 8) !== 0x736f756e) return wrongCodec(); // soun
    // The name of the handler: words of a program, up to the zero at its end
    file.fill(0, kind.data + 24, kind.end);
    const head = only(media, 'mdhd');
    const scale = word(head, versionOf(head) ? 20 : 12);
    if (!scale) return broken();
    const minf = only(media, 'minf');
    const info = inside(minf.data, minf.end, 'minf');
    const dinf = maybe(info, 'dinf');
    if (dinf) {
      const dref = only(inside(dinf.data, dinf.end, 'dinf'), 'dref');
      // One place for the sound, and it is this file: never an address
      if (word(dref, 4) !== 1 || word(dref, 8) !== 12 || dref.data + 20 !== dref.end || !(word(dref, 16) & 1)) return broken();
    }
    const stbl = only(info, 'stbl');
    const tables = inside(stbl.data, stbl.end, 'stbl');

    const stsd = only(tables, 'stsd');
    const type = file.toString('latin1', stsd.data + 12, stsd.data + 16);
    const entry: Box = { type, at: stsd.data + 8, data: stsd.data + 16, end: stsd.data + 8 + word(stsd, 8) };
    if (type !== 'mp4a') return wrongCodec();
    // Version 0 of the entry: the others are of QuickTime
    if (word(stsd, 4) !== 1 || entry.end !== stsd.end || word(entry, 8) >>> 16) return broken();
    track = { scale, rate: readDecoder(only(inside(entry.data + 28, entry.end, 'mp4a'), 'esds')) };

    readTables(tables);
  }

  /** The pieces of a file with one table for all of it. With moof the tables are there, and empty. */
  function readTables(tables: Box[]): void {
    const sizes = only(tables, 'stsz');
    const one = word(sizes, 4);
    const count = one ? word(sizes, 8) : entries(sizes, 4, PIECES_MAX, 8);
    if (count > PIECES_MAX) return broken();
    const times = only(tables, 'stts');
    let timed = 0;
    for (let i = 0, n = entries(times, 8, PIECES_MAX); i < n; i += 1) {
      timed += word(times, 8 + i * 8);
      until += word(times, 8 + i * 8) * word(times, 12 + i * 8);
    }
    const places = maybe(tables, 'stco') ?? only(tables, 'co64');
    const wide = places.type === 'co64';
    const chunks = entries(places, wide ? 8 : 4, PIECES_MAX);
    const groups = only(tables, 'stsc');
    const runs = entries(groups, 12, PIECES_MAX);
    let done = 0;
    let run = 0;
    for (let chunk = 1; chunk <= chunks; chunk += 1) {
      while (run + 1 < runs && word(groups, 8 + (run + 1) * 12) <= chunk) run += 1;
      let start = wide ? long(places, chunk * 8) : word(places, 4 + chunk * 4);
      const inChunk = runs ? word(groups, 12 + run * 12) : 0;
      if (inChunk < 1 || done + inChunk > count) return broken();
      for (let i = 0; i < inChunk; i += 1, done += 1) {
        const size = one || word(sizes, 12 + done * 4);
        piece(start, size);
        start += size;
      }
    }
    if (done !== count || timed !== count) return broken();
  }

  /** A part of a file that was written as it was recorded. */
  function readPart(moof: Box): void {
    if (!track) return broken();
    const traf = only(inside(moof.data, moof.end, 'moof'), 'traf');
    const parts = inside(traf.data, traf.end, 'traf');
    const head = only(parts, 'tfhd');
    const flags = flagsOf(head);
    let at = 8;
    const next = (flag: number, size: 4 | 8, otherwise: number): number => {
      if (!(flags & flag)) return otherwise;
      at += size;
      return size === 8 ? long(head, at - 8) : word(head, at - 4);
    };
    const base = next(0x1, 8, moof.at);
    next(0x2, 4, 0);
    const duration = next(0x8, 4, defaults.duration);
    const size = next(0x10, 4, defaults.size);

    const start = maybe(parts, 'tfdt');
    let time = start ? (versionOf(start) ? long(start, 4) : word(start, 4)) : until;
    let place = base;
    for (const run of parts.filter((b) => b.type === 'trun')) {
      const has = flagsOf(run);
      const count = word(run, 4);
      if (count > PIECES_MAX) return broken();
      let from = 8;
      if (has & 0x1) { place = base + (word(run, from) | 0); from += 4; }
      if (has & 0x4) from += 4;
      for (let i = 0; i < count; i += 1) {
        if (has & 0x100) { time += word(run, from); from += 4; } else time += duration;
        let length = size;
        if (has & 0x200) { length = word(run, from); from += 4; }
        if (has & 0x400) from += 4;
        if (has & 0x800) from += 4;
        piece(place, length);
        place += length;
      }
      if (run.data + from !== run.end) return broken();
    }
    until = Math.max(until, time);
  }

  /** The bytes of the sound that belong to no piece. Every piece must lie in it, and none on another. */
  function blankUnused(): void {
    used.sort((a, b) => a[0] - b[0]);
    let next = 0;
    for (const [start, end] of sound) {
      let at = start;
      while (next < used.length && used[next][0] < end) {
        if (used[next][0] < at || used[next][1] > end) return broken();
        file.fill(0, at, used[next][0]);
        at = used[next][1];
        next += 1;
      }
      file.fill(0, at, end);
    }
    if (next !== used.length) return broken();
  }

  const top = inside(0, file.length, 'file');
  if (top[0]?.type !== 'ftyp') return broken();
  const moov = inside(only(top, 'moov').data, only(top, 'moov').end, 'moov');
  const parted = maybe(moov, 'mvex');
  if (parted) {
    const trex = only(inside(parted.data, parted.end, 'mvex'), 'trex');
    defaults = { duration: word(trex, 12), size: word(trex, 16) };
  }
  if (moov.filter((b) => b.type === 'trak').length !== 1) return wrongCodec();
  readTrack(only(moov, 'trak'));
  for (const box of top) {
    if (box.type === 'moof') readPart(box);
    else if (box.type === 'mdat') sound.push([box.data, box.end]);
  }
  blankUnused();
  const { rate, scale } = track ?? broken();
  if (!pieces) return broken();
  return Math.max((pieces * SAMPLES_IN_PIECE) / rate, until / scale) * 1000;
}
