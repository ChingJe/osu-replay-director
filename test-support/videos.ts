/**
 * Small video containers made in code for the tests (no video files of anyone else's): MP4 and
 * WebM files whose structure is right (boxes, EBML elements, sample tables, blocks) and whose
 * frames are bytes of a chosen size, so that only readers of the container take them.
 */

const ascii = (text: string): Uint8Array => Uint8Array.from(text, (c) => c.charCodeAt(0));

function concat(parts: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

function u8(...values: number[]): Uint8Array {
  return Uint8Array.from(values);
}

function u16(value: number): Uint8Array {
  return u8(value >>> 8, value & 0xff);
}

function u32(value: number): Uint8Array {
  const out = new Uint8Array(4);
  new DataView(out.buffer).setUint32(0, value >>> 0);
  return out;
}

function i32(value: number): Uint8Array {
  const out = new Uint8Array(4);
  new DataView(out.buffer).setInt32(0, value);
  return out;
}

/** An ISO BMFF box. */
export function box(type: string, ...parts: Uint8Array[]): Uint8Array {
  const body = concat(parts);
  return concat([u32(body.length + 8), ascii(type), body]);
}

/** A full box (version and flags first). */
function fullBox(type: string, version: number, ...parts: Uint8Array[]): Uint8Array {
  return box(type, u8(version, 0, 0, 0), ...parts);
}

/** The nine numbers of a movie or track matrix for `[a, b, c, d]` (16.16 fixed point, w = 1.0 as 2.30). */
function matrixBytes(matrix: readonly [number, number, number, number]): Uint8Array {
  const [a, b, c, d] = matrix;
  const fixed = (value: number) => i32(Math.round(value * 65536));
  return concat([
    fixed(a),
    fixed(b),
    u32(0),
    fixed(c),
    fixed(d),
    u32(0),
    u32(0),
    u32(0),
    u32(0x40000000),
  ]);
}

/** A full box with flags. */
function flaggedBox(
  type: string,
  version: number,
  flags: number,
  ...parts: Uint8Array[]
): Uint8Array {
  return box(type, u8(version, (flags >> 16) & 0xff, (flags >> 8) & 0xff, flags & 0xff), ...parts);
}

export interface Mp4Sample {
  size: number;
  /** Decode duration, timescale units. */
  duration: number;
  /** Presentation offset, timescale units (0 by default). */
  offset?: number;
  key: boolean;
  /** For H.264: whether a key frame is an IDR picture (true by default). */
  idr?: boolean;
}

export interface Mp4Options {
  /** The sample entry's type (`avc1`, `av01`, `vp09`, …). */
  codec?: string;
  width?: number;
  height?: number;
  timescale?: number;
  samples: readonly Mp4Sample[];
  /** A leading empty edit of this many movie ticks (timescale 1000), and the media time the track starts at. */
  edit?: { delay?: number; start?: number };
  /** Adds an `mvex` box (a fragmented file). */
  fragmented?: boolean;
  /** Puts the `moov` box after the samples (`mdat`), as encoders write by default. */
  moovLast?: boolean;
  /** Adds a sound track with a sample entry of this type. */
  audio?: string;
  /** Writes the sample sizes as a `stz2` of 16-bit fields. */
  compactSizes?: boolean;
  /** Writes one `stsc` entry per chunk, and this many bytes of `free` box before `stco`. */
  spreadTables?: number;
  /** Puts the samples in chunks of this many (1 by default). */
  perChunk?: number;
  /** The major brand of the `ftyp` box (`isom` by default). */
  brand?: string;
  /** Writes no `ftyp` box, as QuickTime files from before 2001 do. */
  noFtyp?: boolean;
  /** Boxes written before `ftyp`/`moov` (`wide`, `free`), as {type, size of body}. */
  leading?: readonly { type: string; size: number }[];
  /** Sound tracks with a sample entry described in detail (see {@link Mp4Sound}). */
  sounds?: readonly Mp4Sound[];
  /** Leaves the video track out (a sound file). */
  videoless?: boolean;
  /** The name of the video track, written to its `hdlr`. */
  videoName?: string;
  /** Replaces the video codec's settings box (a whole box, e.g. an `avcC` made by `avcRecord`). */
  record?: Uint8Array;
  /** More boxes in the video sample entry (`colr`, `fiel`, `dvcC`…). */
  entryBoxes?: readonly Uint8Array[];
  /** The depth field of the video sample entry (24 by default). */
  entryDepth?: number;
  /** The video track's matrix `[a, b, c, d]` (the identity by default), and the movie's. */
  matrix?: readonly [number, number, number, number];
  movieMatrix?: readonly [number, number, number, number];
  /** Raw bytes inside the `udta` box of the video track (none when absent). */
  videoUdta?: Uint8Array;
  /** A whole `edts` box for the video track, instead of the one `edit` makes. */
  rawEdts?: Uint8Array;
  /** Tracks of other kinds (a handler such as `tmcd` or `text`, and a sample entry type). */
  otherTracks?: readonly { handler: string; entry: string }[];
}

export interface Mp4Sound {
  /** The sample entry's type (`mp4a`, `Opus`, `sowt`…). */
  entry: string;
  channels?: number;
  sampleRate?: number;
  bits?: number;
  /** Writes an `esds` box with this object type indication and AudioSpecificConfig. */
  esds?: { objectType: number; config?: Uint8Array };
  /** The sound description version (0 by default; QuickTime has 1 and 2). */
  version?: 0 | 1 | 2;
  /** The name in the track's `hdlr`, or in `udta/name` when `udtaName`. */
  name?: string;
  udtaName?: boolean;
  /** Packets of sound the track holds (none by default): 1024 samples long, after the video's samples. */
  packets?: number;
  /** The bytes of one packet ({@link SOUND_PACKET_BYTES} by default), and what the sample table says they are. */
  packetBytes?: number;
  statedBytes?: number;
  /** How long each packet is, samples (1024 each by default). */
  durations?: readonly number[];
  /** Opus: writes a whole `dOps` with this pre-skip. */
  preSkip?: number;
  /** An edit list that starts the media at this sample. */
  edit?: { start: number };
}

/** An `edts` box of an empty edit of `delay` movie ticks, then the media from `start`. */
function editBox(edit: { delay?: number; start?: number } | undefined): Uint8Array | null {
  if (edit === undefined) return null;
  return box(
    'edts',
    fullBox(
      'elst',
      0,
      u32(edit.delay ? 2 : 1),
      ...(edit.delay ? [u32(edit.delay), i32(-1), u32(0x10000)] : []),
      u32(0),
      i32(edit.start ?? 0),
      u32(0x10000),
    ),
  );
}

/** The bytes of one packet of a sound track made by {@link makeMp4} that says no other. */
const SOUND_PACKET_BYTES = 16;

/** The bytes of all the packets of `sound`. */
function soundLength(sound: Mp4Sound): number {
  return (sound.packets ?? 0) * (sound.packetBytes ?? SOUND_PACKET_BYTES);
}

/** The codec configuration box of a sample entry type. */
function codecBox(codec: string): Uint8Array {
  switch (codec) {
    case 'avc1':
    case 'avc3':
      // Version 1, High profile (100), constraints 0, level 3.1, then no parameter sets.
      return box('avcC', u8(1, 100, 0, 31, 0xff, 0xe0, 0));
    case 'av01':
      // Marker and version, profile 0 level 8, main tier 8-bit.
      return box('av1C', u8(0x81, 8, 0x0c, 0));
    case 'vp09':
      return fullBox('vpcC', 1, u8(0, 31, 0x80, 0x01, 0, 0, 0, 0));
    default:
      return new Uint8Array(0);
  }
}

function visualEntry(
  codec: string,
  width: number,
  height: number,
  extra: {
    record?: Uint8Array | undefined;
    boxes?: readonly Uint8Array[] | undefined;
    depth?: number | undefined;
  } = {},
): Uint8Array {
  return box(
    codec,
    new Uint8Array(6),
    u16(1),
    new Uint8Array(16),
    u16(width),
    u16(height),
    u32(0x00480000),
    u32(0x00480000),
    u32(0),
    u16(1),
    new Uint8Array(32),
    u16(extra.depth ?? 24),
    u16(0xffff),
    extra.record ?? codecBox(codec),
    ...(extra.boxes ?? []),
  );
}

/** What a track box says besides its samples. */
interface TrackExtras {
  id: number;
  matrix?: readonly [number, number, number, number] | undefined;
  /** The name in `hdlr` (a C string), or in `udta/name` when `udtaName`. */
  name?: string | undefined;
  udtaName?: boolean | undefined;
  /** Raw contents of a `udta` box. */
  udtaRaw?: Uint8Array | undefined;
}

function track(
  handler: string,
  timescale: number,
  entry: Uint8Array,
  tables: Uint8Array[],
  edts: Uint8Array | null,
  extras: TrackExtras,
): Uint8Array {
  const tkhd = fullBox(
    'tkhd',
    0,
    u32(0),
    u32(0),
    u32(extras.id),
    new Uint8Array(24),
    matrixBytes(extras.matrix ?? [1, 0, 0, 1]),
    new Uint8Array(8),
  );
  const mdhd = fullBox('mdhd', 0, u32(0), u32(0), u32(timescale), u32(0), u32(0));
  const label =
    extras.name === undefined || extras.udtaName ? [u8(0)] : [ascii(extras.name), u8(0)];
  const hdlr = fullBox('hdlr', 0, u32(0), ascii(handler), new Uint8Array(12), ...label);
  const stsd = fullBox('stsd', 0, u32(1), entry);
  const stbl = box('stbl', stsd, ...tables);
  const mdia = box('mdia', mdhd, hdlr, box('minf', stbl));
  const udta =
    extras.name !== undefined && extras.udtaName
      ? [box('udta', box('name', ascii(extras.name)))]
      : [];
  const raw = extras.udtaRaw === undefined ? [] : [box('udta', extras.udtaRaw)];
  return box('trak', tkhd, ...(edts === null ? [] : [edts]), mdia, ...udta, ...raw);
}

/** An `AudioSpecificConfig` of AAC (`objectType` 2 is LC, 5 is HE-AAC with the SBR output rate). */
export function aacConfig(objectType: number, sampleRate: number, channels: number): Uint8Array {
  const rates = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000];
  const index = rates.indexOf(sampleRate);
  if (objectType !== 5) {
    const bits = (objectType << 11) | (index << 7) | (channels << 3);
    return u8(bits >> 8, bits & 0xff);
  }
  // HE-AAC: the core rate (half), the channels, the output rate, then the core object type.
  const core = rates.indexOf(sampleRate / 2);
  const bits = ((5 << 17) | (core << 13) | (channels << 9) | (index << 5) | 2) << 2;
  return u8((bits >> 16) & 0xff, (bits >> 8) & 0xff, bits & 0xff);
}

