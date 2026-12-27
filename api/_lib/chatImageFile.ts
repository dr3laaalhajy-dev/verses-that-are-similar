/**
 * Is this really a picture, and what else is in it? The app sends a JPEG it drew again itself, but a request can be made
 * without the app, so nothing about it is believed: not a name, not a type, only the bytes.
 *
 * The file is read piece by piece and written again with only what is needed to draw it. Everything else is left out:
 * EXIF with the place and the phone, XMP, colour profiles, comments, a picture inside the picture, and whatever comes
 * after the end. The points themselves are not decoded here: a damaged drawing is only seen by who shows it.
 */

export interface ImageLimits { maxBytes: number; maxSide: number }
export const FULL_IMAGE: ImageLimits = { maxBytes: 300 * 1024, maxSide: 1280 };
export const THUMB_IMAGE: ImageLimits = { maxBytes: 30 * 1024, maxSide: 320 };

/** type: not a JPEG. broken: it starts like one. bytes, side: too large. */
export type ImageRefusal = 'type' | 'broken' | 'bytes' | 'side';
export type CleanImage = { ok: true; bytes: Buffer; width: number; height: number } | { ok: false; reason: ImageRefusal };

const SOF0 = 0xc0; // ordinary
const SOF1 = 0xc1; // ordinary, more tables
const SOF2 = 0xc2; // progressive
const DHT = 0xc4;
const EOI = 0xd9;
const SOS = 0xda;
const DQT = 0xdb;
const DRI = 0xdd;
/** Extra data of programs (APP0 to APP15) and comments: left out. */
const isExtra = (marker: number) => (marker >= 0xe0 && marker <= 0xef) || marker === 0xfe;
const isRestart = (marker: number) => marker >= 0xd0 && marker <= 0xd7;

/** A picture has about ten pieces, and a progressive one about ten scans. Many more only keep a phone busy. */
const PIECES_MAX = 200;
const SCANS_MAX = 20;

const START = Buffer.from([0xff, 0xd8]);
/** The same plain JFIF head for every picture: it says how the colours are to be read. */
const HEAD = Buffer.from([0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]);
const END = Buffer.from([0xff, EOI]);

/** Tables that fill their piece exactly: nothing can be hidden after them. */
function quantTables(data: Buffer): boolean {
  let at = 0;
  while (at < data.length) {
    if (data[at] >> 4 > 1 || (data[at] & 15) > 3) return false;
    at += data[at] >> 4 ? 129 : 65;
  }
  return data.length > 0 && at === data.length;
}
function huffmanTables(data: Buffer): boolean {
  let at = 0;
  while (at < data.length) {
    if (at + 17 > data.length || data[at] >> 4 > 1 || (data[at] & 15) > 3) return false;
    const values = data.subarray(at + 1, at + 17).reduce((sum, n) => sum + n, 0);
    if (values > 256) return false;
    at += 17 + values;
  }
  return data.length > 0 && at === data.length;
}

/** Grey or the usual three colours, eight bits. */
function frameOf(data: Buffer): { width: number; height: number; parts: number } | null {
  const parts = data[5];
  if (data.length < 9 || data[0] !== 8 || (parts !== 1 && parts !== 3) || data.length !== 6 + 3 * parts) return null;
  for (let i = 6; i < data.length; i += 3) {
    const across = data[i + 1] >> 4;
    const down = data[i + 1] & 15;
    if (across < 1 || across > 4 || down < 1 || down > 4 || data[i + 2] > 3) return null;
  }
  const height = data.readUInt16BE(1);
  const width = data.readUInt16BE(3);
  return width && height ? { width, height, parts } : null;
}

/** Where the drawn points end: at the next marker that is not one of theirs. -1: the file ends first. */
function scanEnd(file: Buffer, from: number): number {
  for (let at = file.indexOf(0xff, from); at !== -1 && at + 1 < file.length; at = file.indexOf(0xff, at)) {
    const next = file[at + 1];
    if (next === 0 || isRestart(next)) at += 2;
    else return at;
  }
  return -1;
}

export function cleanJpeg(file: Buffer, { maxBytes, maxSide }: ImageLimits): CleanImage {
  const no = (reason: ImageRefusal): CleanImage => ({ ok: false, reason });
  if (file.length < 4 || !file.subarray(0, 2).equals(START) || file[2] !== 0xff) return no('type');
  if (file.length > maxBytes) return no('bytes');

  const kept: Buffer[] = [START, HEAD];
  let frame: ReturnType<typeof frameOf> = null;
  let scans = 0;
  let at = 2;
  for (let pieces = 0; pieces < PIECES_MAX; pieces += 1) {
    if (file[at] !== 0xff) return no('broken');
    // More than one FF before a marker is allowed
    while (file[at + 1] === 0xff) at += 1;
    const marker = file[at + 1];
    if (marker === EOI) {
      if (!frame || !scans) return no('broken');
      return { ok: true, bytes: Buffer.concat([...kept, END]), width: frame.width, height: frame.height };
    }
    if (at + 4 > file.length) return no('broken');
    const end = at + 2 + file.readUInt16BE(at + 2);
    if (end < at + 4 || end > file.length) return no('broken');
    const data = file.subarray(at + 4, end);
    let next = end;

    if (marker === SOF0 || marker === SOF1 || marker === SOF2) {
      if (frame) return no('broken');
      frame = frameOf(data);
      if (!frame) return no('broken');
      if (Math.max(frame.width, frame.height) > maxSide) return no('side');
    } else if (marker === SOS) {
      scans += 1;
      if (!frame || scans > SCANS_MAX || data[0] < 1 || data[0] > frame.parts || data.length !== 4 + 2 * data[0]) return no('broken');
      next = scanEnd(file, end);
      if (next <= end) return no('broken');
    } else if (marker === DQT ? !quantTables(data) : marker === DHT ? !huffmanTables(data) : marker === DRI ? data.length !== 2 : !isExtra(marker)) {
      return no('broken');
    }
    if (!isExtra(marker)) kept.push(Buffer.of(0xff, marker), file.subarray(at + 2, next));
    at = next;
  }
  return no('broken');
}
