/**
 * A minimal reader of MP4 files for tests: the box tree and, for each track, what its sample
 * table says (codec, size or channels, timescale, sample times, sizes and keyframes). Enough to
 * check what an encoder wrote without a decoder.
 */

export interface Mp4Box {
  type: string;
  /** Where the box starts (its size field) and ends, in the file. */
  start: number;
  end: number;
  /** Where its contents start (after the size and type, and a 64-bit size when present). */
  body: number;
}

export interface Mp4Track {
  /** `vide` or `soun`. */
  handler: string;
  /** The first sample entry's type, e.g. `avc1`, `av01`, `Opus`. */
  codec: string;
  /** The boxes inside the sample entry, e.g. `avcC`, `av1C`, `dOps`. */
  codecBoxes: string[];
  timescale: number;
  /** Video: the sample entry's size. */
  width: number | null;
  height: number | null;
  /** Audio: the sample entry's channels and rate. */
  channels: number | null;
  sampleRate: number | null;
  /** Each sample's decode time and size, in timescale units and bytes. */
  sampleTimes: number[];
  sampleSizes: number[];
  /** The duration of the last sample (timescale units). */
  lastDuration: number;
  /** 0-based indexes of the keyframes; null when every sample is one (no `stss`). */
  keyframes: number[] | null;
}

function view(bytes: Uint8Array): DataView {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

function fourCc(bytes: Uint8Array, at: number): string {
  return String.fromCharCode(...bytes.subarray(at, at + 4));
}

/** The boxes between `start` and `end` (the whole file by default). */
export function readBoxes(bytes: Uint8Array, start = 0, end = bytes.byteLength): Mp4Box[] {
  const data = view(bytes);
  const boxes: Mp4Box[] = [];
  let at = start;
  while (at + 8 <= end) {
    let size = data.getUint32(at);
    const type = fourCc(bytes, at + 4);
    let body = at + 8;
    if (size === 1) {
      size = Number(data.getBigUint64(at + 8));
      body = at + 16;
    } else if (size === 0) {
      size = end - at;
    }
    if (size < body - at || at + size > end) throw new Error(`Box ${type} at ${at} is cut off.`);
    boxes.push({ type, start: at, end: at + size, body });
    at += size;
  }
  if (at !== end) throw new Error(`${end - at} stray bytes at ${at}.`);
  return boxes;
}

/** The first box at `path` (types from the top), searching from `parent`'s contents. */
export function findBox(bytes: Uint8Array, path: readonly string[], parent?: Mp4Box): Mp4Box {
  let boxes = parent ? readBoxes(bytes, parent.body, parent.end) : readBoxes(bytes);
  let found: Mp4Box | undefined;
  for (const type of path) {
    found = boxes.find((box) => box.type === type);
    if (!found) throw new Error(`No ${type} box (looking for ${path.join('/')}).`);
    boxes = readBoxes(bytes, found.body, found.end);
  }
  if (!found) throw new Error('An empty path.');
  return found;
}

function children(bytes: Uint8Array, box: Mp4Box, type: string): Mp4Box[] {
  return readBoxes(bytes, box.body, box.end).filter((child) => child.type === type);
}

function readTrack(bytes: Uint8Array, trak: Mp4Box): Mp4Track {
  const data = view(bytes);
  const mdia = findBox(bytes, ['mdia'], trak);
  const mdhd = findBox(bytes, ['mdhd'], mdia);
  const mdhdVersion = data.getUint8(mdhd.body);
  const timescale = data.getUint32(mdhd.body + (mdhdVersion === 1 ? 20 : 12));
  const hdlr = findBox(bytes, ['hdlr'], mdia);
  const handler = fourCc(bytes, hdlr.body + 8);
  const stbl = findBox(bytes, ['minf', 'stbl'], mdia);

  const stsd = findBox(bytes, ['stsd'], stbl);
  const [entry] = readBoxes(bytes, stsd.body + 8, stsd.end);
  if (!entry) throw new Error('No sample entry.');
  const visual = handler === 'vide';
  const entryChildren = readBoxes(bytes, entry.body + (visual ? 78 : 28), entry.end);

  const stts = findBox(bytes, ['stts'], stbl);
  const sampleTimes: number[] = [];
  let time = 0;
  let lastDuration = 0;
  for (let k = 0, n = data.getUint32(stts.body + 4); k < n; k++) {
    const count = data.getUint32(stts.body + 8 + k * 8);
    const delta = data.getUint32(stts.body + 12 + k * 8);
    for (let j = 0; j < count; j++) {
      sampleTimes.push(time);
      time += delta;
      lastDuration = delta;
    }
  }

  const stsz = findBox(bytes, ['stsz'], stbl);
  const fixedSize = data.getUint32(stsz.body + 4);
  const sampleCount = data.getUint32(stsz.body + 8);
  const sampleSizes = Array.from({ length: sampleCount }, (_, k) =>
    fixedSize !== 0 ? fixedSize : data.getUint32(stsz.body + 12 + k * 4),
  );

  const [stss] = children(bytes, stbl, 'stss');
  const keyframes = stss
    ? Array.from(
        { length: data.getUint32(stss.body + 4) },
        (_, k) => data.getUint32(stss.body + 8 + k * 4) - 1,
      )
    : null;

  return {
    handler,
    codec: entry.type,
    codecBoxes: entryChildren.map((child) => child.type),
    timescale,
    width: visual ? data.getUint16(entry.body + 24) : null,
    height: visual ? data.getUint16(entry.body + 26) : null,
    channels: visual ? null : data.getUint16(entry.body + 16),
    sampleRate: visual ? null : data.getUint32(entry.body + 24) / 65536,
    sampleTimes,
    sampleSizes,
    lastDuration,
    keyframes,
  };
}

/** The tracks of an MP4 file, in the order of its `moov` box. */
export function readMp4Tracks(bytes: Uint8Array): Mp4Track[] {
  const moov = findBox(bytes, ['moov']);
  return children(bytes, moov, 'trak').map((trak) => readTrack(bytes, trak));
}