/** The sound sample entry of `sound`. */
function soundEntry(sound: Mp4Sound): Uint8Array {
  const version = sound.version ?? 0;
  const rate = sound.sampleRate ?? 48000;
  const channels = sound.channels ?? 2;
  const common = [new Uint8Array(6), u16(1), u16(version), u16(0), u32(0)];
  let fields: Uint8Array[];
  if (version === 2) {
    const float = new Uint8Array(8);
    new DataView(float.buffer).setFloat64(0, rate);
    fields = [
      u16(3),
      u16(16),
      u16(0xfffe),
      u16(0),
      u32(65536),
      u32(72),
      float,
      u32(channels),
      u32(0x7f000000),
      u32(sound.bits ?? 16),
      new Uint8Array(12),
    ];
  } else {
    fields = [
      u16(channels),
      u16(sound.bits ?? 16),
      u16(0),
      u16(0),
      u32(rate < 65536 ? rate * 65536 : 0),
      ...(version === 1 ? [new Uint8Array(16)] : []),
    ];
  }
  const children: Uint8Array[] = [];
  if (sound.esds !== undefined) {
    const config = sound.esds.config;
    const specific = config === undefined ? [] : [u8(0x05, config.length), config];
    const decoder = concat([
      u8(sound.esds.objectType, 0x15, 0, 0, 0),
      new Uint8Array(8),
      ...specific,
    ]);
    const es = concat([u16(0), u8(0), u8(0x04, decoder.length), decoder]);
    children.push(fullBox('esds', 0, u8(0x03, es.length), es));
  }
  if (sound.entry === 'Opus' && sound.preSkip !== undefined) {
    children.push(box('dOps', u8(0, channels), u16(sound.preSkip), u32(48000), u16(0), u8(0)));
  } else if (sound.entry === 'Opus') {
    children.push(box('dOps', u8(0, channels), new Uint8Array(8)));
  }
  return box(sound.entry, ...common, ...fields, ...children);
}

