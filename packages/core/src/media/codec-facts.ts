/**
 * What the configuration record of a video codec says: the profile and level, the bit depth, the
 * chroma format, and the colour when the record has it. The records are the ones MP4 files and
 * Matroska keep in the codec's settings: `avcC` (ISO/IEC 14496-15), `hvcC` (ISO/IEC 14496-15),
 * `vpcC` (the VP codec ISO media file format binding) and `av1C` (the AV1 codec ISO media file
 * format binding).
 */

import { spsOfAvcC } from './h264-sps.ts';
import { colourOfHvcC } from './hevc-sps.ts';
import type { ColourFacts, VideoFacts } from './facts.ts';

/** The fields of {@link VideoFacts} a codec record gives. */
export type CodecDetails = Pick<
  VideoFacts,
  'profile' | 'profileName' | 'level' | 'bitDepth' | 'chroma' | 'progressive' | 'colour'
>;

const NONE: CodecDetails = {
  profile: null,
  profileName: null,
  level: null,
  bitDepth: null,
  chroma: null,
  progressive: null,
  colour: null,
};

type Chroma = NonNullable<VideoFacts['chroma']>;

/** The chroma format of an H.264 or HEVC `chroma_format_idc`. */
function chromaOfIdc(idc: number): Chroma | null {
  return (['4:0:0', '4:2:0', '4:2:2', '4:4:4'] as const)[idc] ?? null;
}

const AVC_PROFILES: Readonly<Record<number, string>> = {
  44: 'CAVLC 4:4:4',
  66: 'Baseline',
  77: 'Main',
  83: 'Scalable Baseline',
  86: 'Scalable High',
  88: 'Extended',
  100: 'High',
  110: 'High 10',
  118: 'Multiview High',
  122: 'High 4:2:2',
  128: 'Stereo High',
  244: 'High 4:4:4 Predictive',
};

/** The details of an `avcC` record (its first sequence parameter set is read). */
export function avcDetails(record: Uint8Array): CodecDetails {
  if (record.length < 4) return NONE;
  const sps = spsOfAvcC(record);
  const profile = record[1]!;
  const level = record[3]!;
  // Level 11 with constraint flag 3 is level 1b.
  const levelName =
    level === 9 || (level === 11 && (record[2]! & 0x10) !== 0) ? '1b' : (level / 10).toFixed(1);
  return {
    profile,
    profileName: AVC_PROFILES[profile] ?? `Profile ${profile}`,
    level: levelName,
    bitDepth: sps?.bitDepth ?? null,
    chroma: sps === null ? null : chromaOfIdc(sps.chromaFormat),
    progressive: sps?.progressive ?? null,
    colour: sps?.colour ?? null,
  };
}

const HEVC_PROFILES: Readonly<Record<number, string>> = {
  1: 'Main',
  2: 'Main 10',
  3: 'Main Still Picture',
  4: 'Format Range Extensions',
  5: 'High Throughput',
  9: 'Screen Content',
};

/** The details of an `hvcC` record. */
export function hevcDetails(record: Uint8Array): CodecDetails {
  if (record.length < 19) return NONE;
  const profile = record[1]! & 0x1f;
  return {
    profile,
    profileName: HEVC_PROFILES[profile] ?? `Profile ${profile}`,
    level: (record[12]! / 30).toFixed(1),
    bitDepth: (record[17]! & 7) + 8,
    chroma: chromaOfIdc(record[16]! & 3),
    progressive: null,
    colour: colourOfHvcC(record),
  };
}

/** The chroma formats of a VP9 `chromaSubsampling`. */
const VP9_CHROMA: readonly Chroma[] = ['4:2:0', '4:2:0', '4:2:2', '4:4:4'];

/** The details of the fields of a VP9 configuration: from `vpcC` or Matroska's codec private. */
export function vp9Details(fields: {
  profile: number;
  level: number;
  bitDepth: number;
  chroma: number | null;
  colour: ColourFacts | null;
}): CodecDetails {
  return {
    profile: fields.profile,
    profileName: `Profile ${fields.profile}`,
    level: (fields.level / 10).toFixed(1),
    bitDepth: fields.bitDepth,
    // Profiles 0 and 2 are 4:2:0.
    chroma:
      fields.chroma !== null
        ? (VP9_CHROMA[fields.chroma] ?? null)
        : fields.profile % 2 === 0
          ? '4:2:0'
          : null,
    progressive: null,
    colour: fields.colour,
  };
}

/** The details of a `vpcC` box's contents (a full box: version and flags, then the fields); null when too short. */
export function vpcDetails(box: Uint8Array): CodecDetails | null {
  if (box.length < 10) return null;
  const packed = box[6]!;
  return vp9Details({
    profile: box[4]!,
    level: box[5]!,
    bitDepth: packed >> 4,
    chroma: (packed >> 1) & 7,
    colour: {
      primaries: box[7]!,
      transfer: box[8]!,
      matrix: box[9]!,
      fullRange: (packed & 1) === 1,
    },
  });
}

const AV1_PROFILES = ['Main', 'High', 'Professional'] as const;

/** The details of an `av1C` record. */
export function av1Details(record: Uint8Array): CodecDetails {
  if (record.length < 4 || record[0] !== 0x81) return NONE;
  const profile = record[1]! >> 5;
  const level = record[1]! & 0x1f;
  const flags = record[2]!;
  const bitDepth = (flags & 0x40) === 0 ? 8 : (flags & 0x20) !== 0 ? 12 : 10;
  const mono = (flags & 0x10) !== 0;
  const subX = (flags & 0x08) !== 0;
  const subY = (flags & 0x04) !== 0;
  return {
    profile,
    profileName: AV1_PROFILES[profile] ?? `Profile ${profile}`,
    level: `${2 + (level >> 2)}.${level & 3}`,
    bitDepth,
    chroma: mono ? '4:0:0' : subX && subY ? '4:2:0' : subX ? '4:2:2' : '4:4:4',
    progressive: null,
    colour: null,
  };
}
