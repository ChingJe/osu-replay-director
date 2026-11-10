/**
 * Judges what a file's facts mean for the application, one property at a time: read as it is,
 * converted when it is imported, or cannot be read. The rules (a pure function, no I/O):
 *
 * - H.264 (Baseline to High 4:4:4), VP8, VP9 and AV1, in an MP4 family file or Matroska, and
 *   AAC, MP3, Opus, Vorbis, FLAC and PCM sound are read as they are; so are rotation tags and a
 *   variable frame rate, which are dealt with while reading.
 * - Anything the decoder would not give every computer the same way is converted: HEVC, ProRes
 *   and other codecs, more than 8 bits or chroma other than 4:2:0, HDR and wide gamut (tone
 *   mapped), Dolby Vision, interlaced video, pictures of the HEIF family, formats that are only
 *   recognized (AVI and the like), and what is larger or faster than the limits.
 * - Converting needs the user's ffmpeg: without one (or with one too old for HEIC) the file is
 *   `blocked`. A file that is damaged, encrypted, too long or not media is `refused`.
 *
 * The step that cannot be done here, asking the browser whether it decodes a codec, comes back
 * as `env.pageUnsupported` and the judgement is made again.
 */

import { IMAGE_LIMITS } from '../images/image-info.ts';
import type { FfmpegMediaSupport } from './capabilities.ts';
import type { MediaFacts, SoundFacts, VideoFacts } from './facts.ts';
import type {
  ConvertQuality,
  MediaFact,
  MediaJudgement,
  SoundChoice,
  Verdict,
} from './inspection.ts';
import { MEDIA_LIMITS } from './limits.ts';

export interface JudgeEnv {
  /** The user's ffmpeg; null when there is none. */
  ffmpeg: { readonly media: FfmpegMediaSupport; readonly hardwareH264: boolean } | null;
  /** The size of the file, bytes. */
  bytes: number;
  /** Whether the file is a local file (it can be linked). */
  local: boolean;
  prefs: {
    /** Files larger than this are linked by default; 0 for never. */
    linkAboveBytes: number;
    sounds: 'each' | 'first' | 'mixed' | 'none';
    quality: ConvertQuality;
  };
  /** What the browser says it cannot decode, once asked: the video, and the sound tracks by index. */
  pageUnsupported: { readonly video: boolean; readonly sounds: readonly number[] };
  /** How many pixels a second this computer converts at the balanced quality; null before it has been measured. */
  convertPixelsPerSecond: number | null;
}

/** The H.264 profiles that are read: Baseline, Main, Extended and the High ones (their depth and chroma are judged apart). */
const H264_READ: ReadonlySet<number> = new Set([66, 77, 88, 100, 110, 122, 244]);

/** The transfer functions of HDR: PQ and HLG; and the primaries of the wide gamut, BT.2020. */
const HDR_TRANSFERS: ReadonlySet<number> = new Set([16, 18]);
const WIDE_PRIMARIES = 9;

const CONTAINER_NAMES: Readonly<Record<string, string>> = {
  mp4: 'MP4',
  m4v: 'M4V',
  mov: 'QuickTime MOV',
  m4a: 'M4A',
  webm: 'WebM',
  matroska: 'Matroska',
  mka: 'Matroska audio',
  wav: 'WAV',
  mp3: 'MP3',
  ogg: 'Ogg',
  flac: 'FLAC',
  png: 'PNG',
  jpeg: 'JPEG',
  webp: 'WebP',
  gif: 'GIF',
  heif: 'HEIF',
  avif: 'AVIF',
  avi: 'AVI',
  flv: 'Flash video',
  asf: 'Windows Media',
  mxf: 'MXF',
  mpegts: 'MPEG transport stream',
  mpegps: 'MPEG program stream',
};

/** The containers whose files are read as they are. */
const READ_CONTAINERS: ReadonlySet<string> = new Set([
  'mp4',
  'm4v',
  'mov',
  'm4a',
  'webm',
  'matroska',
  'mka',
  'wav',
  'mp3',
  'ogg',
  'flac',
  'png',
  'jpeg',
  'webp',
  'gif',
]);