/**
 * The bytes of sample `index` of an MP4 file: its index, repeated; for H.264, one NAL unit of
 * that length, of an IDR slice for a key frame and another slice otherwise (`idr: false` makes
 * key frames non-IDR I-frames, as in an open group of pictures).
 */
export function mp4Sample(codec: string, sample: Mp4Sample, index: number): Uint8Array {
  const bytes = new Uint8Array(sample.size).fill(index & 0xff);
  if ((codec === 'avc1' || codec === 'avc3') && sample.size >= 5) {
    new DataView(bytes.buffer).setUint32(0, sample.size - 4);
    bytes[4] = sample.key && sample.idr !== false ? 0x65 : 0x41;
  }
  return bytes;
}

/** An MP4 file (see {@link Mp4Options}); the samples' bytes are {@link mp4Sample}'s. */
export function makeMp4(options: Mp4Options): Uint8Array {
  const codec = options.codec ?? 'avc1';
  const payload = concat([
    ...options.samples.map((sample, index) => mp4Sample(codec, sample, index)),
    ...(options.sounds ?? []).map((sound) => new Uint8Array(soundLength(sound)).fill(0x55)),
  ]);
  if (!options.moovLast) return concat([mp4Head(options), payload]);
  const { ftyp, build } = mp4Parts(options);
  return concat([ftyp, box('mdat', payload), build(ftyp.length)]);
}

/**
 * The start of an MP4 file (see {@link Mp4Options}) up to the samples' bytes, which follow it in
 * order: for files too large to make in memory.
 */
export function mp4Head(options: Mp4Options): Uint8Array {
  const { ftyp, build, payloadLength } = mp4Parts(options);
  // The moov box goes first; its size does not depend on where mdat is.
  const moovLength = build(0).length;
  const moov = build(ftyp.length + moovLength);
  return concat([ftyp, moov, u32(payloadLength + 8), ascii('mdat')]);
}

