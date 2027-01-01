/** Small recordings made by hand, in the shape browsers write them: WebM with Opus and MP4 with AAC. The sound in them is not real. */
const u32 = (...n: number[]) => { const b = Buffer.alloc(4 * n.length); n.forEach((v, i) => b.writeUInt32BE(v >>> 0, i * 4)); return b; };
const u16 = (...n: number[]) => { const b = Buffer.alloc(2 * n.length); n.forEach((v, i) => b.writeUInt16BE(v, i * 2)); return b; };
const text = (s: string) => Buffer.from(s, 'latin1');
type Part = Buffer | string | number[];
const bytes = (p: Part) => (typeof p === 'string' ? text(p) : Buffer.from(p as any));

// ---- WebM
const idBytes = (id: number) => Buffer.from((id.toString(16).length % 2 ? '0' : '') + id.toString(16), 'hex');
/** An element. open: its length is left open, as a recorder does before it knows the end. */
export const el = (id: number, content: Part | Buffer[], open = false): Buffer => {
  const data = Array.isArray(content) && content.some(Buffer.isBuffer) ? Buffer.concat(content as Buffer[]) : bytes(content as Part);
  const size = Buffer.alloc(8);
  size.writeUInt32BE(open ? 0x01ffffff : 0x01000000, 0);
  size.writeUInt32BE(open ? 0xffffffff : data.length, 4);
  return Buffer.concat([idBytes(id), size, data]);
};
const opusHead = (channels = 1, family = 0) => Buffer.concat([text('OpusHead'), Buffer.from([1, channels, 0x38, 1, 0x80, 0xbb, 0, 0, 0, 0, family])]);
/** One frame of 20 ms. */
export const opus20 = (size = 60) => Buffer.concat([Buffer.of(0x78), Buffer.alloc(size - 1, 0x5a)]);

export interface WebmParts {
  seconds?: number; packet?: Buffer; packetMs?: number; docType?: string; codec?: string; type?: number; head?: Buffer; app?: string;
  inTrack?: Buffer[]; tracks?: number; before?: Buffer[]; after?: Buffer[]; inCluster?: Buffer[]; lacing?: number; blockTrack?: number;
  open?: boolean; groups?: boolean; /** Where a cluster says it starts. */ time?: (n: number) => number; scale?: number;
}
export function webm(o: WebmParts = {}): Buffer {
  const { seconds = 3, packet = opus20(), packetMs = 20, open = true } = o;
  const track = (n: number) => el(0xae, [
    el(0xd7, [n]), el(0x73c5, [1, 2, 3, 4, 5, 6, 7]), el(0x83, [o.type ?? 2]), el(0x86, o.codec ?? 'A_OPUS'), el(0x63a2, o.head ?? opusHead()),
    el(0xe1, [el(0xb5, [0x47, 0x3b, 0x80, 0]), el(0x9f, [1])]), ...(o.inTrack ?? []),
  ]);
  const clusters: Buffer[] = [];
  const total = Math.round((seconds * 1000) / packetMs);
  const each = Math.floor(1000 / packetMs);
  for (let c = 0; c * each < total; c += 1) {
    const blocks: Buffer[] = [];
    for (let i = 0; i < Math.min(each, total - c * each); i += 1) {
      const body = Buffer.concat([Buffer.of(0x80 | (o.blockTrack ?? 1)), u16(i * packetMs), Buffer.of(0x80 | (o.lacing ?? 0)), packet]);
      blocks.push(o.groups ? el(0xa0, [el(0xa1, body), el(0x9b, [packetMs])]) : el(0xa3, body));
    }
    const at = o.time ? o.time(c) : c * each * packetMs;
    clusters.push(el(0x1f43b675, [el(0xe7, u32(at)), ...blocks, ...(o.inCluster ?? [])], open));
  }
  return Buffer.concat([
    el(0x1a45dfa3, [el(0x4286, [1]), el(0x42f7, [1]), el(0x42f2, [4]), el(0x42f3, [8]), el(0x4282, o.docType ?? 'webm'), el(0x4287, [4]), el(0x4285, [2])]),
    el(0x18538067, [
      ...(o.before ?? []),
      el(0x1549a966, [el(0x2ad7b1, u32(o.scale ?? 1_000_000)), el(0x4d80, o.app ?? 'Chrome'), el(0x5741, o.app ?? 'Chrome')]),
      el(0x1654ae6b, Array.from({ length: o.tracks ?? 1 }, (_, i) => track(i + 1))),
      ...clusters, ...(o.after ?? []),
    ], open),
  ]);
}