function clock(ms: number): string {
  const total = Math.round(ms / 1000);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const pad = (value: number) => String(value).padStart(2, '0');
  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(seconds)}` : `${minutes}:${pad(seconds)}`;
}

/** A rate such as 29.97 or 60, without trailing zeros. */
function rate(value: number): string {
  return String(Number(value.toFixed(2)));
}

function fact(
  property: MediaFact['property'],
  value: string,
  verdict: Verdict,
  reason: MediaFact['reason'] = null,
  note: string | null = null,
  sound?: number,
): MediaFact {
  return sound === undefined
    ? { property, value, note, verdict, reason }
    : { property, sound, value, note, verdict, reason };
}

function videoFact(video: VideoFacts, unsupportedHere: boolean): MediaFact {
  const name = [
    video.codecName,
    video.profileName,
    video.level === null ? null : `@ L${video.level}`,
  ]
    .filter((part) => part !== null)
    .join(' ');
  const reasonFor = (title: string, detail: string) => ({ title, detail });
  if (video.packed) {
    return fact(
      'video',
      name,
      'convert',
      reasonFor(
        'Packed inside the file',
        'The frames are compressed inside the Matroska file, which is not read directly.',
      ),
    );
  }
  switch (video.codec) {
    case 'h264':
      if (!H264_READ.has(video.profile ?? 100)) {
        return fact(
          'video',
          name,
          'convert',
          reasonFor(
            'H.264 profile',
            `${video.profileName ?? 'This profile'} is not decoded the same way everywhere.`,
          ),
        );
      }
      break;
    case 'vp8':
    case 'vp9':
    case 'av1':
      break;
    case 'hevc':
      return fact(
        'video',
        name,
        'convert',
        reasonFor(
          'HEVC',
          'HEVC is decoded by hardware only, and that differs between computers, so it is converted to H.264.',
        ),
      );
    default:
      return fact(
        'video',
        name,
        'convert',
        reasonFor(
          `${video.codecName} video`,
          `${video.codecName} is not read directly: it is converted to H.264.`,
        ),
      );
  }
  if (unsupportedHere) {
    return fact(
      'video',
      name,
      'convert',
      reasonFor(
        'Not decoded here',
        'This computer reports that it cannot decode this video, so it is converted.',
      ),
    );
  }
  return fact('video', name, 'direct');
}

/**
 * Whether the codec and profile alone say that the pictures are 8-bit, and 4:2:0, when the file
 * does not say: Baseline to High of H.264, VP8 and VP9 profile 0 are; a profile that allows
 * more is not, and then a file that does not say is not read as it is.
 */
function impliedPixels(video: VideoFacts): { depth: boolean; chroma: boolean } {
  const profile = video.profile ?? -1;
  switch (video.codec) {
    case 'vp8':
      return { depth: true, chroma: true };
    case 'h264': {
      const plain = profile === 66 || profile === 77 || profile === 88 || profile === 100;
      return { depth: plain, chroma: plain };
    }
    case 'vp9':
      return { depth: profile === 0, chroma: profile === 0 || profile === 2 };
    case 'av1':
      return { depth: false, chroma: profile === 0 };
    default:
      return { depth: false, chroma: false };
  }
}

/** The fact about the colour, and whether the picture is HDR or wide gamut. */
function colourFact(
  video: VideoFacts,
  tools: FfmpegMediaSupport | null,
): { fact: MediaFact; hdr: boolean } {
  const implied = impliedPixels(video);
  const depth = video.bitDepth ?? (implied.depth ? 8 : null);
  const chroma = video.chroma ?? (implied.chroma ? '4:2:0' : null);
  const colour = video.colour;
  const hdr =
    video.dolbyVision ||
    (colour?.transfer != null && HDR_TRANSFERS.has(colour.transfer)) ||
    colour?.primaries === WIDE_PRIMARIES;
  const label = video.dolbyVision
    ? 'Dolby Vision'
    : colour?.transfer === 16
      ? 'HDR (PQ)'
      : colour?.transfer === 18
        ? 'HDR (HLG)'
        : colour?.primaries === WIDE_PRIMARIES
          ? 'Wide gamut'
          : 'SDR';
  const value = `${depth === null ? 'Unknown depth' : `${depth}-bit`} ${chroma ?? 'unknown chroma'} · ${label}`;
  const note = video.alpha ? 'Transparency is not kept.' : null;
  const converted = (reason: { title: string; detail: string }) => ({
    fact: fact('color', value, 'convert', reason, note),
    hdr,
  });
  if (hdr) {
    const canMap = tools === null || (tools.filters.zscale && tools.filters.tonemap);
    return converted({
      title: 'HDR',
      detail: canMap
        ? 'The colors are tone mapped to standard range when it is converted.'
        : 'This ffmpeg cannot tone map HDR, so the colors will look washed out after the conversion.',
    });
  }
  // A file that does not say, and a codec that does not say for it: converted to be safe.
  if (depth === null || chroma === null) {
    return converted({
      title: 'Color format',
      detail: 'The color format of this video could not be read, so it is converted to be safe.',
    });
  }
  if (depth > 8) {
    return converted({ title: 'Color depth', detail: `${depth}-bit video is converted to 8-bit.` });
  }
  if (chroma !== '4:2:0') {
    return converted({ title: 'Color format', detail: `${chroma} video is converted to 4:2:0.` });
  }
  return { fact: fact('color', value, 'direct', null, note), hdr };
}

function frameRateFact(video: VideoFacts): MediaFact | null {
  const rates = video.frameRate;
  if (rates === null) return null;
  const average = `${rate(rates.average)} fps`;
  const value = rates.variable
    ? `${average} average · variable (${rate(rates.min)}–${rate(rates.max)})`
    : average;
  if (rates.average > MEDIA_LIMITS.fps) {
    return fact('frameRate', value, 'convert', {
      title: 'Frame rate',
      detail: `Video faster than ${MEDIA_LIMITS.fps} fps is converted to ${MEDIA_LIMITS.fps} fps.`,
    });
  }
  return fact('frameRate', value, 'direct');
}

function soundFact(sound: SoundFacts, unsupportedHere: boolean): MediaFact {
  const layout =
    sound.channels === null
      ? null
      : sound.channels === 1
        ? 'mono'
        : sound.channels === 2
          ? 'stereo'
          : `${sound.channels} channels`;
  const value = [
    sound.codecName,
    layout,
    sound.sampleRate === null ? null : `${rate(sound.sampleRate / 1000)} kHz`,
  ]
    .filter((part) => part !== null)
    .join(' · ');
  const note =
    sound.name ?? (sound.channels !== null && sound.channels > 2 ? 'Mixed down to stereo.' : null);
  if (!sound.direct) {
    return fact(
      'sound',
      value,
      'convert',
      { title: sound.codecName, detail: `${sound.codecName} sound is converted to AAC.` },
      note,
      sound.index,
    );
  }
  if (unsupportedHere) {
    return fact(
      'sound',
      value,
      'convert',
      {
        title: 'Not decoded here',
        detail:
          'This computer reports that it cannot decode this sound, so it is converted to AAC.',
      },
      note,
      sound.index,
    );
  }
  return fact('sound', value, 'direct', null, note, sound.index);
}

/** What converting a video also does, which the panel lists. */
function alsoFor(video: VideoFacts): string[] {
  const also: string[] = [];
  if (video.orientation !== 0) also.push('Rotation applied');
  if (video.frameRate?.variable) {
    also.push(
      `Frame rate made constant (${rate(Math.min(video.frameRate.average, MEDIA_LIMITS.fps))} fps)`,
    );
  }
  if (video.progressive === false) also.push('Deinterlaced');
  if (Math.max(video.width, video.height) > MEDIA_LIMITS.side) {
    also.push(`Scaled down to ${MEDIA_LIMITS.side} pixels a side`);
  }
  if (video.alpha) also.push('Transparency dropped');
  return also;
}

/** The bits a pixel takes in the converted file at each quality (an average over usual footage). */
const BITS_PER_PIXEL: Readonly<Record<ConvertQuality, number>> = {
  efficient: 0.05,
  balanced: 0.08,
  high: 0.14,
};
/** How much faster or slower than the balanced quality each one converts. */
const SPEED_FACTOR: Readonly<Record<ConvertQuality, number>> = {
  efficient: 1.6,
  balanced: 1,
  high: 0.5,
};
/** Pixels a second a computer converts at the balanced quality, before this one has been measured (a cautious guess). */
const DEFAULT_PIXELS_PER_SECOND = 4_000_000;
const SOUND_BITS_PER_SECOND = 192_000;

function estimatesFor(facts: MediaFacts, env: JudgeEnv) {
  const seconds = (facts.durationMs ?? 0) / 1000;
  const video = facts.video;
  const fit =
    video === null ? 1 : Math.min(1, MEDIA_LIMITS.side / Math.max(video.width, video.height));
  const pixels = video === null ? 0 : video.width * fit * (video.height * fit);
  const fps = Math.min(video?.frameRate?.average ?? 30, MEDIA_LIMITS.fps);
  const speed = env.convertPixelsPerSecond ?? DEFAULT_PIXELS_PER_SECOND;
  const make = (quality: ConvertQuality, half: boolean) => {
    const size = half ? pixels / 4 : pixels;
    const pixelRate = Math.max(size * fps, 1);
    return {
      seconds: Math.ceil((seconds * pixelRate) / (speed * SPEED_FACTOR[quality]) + 1),
      bytes: Math.round(
        (size * fps * BITS_PER_PIXEL[quality] * seconds +
          facts.sounds.length * SOUND_BITS_PER_SECOND * seconds) /
          8,
      ),
    };
  };
  const both = (quality: ConvertQuality) => ({
    full: make(quality, false),
    half: make(quality, true),
  });
  return { efficient: both('efficient'), balanced: both('balanced'), high: both('high') };
}

/** The name of what a conversion makes of a file, e.g. `HEVC HDR MOV → H.264 SDR MP4`. */
function labelFor(facts: MediaFacts, hdr: boolean): string {
  const source = CONTAINER_NAMES[facts.container] ?? facts.container.toUpperCase();
  if (facts.kind === 'image') {
    return `${source} → PNG${facts.image?.sequence ? ' (video)' : ''}`;
  }
  if (facts.kind === 'audio') return `${source} → M4A (AAC)`;
  const video = facts.video;
  const from = video === null ? source : `${video.codecName}${hdr ? ' HDR' : ''} ${source}`;
  return `${from} → H.264 ${hdr ? 'SDR ' : ''}MP4`;
}

/** What the judgement says about a file that cannot be used at all, with nothing else filled. */
function refused(facts: MediaFacts, refusal: string): MediaJudgement {
  return {
    kind:
      facts.kind === 'video' || facts.kind === 'audio' || facts.kind === 'image'
        ? facts.kind
        : 'other',
    libraryKind: null,
    durationMs: facts.durationMs,
    shown: null,
    sounds: [],
    facts: [],
    outcome: 'refused',
    blockedBy: null,
    refusal,
    conversion: null,
    linkable: false,
    defaults: {
      store: 'copy',
      sounds: { mode: 'none' },
      quality: 'balanced',
      openSource: false,
    },
  };
}

function soundChoice(preferred: JudgeEnv['prefs']['sounds'], count: number): SoundChoice {
  if (count === 0 || preferred === 'none') return { mode: 'none' };
  if (preferred === 'mixed') return { mode: 'mixed' };
  if (preferred === 'first') return { mode: 'one', index: 0 };
  return { mode: 'each' };
}

/** Whether the ffmpeg can write what a conversion of `facts` writes. */
function canConvert(facts: MediaFacts, ffmpeg: NonNullable<JudgeEnv['ffmpeg']>): boolean {
  const { encoders } = ffmpeg.media;
  if (facts.kind === 'image') return true;
  const needsVideo = facts.kind === 'video' || facts.kind === 'other';
  const h264 = encoders.libx264 || encoders.libopenh264 || ffmpeg.hardwareH264;
  return (!needsVideo || h264) && encoders.aac;
}

/** The judgement of `facts` in the environment `env` (see the module's notes). */
export function judgeMedia(facts: MediaFacts, env: JudgeEnv): MediaJudgement {
  if (facts.problem !== null) return refused(facts, facts.problem);
  if (facts.kind === 'unknown') {
    return refused(facts, 'This is not a video, sound or picture file that can be read.');
  }
  if (facts.video?.encrypted) return refused(facts, 'The video is encrypted.');
  if (facts.video !== null && (facts.video.width < 1 || facts.video.height < 1)) {
    return refused(facts, 'The video has no pixels.');
  }
  if (facts.sounds.some((sound) => sound.encrypted))
    return refused(facts, 'A sound track is encrypted.');
  if (facts.durationMs !== null && facts.durationMs > MEDIA_LIMITS.durationMs) {
    return refused(facts, `The file is longer than ${MEDIA_LIMITS.durationMs / 3_600_000} hours.`);
  }
  if (facts.video?.frames != null && facts.video.frames > MEDIA_LIMITS.frames) {
    return refused(facts, 'The video has too many frames.');
  }

  const list: MediaFact[] = [];
  const containerName = CONTAINER_NAMES[facts.container] ?? facts.container;
  const containerRead = READ_CONTAINERS.has(facts.container);
  list.push(
    fact(
      'container',
      facts.fragmented ? `${containerName} (fragmented)` : containerName,
      containerRead ? 'direct' : 'convert',
      containerRead
        ? null
        : {
            title: containerName,
            detail: `${containerName} files are not read directly: they are converted to MP4.`,
          },
    ),
  );
  const video = facts.video;
  const tools = env.ffmpeg?.media ?? null;
  let hdr = false;
  if (video !== null) {
    list.push(videoFact(video, env.pageUnsupported.video));
    list.push(
      fact(
        'picture',
        video.progressive === false ? 'Interlaced' : 'Progressive',
        video.progressive === false ? 'convert' : 'direct',
        video.progressive === false
          ? {
              title: 'Interlaced video',
              detail:
                tools?.filters.bwdif === false
                  ? 'It is deinterlaced when converted, but this ffmpeg has no deinterlacing filter.'
                  : 'It is deinterlaced when it is converted.',
            }
          : null,
      ),
    );
    const turn = [
      video.orientation === 0
        ? null
        : `stored as ${video.storedWidth} × ${video.storedHeight} with a turn tag`,
      video.unsupportedTurn ? 'its turn is not a multiple of 90°, so it is shown as stored' : null,
    ].filter((part) => part !== null);
    const big = Math.max(video.width, video.height) > MEDIA_LIMITS.side;
    list.push(
      fact(
        'size',
        `${video.width} × ${video.height}`,
        big ? 'convert' : 'direct',
        big
          ? {
              title: 'Size',
              detail: `Video larger than ${MEDIA_LIMITS.side} pixels a side is scaled down when it is converted.`,
            }
          : null,
        turn.length > 0 ? turn.join('; ') : null,
      ),
    );
    const frameRate = frameRateFact(video);
    if (frameRate !== null) list.push(frameRate);
    const color = colourFact(video, tools);
    list.push(color.fact);
    hdr = color.hdr;
  }
  if (facts.durationMs !== null) list.push(fact('length', clock(facts.durationMs), 'direct'));
  for (const sound of facts.sounds) {
    const long =
      facts.kind === 'audio' &&
      facts.sounds.length === 1 &&
      facts.durationMs !== null &&
      ['wav', 'mp3', 'ogg', 'flac'].includes(facts.container) &&
      facts.durationMs > MEDIA_LIMITS.wholeSoundMs;
    const entry = soundFact(sound, env.pageUnsupported.sounds.includes(sound.index));
    list.push(
      long
        ? {
            ...entry,
            verdict: 'convert',
            reason: {
              title: 'Long sound file',
              detail:
                'A sound file longer than an hour is converted to M4A so that it can be read a part at a time.',
            },
          }
        : entry,
    );
  }
  const image = facts.image;
  if (image !== null) {
    const still = ['png', 'jpeg', 'webp', 'gif'].includes(image.format);
    const big =
      Math.max(image.width, image.height) > IMAGE_LIMITS.side ||
      image.width * image.height > IMAGE_LIMITS.pixels;
    list.push(
      fact(
        'image',
        `${CONTAINER_NAMES[image.format] ?? image.format} · ${image.width} × ${image.height}`,
        !still || big ? 'convert' : 'direct',
        !still
          ? {
              title: containerName,
              detail: image.sequence
                ? `${containerName} animations are converted to a video.`
                : `${containerName} pictures are converted to PNG.`,
            }
          : big
            ? { title: 'Size', detail: 'A picture this large is scaled down when it is converted.' }
            : null,
      ),
    );
  }

  const needsConversion = list.some((item) => item.verdict === 'convert');
  let outcome: MediaJudgement['outcome'] = needsConversion ? 'convert' : 'ready';
  let blockedBy: MediaJudgement['blockedBy'] = null;
  if (needsConversion) {
    if (env.ffmpeg === null) {
      outcome = 'blocked';
      blockedBy = 'noFfmpeg';
    } else if (!canConvert(facts, env.ffmpeg)) {
      // There is an ffmpeg, but it cannot write what a conversion writes.
      outcome = 'blocked';
      blockedBy = 'noEncoder';
    } else if (
      image !== null &&
      !['png', 'jpeg', 'webp', 'gif', 'avif'].includes(image.format) &&
      !env.ffmpeg.media.heic
    ) {
      outcome = 'blocked';
      blockedBy = 'oldFfmpeg';
    }
  }
  const finalFacts: MediaFact[] =
    outcome === 'blocked'
      ? list.map((item) =>
          item.verdict === 'convert' ? { ...item, verdict: 'blocked' as const } : item,
        )
      : list;
  const soundVerdicts = new Map(
    finalFacts
      .filter((item) => item.property === 'sound')
      .map((item) => [item.sound, item.verdict] as const),
  );
  const kind =
    facts.kind === 'video' || facts.kind === 'audio' || facts.kind === 'image'
      ? facts.kind
      : 'other';
  const linkable = outcome === 'ready' && env.local && (kind === 'video' || kind === 'audio');
  return {
    kind,
    libraryKind: null,
    durationMs: facts.durationMs,
    shown:
      video !== null
        ? { width: video.width, height: video.height }
        : image !== null
          ? { width: image.width, height: image.height }
          : null,
    sounds: facts.sounds.map((sound) => ({
      index: sound.index,
      name: sound.name ?? `Track ${sound.index + 1}`,
      codec: sound.codecName,
      channels: sound.channels ?? 0,
      sampleRate: sound.sampleRate ?? 0,
      verdict: soundVerdicts.get(sound.index) ?? 'direct',
    })),
    facts: finalFacts,
    outcome,
    blockedBy,
    refusal: null,
    conversion: needsConversion
      ? {
          label: labelFor(facts, hdr),
          also: video === null ? [] : alsoFor(video),
          estimates: estimatesFor(facts, env),
        }
      : null,
    linkable,
    defaults: {
      store:
        linkable && env.prefs.linkAboveBytes > 0 && env.bytes > env.prefs.linkAboveBytes
          ? 'link'
          : 'copy',
      sounds: soundChoice(env.prefs.sounds, facts.sounds.length),
      quality: env.prefs.quality,
      openSource: video !== null && facts.durationMs !== null && facts.durationMs > 10 * 60_000,
    },
  };
}