/** The `ftyp` box of an MP4 file, and its `moov` box for an `mdat` box starting at `mdatAt`. */
function mp4Parts(options: Mp4Options): {
  ftyp: Uint8Array;
  build: (mdatAt: number) => Uint8Array;
  payloadLength: number;
} {
  const { samples } = options;
  const codec = options.codec ?? 'avc1';
  const timescale = options.timescale ?? 1000;
  const perChunk = options.perChunk ?? 1;
  const leading = (options.leading ?? []).map((item) => box(item.type, new Uint8Array(item.size)));
  const ftyp = concat([
    ...(options.noFtyp
      ? []
      : [box('ftyp', ascii(options.brand ?? 'isom'), u32(512), ascii('isomiso2avc1mp41'))]),
    ...leading,
  ]);
  const videoBytes = samples.reduce((sum, sample) => sum + sample.size, 0);
  const soundBytes = (options.sounds ?? []).reduce((sum, sound) => sum + soundLength(sound), 0);
  const payloadLength = videoBytes + soundBytes;
  const build = (mdatAt: number): Uint8Array => {
    const chunks: number[] = [];
    let at = mdatAt + 8;
    for (let i = 0; i < samples.length; i++) {
      if (i % perChunk === 0) chunks.push(at);
      at += samples[i]!.size;
    }
    const stts = fullBox(
      'stts',
      0,
      u32(samples.length),
      concat(samples.flatMap((sample) => [u32(1), u32(sample.duration)])),
    );
    const ctts = fullBox(
      'ctts',
      1,
      u32(samples.length),
      concat(samples.flatMap((sample) => [u32(1), i32(sample.offset ?? 0)])),
    );
    const keys = samples.flatMap((sample, index) => (sample.key ? [index + 1] : []));
    const stss = fullBox('stss', 0, u32(keys.length), concat(keys.map(u32)));
    const sizes = options.compactSizes
      ? fullBox(
          'stz2',
          0,
          u8(0, 0, 0, 16),
          u32(samples.length),
          concat(samples.map((sample) => u16(sample.size))),
        )
      : fullBox('stsz', 0, u32(0), u32(samples.length), concat(samples.map((s) => u32(s.size))));
    const stsc =
      options.spreadTables === undefined
        ? fullBox('stsc', 0, u32(1), u32(1), u32(perChunk), u32(1))
        : fullBox(
            'stsc',
            0,
            u32(chunks.length),
            concat(chunks.map((_, index) => concat([u32(index + 1), u32(perChunk), u32(1)]))),
          );
    const spacer =
      options.spreadTables === undefined ? [] : [box('free', new Uint8Array(options.spreadTables))];
    const stco = fullBox('stco', 0, u32(chunks.length), concat(chunks.map(u32)));
    const elst = editBox(options.edit);
    const video = options.videoless
      ? []
      : [
          track(
            'vide',
            timescale,
            visualEntry(codec, options.width ?? 64, options.height ?? 48, {
              record: options.record,
              boxes: options.entryBoxes,
              depth: options.entryDepth,
            }),
            [stts, ctts, stss, sizes, stsc, ...spacer, stco],
            options.rawEdts ?? elst,
            { id: 1, name: options.videoName, matrix: options.matrix, udtaRaw: options.videoUdta },
          ),
        ];
    const plain =
      options.audio === undefined
        ? []
        : [track('soun', 48000, box(options.audio, new Uint8Array(28)), [], null, { id: 2 })];
    let soundAt = mdatAt + 8 + videoBytes;
    const detailed = (options.sounds ?? []).map((sound, index) => {
      const packets = sound.packets ?? 0;
      const at = soundAt;
      soundAt += soundLength(sound);
      const stated = sound.statedBytes ?? sound.packetBytes ?? SOUND_PACKET_BYTES;
      const table =
        packets === 0
          ? []
          : [
              sound.durations === undefined
                ? fullBox('stts', 0, u32(1), u32(packets), u32(1024))
                : fullBox(
                    'stts',
                    0,
                    u32(packets),
                    concat(sound.durations.map((duration) => concat([u32(1), u32(duration)]))),
                  ),
              fullBox('stsz', 0, u32(stated), u32(packets)),
              fullBox('stsc', 0, u32(1), u32(1), u32(packets), u32(1)),
              fullBox('stco', 0, u32(1), u32(at)),
            ];
      return track('soun', 48000, soundEntry(sound), table, editBox(sound.edit), {
        id: index + 3,
        name: sound.name,
        udtaName: sound.udtaName,
      });
    });
    const other = (options.otherTracks ?? []).map((item, index) =>
      track(item.handler, 600, box(item.entry, new Uint8Array(8)), [], null, { id: index + 20 }),
    );
    const audio = [...plain, ...detailed, ...other];
    const mvhd = fullBox(
      'mvhd',
      0,
      u32(0),
      u32(0),
      u32(1000),
      u32(0),
      new Uint8Array(16),
      matrixBytes(options.movieMatrix ?? [1, 0, 0, 1]),
      new Uint8Array(28),
    );
    const mvex = options.fragmented ? [box('mvex', fullBox('trex', 0, new Uint8Array(20)))] : [];
    return box('moov', mvhd, ...video, ...audio, ...mvex);
  };
  return { ftyp, build, payloadLength };
}