// ---- MP4
export const box = (type: string, ...parts: Part[]): Buffer => { const data = Buffer.concat(parts.map(bytes)); return Buffer.concat([u32(8 + data.length), text(type), data]); };
export interface Mp4Parts {
  seconds?: number; rate?: number; size?: number; channels?: number; objectType?: number; sound?: string; handler?: string; tracks?: number;
  /** Parts as it was recorded (moof), or one table for all. */
  parted?: boolean; inMoov?: Buffer[]; inTrak?: Buffer[]; after?: Buffer[]; /** Bytes of mdat no table points to. */ hidden?: Buffer; dref?: Buffer; delta?: number; shift?: number; start?: number;
}
const RATES = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000];
export function mp4(o: Mp4Parts = {}): Buffer {
  const { seconds = 3, rate = 48000, size = 120, channels = 1, objectType = 2, parted = true, hidden = Buffer.alloc(0), delta = 1024, shift = 0 } = o;
  const count = Math.ceil((seconds * rate) / 1024);
  const config = u16((objectType << 11) | (RATES.indexOf(rate) << 7) | (channels << 3));
  const tag = (n: number, d: Buffer) => Buffer.concat([Buffer.from([n, 0x80, 0x80, 0x80, d.length]), d]);
  const esds = box('esds', u32(0), tag(3, Buffer.concat([u16(1), Buffer.of(0), tag(4, Buffer.concat([Buffer.from([0x40, 0x15, 0, 0, 0]), u32(48000, 48000), tag(5, config)])), tag(6, Buffer.of(2))])));
  const entry = box(o.sound ?? 'mp4a', u32(0), u16(0, 1), u32(0, 0), u16(channels, 16, 0, 0), u32(rate * 65536), esds, box('btrt', u32(1, 2, 3)));
  const pieces = Buffer.alloc(count * size, 0x5a);
  const ftyp = box('ftyp', 'iso5', u32(0), 'iso5mp41');
  const moov = (chunkAt: number) => {
    const tables = parted
      ? [box('stts', u32(0, 0)), box('stsc', u32(0, 0)), box('stsz', u32(0, 0, 0)), box('stco', u32(0, 0))]
      : [box('stts', u32(0, 1, count, delta)), box('stsc', u32(0, 1, 1, count, 1)), box('stsz', u32(0, 0, count), u32(...Array(count).fill(size))), box('stco', u32(0, 1, chunkAt))];
    const trak = () => box('trak', box('tkhd', u32(7), Buffer.alloc(80)), box('mdia',
      box('mdhd', u32(0, 0, 0, rate, 0, 0)), box('hdlr', u32(0, 0), o.handler ?? 'soun', u32(0, 0, 0), 'A program and its owner\0'),
      box('minf', box('smhd', u32(0, 0)), box('dinf', o.dref ?? box('dref', u32(0, 1), box('url ', u32(1)))), box('stbl', box('stsd', u32(0, 1), entry), ...tables))), ...(o.inTrak ?? []));
    return box('moov', box('mvhd', u32(0, 0, 0, 1000, 0), Buffer.alloc(80)), ...Array.from({ length: o.tracks ?? 1 }, trak), ...(parted ? [box('mvex', box('trex', u32(0, 1, 1, delta, 0, 0)))] : []), ...(o.inMoov ?? []));
  };
  if (!parted) {
    const at = ftyp.length + moov(0).length + 8 + hidden.length + shift;
    return Buffer.concat([ftyp, moov(at), box('mdat', hidden, pieces), ...(o.after ?? [])]);
  }
  const parts: Buffer[] = [];
  const each = 47; // about a second
  for (let done = 0, n = 1; done < count; done += each, n += 1) {
    const now = Math.min(each, count - done);
    const moof = (offset: number) => box('moof', box('mfhd', u32(0, n)), box('traf', box('tfhd', u32(0x020000, 1)), box('tfdt', u32(0, (o.start ?? 0) + done * delta)),
      box('trun', u32(0x201, now, offset), u32(...Array(now).fill(size)))));
    parts.push(moof(moof(0).length + 8 + hidden.length + shift), box('mdat', hidden, pieces.subarray(done * size, (done + now) * size)));
  }
  return Buffer.concat([ftyp, moov(0), ...parts, ...(o.after ?? [])]);
}
