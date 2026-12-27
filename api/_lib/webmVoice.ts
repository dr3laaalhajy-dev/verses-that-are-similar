/**
 * A WebM recording with Opus, as Chrome, the Android WebView, Firefox and Safari 18.4 write it. Used by chatVoiceFile.ts alone.
 *
 * WebM is elements inside elements: a number that names it, a length, then the content. A recorder that does not know its end yet
 * leaves the length of the segment and of its clusters open. Every element that is not on the list below becomes Void, of the same
 * length. The length of the sound is counted from the Opus packets (RFC 6716, section 3.1), and compared with their times.
 */
import { broken, wrongCodec } from './voiceError.js';

const EBML = 0x1a45dfa3;
const SEGMENT = 0x18538067;
const INFO = 0x1549a966;
const TRACKS = 0x1654ae6b;
const CLUSTER = 0x1f43b675;
const TRACK = 0xae;
const AUDIO = 0xe1;
const DOC_TYPE = 0x4282;
const TIME_SCALE = 0x2ad7b1;
const TRACK_NUMBER = 0xd7;
const TRACK_TYPE = 0x83;
const CODEC = 0x86;
const CODEC_HEAD = 0x63a2;
const ENCODINGS = 0x6d80;
const CLUSTER_TIME = 0xe7;
const SIMPLE_BLOCK = 0xa3;
const BLOCK_GROUP = 0xa0;
const BLOCK = 0xa1;
/** Names of programs. WebM wants them there, so only their words go. */
const PROGRAMS = new Set([0x4d80, 0x5741]);

/** What stays, by the element around it. */
const KEPT: Record<number, ReadonlySet<number>> = {
  // Versions and the type of the document
  [EBML]: new Set([0x4286, 0x42f7, 0x42f2, 0x42f3, DOC_TYPE, 0x4287, 0x4285]),
  [SEGMENT]: new Set([INFO, TRACKS, CLUSTER]),
  [INFO]: new Set([TIME_SCALE, 0x4489, ...PROGRAMS]),
  [TRACKS]: new Set([TRACK]),
  // Its numbers and flags, the codec with its delay and its head, and the sound
  [TRACK]: new Set([TRACK_NUMBER, 0x73c5, TRACK_TYPE, 0xb9, 0x88, 0x55aa, 0x9c, 0x23e383, CODEC, CODEC_HEAD, 0x56aa, 0x56bb, AUDIO, ENCODINGS]),
  [AUDIO]: new Set([0xb5, 0x78b5, 0x9f, 0x6264]),
  [CLUSTER]: new Set([CLUSTER_TIME, SIMPLE_BLOCK, BLOCK_GROUP]),
  [BLOCK_GROUP]: new Set([BLOCK, 0x9b, 0x75a2]),
};
/** A minute has 3,000 packets of 20 ms. */
const ELEMENTS_MAX = 40_000;

interface Element { id: number; at: number; data: number; end: number; open: boolean }

/** A length: how many bytes it takes is told by its first ones. All ones: open. */
function lengthAt(file: Buffer, at: number): { size: number; width: number; open: boolean } {
  const first = file.readUInt8(at);
  const width = Math.clz32(first) - 23;
  if (width > 8) return broken();
  let size = first & (0xff >> width);
  let open = size === 0xff >> width;
  for (let i = 1; i < width; i += 1) {
    const byte = file.readUInt8(at + i);
    if (byte !== 0xff) open = false;
    size = size * 256 + byte;
  }
  return { size, width, open };
}
function elementAt(file: Buffer, at: number, end: number): Element {
  const width = Math.clz32(file.readUInt8(at)) - 23;
  if (width > 4) return broken();
  const id = file.readUIntBE(at, width);
  const length = lengthAt(file, at + width);
  const data = at + width + length.width;
  // Only these two are written before their end is known
  if (length.open && id !== SEGMENT && id !== CLUSTER) return broken();
  const until = length.open ? end : data + length.size;
  if (until > end) return broken();
  return { id, at, data, end: until, open: length.open };
}

/** The same bytes as one empty element. */
function blank(file: Buffer, at: number, end: number): void {
  const total = end - at;
  if (total < 2) return broken();
  file.fill(0, at, end);
  file[at] = 0xec;
  let width = 1;
  while (total - 1 - width >= 2 ** (7 * width) - 1) width += 1;
  file.writeUIntBE(total - 1 - width + 2 ** (7 * width), at + 1, width);
}

function numberOf(file: Buffer, { data, end }: Element): number {
  let value = 0;
  for (let at = data; at < end; at += 1) value = value * 256 + file[at];
  return end > data && value <= 0xffffffffffff ? value : broken();
}
const wordOf = (file: Buffer, { data, end }: Element): string => file.toString('latin1', data, end).replace(/\0+$/, '');

/** How long one Opus packet sounds, in samples of 48 kHz. */
export function opusSamples(packet: Buffer): number {
  if (packet.length < 1) return broken();
  const kind = packet[0] >> 3;
  const frame = kind < 12 ? [480, 960, 1920, 2880][kind & 3] : kind < 16 ? [480, 960][kind & 1] : 120 << (kind & 3);
  const count = [1, 2, 2, 0][packet[0] & 3] || packet.readUInt8(1) & 63;
  // 120 ms is the most a packet may hold
  return count < 1 || count * frame > 5760 ? broken() : count * frame;
}