/** An EBML id as its bytes (the id's own length marker included). */
function ebmlId(id: number): Uint8Array {
  const bytes: number[] = [];
  for (let value = id; value > 0; value = Math.floor(value / 256)) bytes.unshift(value & 0xff);
  return Uint8Array.from(bytes);
}

/** An EBML size of 8 bytes (or the unknown size). */
function ebmlSize(size: number | null): Uint8Array {
  const out = new Uint8Array(8);
  if (size === null) return out.fill(0xff, 1).fill(0x01, 0, 1);
  let value = size;
  for (let i = 7; i >= 1; i--) {
    out[i] = value & 0xff;
    value = Math.floor(value / 256);
  }
  out[0] = 0x01;
  return out;
}

/** An EBML element; `size: null` writes the unknown size. */
export function ebml(
  id: number,
  parts: readonly Uint8Array[],
  size: number | null | 'known' = 'known',
): Uint8Array {
  const body = concat(parts);
  return concat([ebmlId(id), ebmlSize(size === 'known' ? body.length : size), body]);
}

function ebmlUint(id: number, value: number): Uint8Array {
  const bytes: number[] = [];
  let left = value;
  do {
    bytes.unshift(left & 0xff);
    left = Math.floor(left / 256);
  } while (left > 0);
  return ebml(id, [Uint8Array.from(bytes)]);
}

function ebmlFloat(id: number, value: number): Uint8Array {
  const out = new Uint8Array(8);
  new DataView(out.buffer).setFloat64(0, value);
  return ebml(id, [out]);
}

export interface WebmFrame {
  /** ms (the timestamp scale is 1 ms). */
  time: number;
  key: boolean;
  size: number;
}

export interface WebmOptions {
  codecId?: string;
  codecPrivate?: Uint8Array;
  width?: number;
  height?: number;
  frames: readonly WebmFrame[];
  /** The duration Info declares, ms. */
  duration?: number;
  /** Writes the segment and the clusters with the unknown size. */
  unknownSizes?: boolean;
  /** Writes frames as `BlockGroup`s (non-key ones with a `ReferenceBlock`). */
  blockGroups?: boolean;
  /** Sets the lacing bits of the blocks. */
  laced?: boolean;
  /** Adds `ContentEncodings` to the video track. */
  encoded?: boolean;
  /** Adds a sound track with this codec id (its blocks are left out). */
  audio?: string;
  /** Sound tracks with their names, formats and blocks (see {@link WebmSound}). */
  sounds?: readonly WebmSound[];
  /** Cuts this many bytes off the end of the file, as an interrupted recording is. */
  cut?: number;
  /** The header's DocType. */
  docType?: string;
  /** Frames per cluster (all in one by default). */
  perCluster?: number;
  /** The first frame's bytes (e.g. a VP9 key frame header); the rest are filled. */
  firstFrame?: Uint8Array;
  /** The video track's `Colour` element (H.273 numbers; range 1 limited, 2 full). */
  colour?: {
    matrix?: number;
    transfer?: number;
    primaries?: number;
    range?: number;
    bits?: number;
    horz?: number;
    vert?: number;
  };
  /** `FlagInterlaced`: 1 interlaced, 2 progressive. */
  interlaced?: number;
  /** The projection's roll, degrees. */
  roll?: number;
  /** Sets `AlphaMode`. */
  alpha?: boolean;
  /** Maps Dolby Vision's `dvcC` to the video track. */
  dolby?: boolean;
  /** Raw elements inside the video track's `Video` element, and inside the track entry. */
  videoRaw?: readonly Uint8Array[];
  trackRaw?: readonly Uint8Array[];
  /** Leaves the video track and its blocks out (a sound file); `frames` then only place the clusters. */
  videoless?: boolean;
  /** Writes a `SeekHead` that points to `Cues` after the clusters, and the `Cues` (one cue per cluster). */
  cues?: boolean;
}

/** The `Colour` element of the video track. */
function colourElement(colour: NonNullable<WebmOptions['colour']>): Uint8Array {
  const fields: [number, number | undefined][] = [
    [0x55b1, colour.matrix],
    [0x55b2, colour.bits],
    [0x55b3, colour.horz],
    [0x55b4, colour.vert],
    [0x55b9, colour.range],
    [0x55ba, colour.transfer],
    [0x55bb, colour.primaries],
  ];
  return ebml(
    0x55b0,
    fields.flatMap(([id, value]) => (value === undefined ? [] : [ebmlUint(id, value)])),
  );
}

