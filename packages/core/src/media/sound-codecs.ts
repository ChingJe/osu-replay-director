/**
 * The sound codecs of media files, named the same way whatever container holds them (an MP4
 * sample entry, a Matroska codec id), and which of them are read as they are: AAC, MP3, Opus,
 * Vorbis, FLAC and PCM. Every other codec is converted when a file is imported.
 *
 * AAC is told apart by its audio object type (ISO/IEC 14496-3), which an MP4 file keeps in the
 * `esds` box (ISO/IEC 14496-1 descriptors) and Matroska keeps in `CodecPrivate`, both as an
 * `AudioSpecificConfig`.
 */

import { BitReader } from './bits.ts';

/** How the samples of a PCM sound are stored. */
export interface PcmLayout {
  format: 'u8' | 's16' | 's24' | 's32' | 'f32' | 'f64';
  bigEndian: boolean;
}

export type SoundCodec =
  'aac' | 'mp3' | 'opus' | 'vorbis' | 'flac' | 'pcm' | 'ac3' | 'eac3' | 'dts' | 'alac' | 'other';

export interface SoundCodecInfo {
  codec: SoundCodec;
  /** The name shown to the user (`AAC LC`, `Opus`). */
  name: string;
  /** Whether the codec is read as it is (the decoder is asked to confirm it). */
  direct: boolean;
}

/** The sampling frequencies an `AudioSpecificConfig` indexes. */
const AAC_RATES = [
  96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350,
] as const;

/** What an `AudioSpecificConfig` says: its audio object type, the rate and channels it gives. */
export interface AudioConfig {
  /** 2 is LC, 5 is HE-AAC (SBR), 29 is HE-AAC v2 (SBR and parametric stereo). */
  objectType: number;
  sampleRate: number | null;
  /** The channel count of the configuration; null when it says to read it from the stream. */
  channels: number | null;
  /** The samples of a frame at the core's rate: 1024, or 960 when the configuration says so. */
  frameSamples: 1024 | 960;
  /**
   * Whether the configuration signals SBR in an extension after an LC configuration (backward
   * compatible HE-AAC signalling); `objectType` is then still the core's.
   */
  signalsSbr: boolean;
}

/** The channel counts of the channel configurations 1 to 7. */
const AAC_CHANNELS = [1, 2, 3, 4, 5, 6, 8] as const;

/** An `AudioSpecificConfig`, or null when it is too short to read. */
export function parseAudioConfig(config: Uint8Array): AudioConfig | null {
  try {
    const bits = new BitReader(config);
    const objectTypeOf = (): number => {
      const type = bits.u(5);
      return type === 31 ? 32 + bits.u(6) : type;
    };
    const rateOf = (): number | null => {
      const index = bits.u(4);
      if (index === 15) return bits.u(24);
      return AAC_RATES[index] ?? null;
    };
    const objectType = objectTypeOf();
    let sampleRate = rateOf();
    const channelConfig = bits.u(4);
    // SBR and parametric stereo are signalled up front: the rate that follows is the output's.
    if (objectType === 5 || objectType === 29) {
      sampleRate = rateOf() ?? sampleRate;
    }
    const channels =
      channelConfig >= 1 && channelConfig <= 7 ? AAC_CHANNELS[channelConfig - 1]! : null;
    return { objectType, sampleRate, channels, ...plainConfig(bits, objectType) };
  } catch {
    return null;
  }
}

/**
 * What the rest of an `AudioSpecificConfig` (after the object type, rate and channels) says for
 * the plain AAC object types, whose configuration is a frame length flag, a core coder flag and an
 * extension flag: the samples of a frame, and whether it holds the SBR extension of ISO/IEC
 * 14496-3 (sync extension 0x2b7, object type 5, SBR flag set). Anything else (a configuration that
 * does not say) is taken to have the usual frames and not to signal it.
 */
function plainConfig(
  bits: BitReader,
  objectType: number,
): Pick<AudioConfig, 'frameSamples' | 'signalsSbr'> {
  const found: Pick<AudioConfig, 'frameSamples' | 'signalsSbr'> = {
    frameSamples: 1024,
    signalsSbr: false,
  };
  if (![1, 2, 3, 4, 6, 7].includes(objectType)) return found;
  try {
    if (bits.u(1) === 1) found.frameSamples = 960;
    if (bits.u(1) === 1) bits.u(14);
    bits.u(1);
    if (bits.u(11) !== 0x2b7) return found;
    const type = bits.u(5);
    found.signalsSbr = type === 5 && bits.u(1) === 1;
  } catch {
    // The configuration ends here.
  }
  return found;
}

/**
 * The audio object types that are read as they are: LC. HE-AAC (SBR) and HE-AAC v2 (SBR and
 * parametric stereo) are not: a decoder may give their core rate and channels, as which this
 * application would play them, and none can be tried here; they are converted.
 */