/** Blanks what is not needed, in place, and answers the length in ms. */
export function cleanWebm(file: Buffer): number {
  let elements = 0;
  let scale = 1_000_000;
  /** 0: not read yet. */
  let track = 0;
  let infos = 0;
  let samples = 0;
  let last = 0;

  function* inside(parent: Element, kept: ReadonlySet<number>): Generator<Element> {
    for (let at = parent.data; at < parent.end;) {
      elements += 1;
      if (elements > ELEMENTS_MAX) return broken();
      const element = elementAt(file, at, parent.end);
      if (!kept.has(element.id)) {
        if (element.open) return broken();
        blank(file, element.at, element.end);
      } else {
        yield element;
      }
      at = element.end;
    }
  }

  function readBlock(block: Element, clusterTime: number): void {
    if (!track) return broken();
    const number = lengthAt(file, block.data);
    const head = block.data + number.width;
    if (number.size !== track || head + 3 > block.end) return broken();
    // Several packets in one block: no recorder does it for a voice
    if (file[head + 2] & 0x06) return broken();
    const time = ((clusterTime + file.readInt16BE(head)) * scale) / 1e6;
    const packet = opusSamples(file.subarray(head + 3, block.end));
    samples += packet;
    last = Math.max(last, time + packet / 48);
  }

  function readTrack(entry: Element): void {
    if (track) return wrongCodec();
    let type = 0;
    let codec = '';
    let opus = false;
    for (const e of inside(entry, KEPT[TRACK])) {
      if (e.id === TRACK_NUMBER) track = numberOf(file, e);
      else if (e.id === TRACK_TYPE) type = numberOf(file, e);
      else if (e.id === CODEC) codec = wordOf(file, e);
      // One or two channels, and nothing after the head
      else if (e.id === CODEC_HEAD) opus = e.end - e.data === 19 && file.toString('latin1', e.data, e.data + 8) === 'OpusHead' && [1, 2].includes(file[e.data + 9]) && file[e.data + 18] === 0;
      else if (e.id === AUDIO) for (const _ of inside(e, KEPT[AUDIO]));
      // Compressed or encrypted: the packets would not be what they seem
      else if (e.id === ENCODINGS) return broken();
    }
    if (!track) return broken();
    if (type !== 2 || codec !== 'A_OPUS' || !opus) return wrongCodec();
  }

  function readCluster(cluster: Element): void {
    let time: number | null = null;
    for (const e of inside(cluster, KEPT[CLUSTER])) {
      if (e.id === CLUSTER_TIME) time = numberOf(file, e);
      else if (time === null) return broken();
      else if (e.id === SIMPLE_BLOCK) readBlock(e, time);
      else for (const b of inside(e, KEPT[BLOCK_GROUP])) if (b.id === BLOCK) readBlock(b, time);
    }
  }
  /** An open cluster ends where the next thing of the segment starts. */
  function endOfOpen(cluster: Element): number {
    for (let at = cluster.data; at < cluster.end;) {
      const width = Math.clz32(file.readUInt8(at)) - 23;
      // Inside a cluster every name is shorter than four bytes
      if (width === 4) return at;
      const next = elementAt(file, at, cluster.end);
      if (next.end <= at) return broken();
      at = next.end;
    }
    return cluster.end;
  }

  const head = elementAt(file, 0, file.length);
  let type = '';
  for (const e of inside(head, KEPT[EBML])) if (e.id === DOC_TYPE) type = wordOf(file, e);
  if (type !== 'webm') return broken();
  const segment = elementAt(file, head.end, file.length);
  // One segment, to the end of the file
  if (segment.id !== SEGMENT || segment.end !== file.length) return broken();

  for (let at = segment.data; at < segment.end;) {
    elements += 1;
    if (elements > ELEMENTS_MAX) return broken();
    const element = elementAt(file, at, segment.end);
    if (element.open && element.id === CLUSTER) element.end = endOfOpen(element);
    if (element.id === INFO) {
      infos += 1;
      // The times of every packet are read by it
      if (infos > 1 || samples > 0) return broken();
      for (const e of inside(element, KEPT[INFO])) {
        if (e.id === TIME_SCALE) scale = numberOf(file, e);
        else if (PROGRAMS.has(e.id)) file.fill(0, e.data, e.end);
      }
      if (scale < 1) return broken();
    } else if (element.id === TRACKS) {
      for (const e of inside(element, KEPT[TRACKS])) readTrack(e);
    } else if (element.id === CLUSTER) {
      readCluster(element);
    } else {
      if (element.open) return broken();
      blank(file, element.at, element.end);
    }
    at = element.end;
  }
  if (infos !== 1 || samples === 0) return broken();
  // Silence may leave holes between the packets, and a changed file may put them far apart: what the listener waits is the longer
  return Math.max(samples / 48, last);
}