export interface WebmSound {
  codecId: string;
  codecPrivate?: Uint8Array;
  channels?: number;
  sampleRate?: number;
  bitDepth?: number;
  name?: string;
  language?: string;
  /** Raw elements inside the sound track's `Audio` element, instead of its numbers. */
  audioRaw?: readonly Uint8Array[];
  /** Encrypts the track's frames (`ContentEncodings`). */
  encrypted?: boolean;
  /** ns between two frames of a laced block. */
  defaultDuration?: number;
  /** ns the track takes off the time of each of its blocks (`CodecDelay`). */
  codecDelay?: number;
  /** Blocks: when (ms), and the sizes of the frames in it (several when laced). */
  blocks?: readonly {
    time: number;
    sizes: readonly number[];
    lacing?: 'xiph' | 'ebml' | 'fixed';
    /** The byte every frame of the block is made of (0x55 by default); the first is what a codec reads. */
    fill?: number;
  }[];
}

/** The lace header of a block of frames of `sizes`, and its lacing bits. */
function lace(
  mode: 'xiph' | 'ebml' | 'fixed',
  sizes: readonly number[],
): { head: Uint8Array; bits: number } {
  const count = u8(sizes.length - 1);
  if (mode === 'fixed') return { head: count, bits: 0x04 };
  if (mode === 'xiph') {
    const parts = sizes.slice(0, -1).map((size) => {
      const bytes = new Array<number>(Math.floor(size / 255)).fill(255);
      return u8(...bytes, size % 255);
    });
    return { head: concat([count, ...parts]), bits: 0x02 };
  }
  // EBML: the first size, then differences, as variable-length numbers of the length they need.
  const vint = (value: number, length: number): Uint8Array => {
    const out = new Uint8Array(length);
    let left = value;
    for (let i = length - 1; i >= 0; i--) {
      out[i] = left % 256;
      left = Math.floor(left / 256);
    }
    out[0]! |= 0x80 >> (length - 1);
    return out;
  };
  const parts = [vint(sizes[0]!, 2)];
  for (let i = 1; i < sizes.length - 1; i++) {
    parts.push(vint(sizes[i]! - sizes[i - 1]! + (2 ** 13 - 1), 2));
  }
  return { head: concat([count, ...parts]), bits: 0x06 };
}