const DIRECT_AAC: ReadonlySet<number> = new Set([2]);

/** The object type to judge an AAC configuration by: an LC configuration that signals SBR is HE-AAC. */
export function aacJudgedType(config: AudioConfig): number {
  return config.signalsSbr && config.objectType !== 29 ? 5 : config.objectType;
}

function aacInfo(objectType: number | null): SoundCodecInfo {
  switch (objectType) {
    case 2:
      return { codec: 'aac', name: 'AAC LC', direct: true };
    case 5:
      return { codec: 'aac', name: 'HE-AAC', direct: false };
    case 29:
      return { codec: 'aac', name: 'HE-AAC v2', direct: false };
    case 1:
      return { codec: 'aac', name: 'AAC Main', direct: false };
    case null:
      // Without a configuration the profile is not known: the usual one.
      return { codec: 'aac', name: 'AAC', direct: true };
    default:
      return { codec: 'aac', name: `AAC (type ${objectType})`, direct: DIRECT_AAC.has(objectType) };
  }
}

/** The PCM sample entries of MP4 and QuickTime files. */
const MP4_PCM: ReadonlySet<string> = new Set([
  'ipcm',
  'lpcm',
  'sowt',
  'twos',
  'in24',
  'in32',
  'fl32',
  'fl64',
  'raw ',
]);

/**
 * The codec of an MP4 or QuickTime sound sample entry of type `entry`; `objectType` is the
 * object type indication of its `esds` (0x40 for AAC, 0x69 and 0x6B for MP3, 0xDD for Vorbis)
 * and `audioType` the audio object type of its configuration, when it has them.
 */
export function mp4SoundCodec(
  entry: string,
  objectType: number | null,
  audioType: number | null,
): SoundCodecInfo {
  switch (entry) {
    case 'mp4a':
      if (objectType === 0x69 || objectType === 0x6b) return mp3Info();
      if (objectType === 0xdd) return { codec: 'vorbis', name: 'Vorbis', direct: true };
      if (
        objectType === null ||
        objectType === 0x40 ||
        (objectType >= 0x66 && objectType <= 0x68)
      ) {
        return aacInfo(audioType);
      }
      return { codec: 'other', name: `MPEG-4 audio (${objectType.toString(16)})`, direct: false };
    case '.mp3':
    case 'mp3 ':
      return mp3Info();
    case 'Opus':
      return { codec: 'opus', name: 'Opus', direct: true };
    case 'fLaC':
      return { codec: 'flac', name: 'FLAC', direct: true };
    case 'ac-3':
      return { codec: 'ac3', name: 'AC-3', direct: false };
    case 'ec-3':
      return { codec: 'eac3', name: 'E-AC-3', direct: false };
    case 'alac':
      return { codec: 'alac', name: 'ALAC', direct: false };
    case 'dtsc':
    case 'dtsh':
    case 'dtsl':
    case 'dtse':
      return { codec: 'dts', name: 'DTS', direct: false };
    default:
      if (MP4_PCM.has(entry)) return { codec: 'pcm', name: 'PCM', direct: true };
      return { codec: 'other', name: entry.trim() || 'unknown', direct: false };
  }
}

function mp3Info(): SoundCodecInfo {
  return { codec: 'mp3', name: 'MP3', direct: true };
}
/** The codec of a Matroska sound track of codec id `id`; `config` is its `CodecPrivate`, if any. */
export function matroskaSoundCodec(id: string, config: Uint8Array | null): SoundCodecInfo {
  if (id.startsWith('A_AAC')) {
    const parsed = config === null ? null : parseAudioConfig(config);
    if (parsed !== null) return aacInfo(aacJudgedType(parsed));
    // Without a configuration the codec id says what it can: `A_AAC/MPEG4/LC`, `.../SBR`.
    if (id.endsWith('/LC')) return aacInfo(2);
    if (id.endsWith('/SBR')) return aacInfo(5);
    return aacInfo(null);
  }
  if (id.startsWith('A_PCM/')) return { codec: 'pcm', name: 'PCM', direct: true };
  switch (id) {
    case 'A_OPUS':
      return { codec: 'opus', name: 'Opus', direct: true };
    case 'A_VORBIS':
      return { codec: 'vorbis', name: 'Vorbis', direct: true };
    case 'A_FLAC':
      return { codec: 'flac', name: 'FLAC', direct: true };
    case 'A_MPEG/L3':
      return mp3Info();
    case 'A_AC3':
      return { codec: 'ac3', name: 'AC-3', direct: false };
    case 'A_EAC3':
      return { codec: 'eac3', name: 'E-AC-3', direct: false };
    case 'A_ALAC':
      return { codec: 'alac', name: 'ALAC', direct: false };
    default:
      if (id.startsWith('A_DTS')) return { codec: 'dts', name: 'DTS', direct: false };
      return { codec: 'other', name: id.replace(/^A_/, '') || 'unknown', direct: false };
  }
}