/** A WebM file (see {@link WebmOptions}); the timestamp scale is 1 ms. */
export function makeWebm(options: WebmOptions): Uint8Array {
  const header = ebml(0x1a45dfa3, [
    ebmlUint(0x4286, 1),
    ebml(0x4282, [ascii(options.docType ?? 'webm')]),
  ]);
  const info = ebml(0x1549a966, [
    ebmlUint(0x2ad7b1, 1_000_000),
    ...(options.duration === undefined ? [] : [ebmlFloat(0x4489, options.duration)]),
  ]);
  const videoTrack = ebml(0xae, [
    ebmlUint(0xd7, 1),
    ebmlUint(0x83, 1),
    ebml(0x86, [ascii(options.codecId ?? 'V_VP9')]),
    ...(options.codecPrivate === undefined ? [] : [ebml(0x63a2, [options.codecPrivate])]),
    ebml(0xe0, [
      ebmlUint(0xb0, options.width ?? 64),
      ebmlUint(0xba, options.height ?? 48),
      ...(options.interlaced === undefined ? [] : [ebmlUint(0x9a, options.interlaced)]),
      ...(options.alpha ? [ebmlUint(0x53c0, 1)] : []),
      ...(options.colour === undefined ? [] : [colourElement(options.colour)]),
      ...(options.roll === undefined
        ? []
        : [ebml(0x7670, [ebmlUint(0x7671, 0), ebmlFloat(0x7675, options.roll)])]),
      ...(options.videoRaw ?? []),
    ]),
    ...(options.trackRaw ?? []),
    ...(options.dolby ? [ebml(0x41e4, [ebmlUint(0x41e7, 0x64766343)])] : []),
    ...(options.encoded ? [ebml(0x6d80, [ebml(0x6240, [])])] : []),
  ]);
  const audioTrack =
    options.audio === undefined
      ? []
      : [ebml(0xae, [ebmlUint(0xd7, 2), ebmlUint(0x83, 2), ebml(0x86, [ascii(options.audio)])])];
  const firstSound = options.audio === undefined ? 2 : 3;
  const soundTracks = (options.sounds ?? []).map((sound, index) =>
    ebml(0xae, [
      ebmlUint(0xd7, firstSound + index),
      ebmlUint(0x83, 2),
      ebml(0x86, [ascii(sound.codecId)]),
      ...(sound.codecPrivate === undefined ? [] : [ebml(0x63a2, [sound.codecPrivate])]),
      ...(sound.defaultDuration === undefined ? [] : [ebmlUint(0x23e383, sound.defaultDuration)]),
      ...(sound.codecDelay === undefined ? [] : [ebmlUint(0x56aa, sound.codecDelay)]),
      ...(sound.encrypted
        ? [ebml(0x6d80, [ebml(0x6240, [ebmlUint(0x5033, 1), ebml(0x5035, [])])])]
        : []),
      ...(sound.name === undefined ? [] : [ebml(0x536e, [new TextEncoder().encode(sound.name)])]),
      ...(sound.language === undefined ? [] : [ebml(0x22b59c, [ascii(sound.language)])]),
      ebml(
        0xe1,
        sound.audioRaw ?? [
          ebmlFloat(0xb5, sound.sampleRate ?? 48000),
          ebmlUint(0x9f, sound.channels ?? 2),
          ...(sound.bitDepth === undefined ? [] : [ebmlUint(0x6264, sound.bitDepth)]),
        ],
      ),
    ]),
  );
  const tracks = ebml(0x1654ae6b, [
    ...(options.videoless ? [] : [videoTrack]),
    ...audioTrack,
    ...soundTracks,
  ]);
  const perCluster = options.perCluster ?? Math.max(1, options.frames.length);
  const clusters: Uint8Array[] = [];
  const size = options.unknownSizes ? null : 'known';
  for (let first = 0; first < options.frames.length; first += perCluster) {
    const group = options.frames.slice(first, first + perCluster);
    const base = group[0]!.time;
    const blocks = (options.videoless ? [] : group).map((frame, index) => {
      const data =
        first + index === 0 && options.firstFrame !== undefined
          ? options.firstFrame
          : new Uint8Array(frame.size).fill((first + index) & 0xff);
      const flags = (options.blockGroups ? 0 : frame.key ? 0x80 : 0) | (options.laced ? 0x02 : 0);
      const head = concat([u8(0x81), u16((frame.time - base) & 0xffff), u8(flags)]);
      if (!options.blockGroups) return ebml(0xa3, [head, data]);
      return ebml(0xa0, [ebml(0xa1, [head, data]), ...(frame.key ? [] : [ebml(0xfb, [u8(0xff)])])]);
    });
    const timed = blocks.map((block, index) => ({ time: group[index]!.time, block }));
    // The sound blocks that start within this cluster, before the next one's first frame.
    const until =
      first + perCluster < options.frames.length
        ? options.frames[first + perCluster]!.time
        : Infinity;
    (options.sounds ?? []).forEach((sound, soundIndex) => {
      for (const block of sound.blocks ?? []) {
        if (!(block.time >= (first === 0 ? -Infinity : base) && block.time < until)) continue;
        const laced = block.lacing === undefined ? null : lace(block.lacing, block.sizes);
        const data = concat(
          block.sizes.map((size) => new Uint8Array(size).fill(block.fill ?? 0x55)),
        );
        const head = concat([
          u8(0x80 | (firstSound + soundIndex)),
          u16((block.time - base) & 0xffff),
          u8(laced?.bits ?? 0),
          ...(laced === null ? [] : [laced.head]),
        ]);
        timed.push({ time: block.time, block: ebml(0xa3, [head, data]) });
      }
    });
    timed.sort((a, b) => a.time - b.time);
    clusters.push(
      ebml(0x1f43b675, [ebmlUint(0xe7, base), ...timed.map((item) => item.block)], size),
    );
  }
  let head: Uint8Array[] = [info, tracks];
  let tail: Uint8Array[] = [];
  if (options.cues) {
    // Eight-byte numbers, so that the length of the SeekHead does not depend on the positions.
    const fixed = (id: number, value: number) => {
      const bytes = new Uint8Array(8);
      new DataView(bytes.buffer).setBigUint64(0, BigInt(value));
      return ebml(id, [bytes]);
    };
    const seekHead = (cuesAt: number) =>
      ebml(0x114d9b74, [
        ebml(0x4dbb, [ebml(0x53ab, [u8(0x1c, 0x53, 0xbb, 0x6b)]), fixed(0x53ac, cuesAt)]),
      ]);
    const before = seekHead(0).length + info.length + tracks.length;
    let at = before;
    const points = clusters.map((cluster, index) => {
      const point = ebml(0xbb, [
        ebmlUint(0xb3, options.frames[index * perCluster]!.time),
        ebml(0xb7, [ebmlUint(0xf7, 1), fixed(0xf1, at)]),
      ]);
      at += cluster.length;
      return point;
    });
    head = [seekHead(at), info, tracks];
    tail = [ebml(0x1c53bb6b, points)];
  }
  const segment = ebml(0x18538067, [...head, ...clusters, ...tail], size);
  const file = concat([header, segment]);
  return options.cut === undefined ? file : file.subarray(0, file.length - options.cut);
}

export interface FragmentedMp4Options {
  samples: readonly Mp4Sample[];
  /** Samples per movie fragment (4 by default). */
  perFragment?: number;
  timescale?: number;
  width?: number;
  height?: number;
  /** The major brand (`isom` by default). */
  brand?: string;
  /** Leaves the durations and sizes out of the `trun` boxes: `tfhd` and `trex` give them. */
  defaults?: boolean;
  /** Writes the offsets from the start of the `moof` (`default-base-is-moof`), true by default. */
  baseIsMoof?: boolean;
  /** Writes `tfdt` boxes (true by default). */
  decodeTimes?: boolean;
  /** Adds a sound track whose samples (7 bytes, 1024 ticks at 48 kHz) follow the video's in each fragment. */
  sound?: boolean;
  /** Cuts this many bytes off the end of the file, as an interrupted recording is. */
  cut?: number;
  /** Writes each sample's flags in the `trun` (a non-key sample is not a sync sample). */
  sampleFlags?: boolean;
  /** Puts a sync flag in `first_sample_flags` and a non-sync flag in the default flags. */
  firstSampleFlags?: boolean;
}

/** A fragmented MP4 file: an empty `moov` with `mvex`, then `moof`/`mdat` pairs. */
export function makeFragmentedMp4(options: FragmentedMp4Options): Uint8Array {
  const { samples } = options;
  const codec = 'avc1';
  const timescale = options.timescale ?? 1000;
  const perFragment = options.perFragment ?? 4;
  const empty = [
    fullBox('stts', 0, u32(0)),
    fullBox('stsz', 0, u32(0), u32(0)),
    fullBox('stsc', 0, u32(0)),
    fullBox('stco', 0, u32(0)),
  ];
  const trex = (id: number) =>
    fullBox(
      'trex',
      0,
      u32(id),
      u32(1),
      u32(0),
      u32(0),
      u32(options.firstSampleFlags ? 0x10000 : 0),
    );
  const moov = box(
    'moov',
    fullBox('mvhd', 0, u32(0), u32(0), u32(1000), u32(0), new Uint8Array(80)),
    track(
      'vide',
      timescale,
      visualEntry(codec, options.width ?? 64, options.height ?? 48),
      empty,
      null,
      {
        id: 1,
      },
    ),
    ...(options.sound
      ? [track('soun', 48000, soundEntry({ entry: 'mp4a' }), empty, null, { id: 2 })]
      : []),
    box('mvex', trex(1), ...(options.sound ? [trex(2)] : [])),
  );
  const parts: Uint8Array[] = [
    box('ftyp', ascii(options.brand ?? 'isom'), u32(512), ascii('isomiso2avc1mp41')),
    moov,
  ];
  let decode = 0;
  let soundDecode = 0;
  const baseIsMoof = options.baseIsMoof ?? true;
  for (let first = 0, number = 1; first < samples.length; first += perFragment, number++) {
    const group = samples.slice(first, first + perFragment);
    const payloads = group.map((sample, index) => mp4Sample(codec, sample, first + index));
    const soundPayloads = options.sound ? group.map(() => new Uint8Array(7).fill(0xaa)) : [];
    const fragment = (moofLength: number): Uint8Array => {
      const videoData = moofLength + 8;
      const full = !options.defaults;
      const trunFlags =
        0x001 |
        (full ? 0x100 | 0x200 | 0x800 : 0) |
        (options.sampleFlags ? 0x400 : 0) |
        (options.firstSampleFlags ? 0x004 : 0);
      const videoTrun = flaggedBox(
        'trun',
        1,
        trunFlags,
        u32(group.length),
        i32(videoData),
        ...(options.firstSampleFlags ? [u32(0)] : []),
        ...(full
          ? group.flatMap((sample) => [
              u32(sample.duration),
              u32(sample.size),
              ...(options.sampleFlags ? [u32(sample.key ? 0 : 0x10000)] : []),
              i32(sample.offset ?? 0),
            ])
          : []),
      );
      const first0 = group[0]!;
      const tfhdFlags = (baseIsMoof ? 0x20000 : 0) | (options.defaults ? 0x08 | 0x10 : 0);
      const tfhd = (id: number, duration: number, size: number) =>
        flaggedBox(
          'tfhd',
          0,
          tfhdFlags,
          u32(id),
          ...(options.defaults ? [u32(duration), u32(size)] : []),
        );
      const tfdt = (time: number) =>
        options.decodeTimes === false ? [] : [fullBox('tfdt', 0, u32(time))];
      const videoTraf = box(
        'traf',
        tfhd(1, first0.duration, first0.size),
        ...tfdt(decode),
        videoTrun,
      );
      const soundTrun = flaggedBox(
        'trun',
        0,
        0x301,
        u32(group.length),
        i32(baseIsMoof ? videoData + payloads.reduce((sum, p) => sum + p.length, 0) : 0),
        ...group.flatMap(() => [u32(1024), u32(7)]),
      );
      const soundTraf = options.sound
        ? [box('traf', tfhd(2, 1024, 7), ...tfdt(soundDecode), soundTrun)]
        : [];
      return box('moof', fullBox('mfhd', 0, u32(number)), videoTraf, ...soundTraf);
    };
    const moof = fragment(fragment(0).length);
    parts.push(moof, box('mdat', ...payloads, ...soundPayloads));
    decode += group.reduce((sum, sample) => sum + sample.duration, 0);
    soundDecode += group.length * 1024;
  }
  const file = concat(parts);
  return options.cut === undefined ? file : file.subarray(0, file.length - options.cut);
}
