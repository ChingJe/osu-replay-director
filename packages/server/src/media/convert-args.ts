/**
 * The ffmpeg arguments that convert a file the application cannot read as it is into one it can
 * (a pure function, so that every case is checked by comparing the arguments):
 *
 * - Video: H.264 in an MP4 (`libx264`, else a hardware encoder that was tried and works, else
 *   `libopenh264`), 8-bit 4:2:0, one key frame a second so that jumps in a long recording are
 *   quick, constant frame rate when the source's varies or is above 240 fps, deinterlaced when
 *   interlaced, scaled down to 3,840 pixels a side (or halved on request), HDR tone mapped to
 *   standard range when the build has `zscale` and `tonemap` (without them the colors come out
 *   washed, and the stream is still tagged as standard range so that the result is read as it
 *   is). A rotation tag is applied by ffmpeg while it decodes, so the picture is stored upright.
 * - Sound: each kept track as AAC at 192 kb/s and 48 kHz, more than two channels mixed down to
 *   stereo; the user's choice of tracks (each its own, one, all mixed into one, none).
 * - Pictures of the HEIF family become PNG (one frame, scaled into the limits of pictures, the
 *   colors in sRGB); animated ones become a video.
 * - Nothing of the original's metadata (a phone's GPS position) is carried over.
 *
 * What is not known about the picture of a file ffmpeg alone can read (AVI and the like) is
 * dealt with by expressions ffmpeg evaluates on the frames themselves.
 */

import { BITS_PER_PIXEL, IMAGE_LIMITS, MEDIA_LIMITS, isHdrVideo } from '@ord/core';
import type {
  ConvertQuality,
  FfmpegMediaSupport,
  MediaFacts,
  SoundChoice,
  VideoFacts,
} from '@ord/core';
import type { LengthStart } from '../ffmpeg/probe.ts';

/** The H.264 encoders a conversion may use, in the order they are tried. */
export type ConversionEncoder =
  'libx264' | 'h264_nvenc' | 'h264_qsv' | 'h264_amf' | 'h264_videotoolbox' | 'libopenh264';

export interface ConvertOptions {
  quality: ConvertQuality;
  /** The size of the picture: as it is (scaled down only past the limits) or half in each direction. */
  size: 'full' | 'half';
  sounds: SoundChoice;
}

export interface ConvertRequest {
  facts: MediaFacts;
  input: string;
  output: string;
  options: ConvertOptions;
  tools: FfmpegMediaSupport;
  /** The encoder of video (not asked for by a sound file or a still picture). */
  encoder: ConversionEncoder;
  /** The ffmpeg's version (`-fps_mode` needs 5.1; an older one says `-vsync`); unknown is taken as new. */
  version?: string | null;
  /** The earliest time of the input as ffmpeg reads it, seconds; null or absent when not known. */
  start?: number | null;
}

/** Whether an ffmpeg of `version` knows `-fps_mode` (5.1 and later; a build named by a date or commit count is taken as new). */
export function hasFpsMode(version: string | null | undefined): boolean {
  const release = /^(\d+)\.(\d+)/.exec(version ?? '');
  if (release === null) return true;
  const [major, minor] = [Number(release[1]), Number(release[2])];
  return major > 5 || (major === 5 && minor >= 1);
}

/** What a conversion writes: a video MP4, an M4A sound file or a PNG picture. */
export type ConvertedKind = 'mp4' | 'm4a' | 'png';

/** The frame rates a variable rate is rounded to when it is close to one of them. */
const USUAL_RATES: readonly { rate: number; fraction: string }[] = [
  { rate: 23.976, fraction: '24000/1001' },
  { rate: 24, fraction: '24' },
  { rate: 25, fraction: '25' },
  { rate: 29.97, fraction: '30000/1001' },
  { rate: 30, fraction: '30' },
  { rate: 50, fraction: '50' },
  { rate: 59.94, fraction: '60000/1001' },
  { rate: 60, fraction: '60' },
  { rate: 90, fraction: '90' },
  { rate: 100, fraction: '100' },
  { rate: 120, fraction: '120' },
  { rate: 144, fraction: '144' },
  { rate: 240, fraction: '240' },
];

/** How much a rate may differ from a usual one, as a share of it, to be rounded to it. */
const ROUND_TO_USUAL = 0.02;

const CRF: Readonly<Record<ConvertQuality, number>> = { efficient: 23, balanced: 20, high: 17 };
const X264_PRESET: Readonly<Record<ConvertQuality, string>> = {
  efficient: 'faster',
  balanced: 'medium',
  high: 'slow',
};

/** The constant frame rate for a video whose average is `average`: a usual rate close to it, the average itself otherwise, 240 at most. */
export function constantFrameRate(average: number): { value: number; fraction: string } {
  if (average >= MEDIA_LIMITS.fps) return { value: MEDIA_LIMITS.fps, fraction: '240' };
  // The nearest usual rate (24 is 24, not 23.976, though both are close), if it is close enough.
  let nearest = USUAL_RATES[0]!;
  for (const usual of USUAL_RATES) {
    if (Math.abs(average - usual.rate) < Math.abs(average - nearest.rate)) nearest = usual;
  }
  if (Math.abs(average - nearest.rate) <= nearest.rate * ROUND_TO_USUAL) {
    return { value: nearest.rate, fraction: nearest.fraction };
  }
  const rounded = Math.round(average * 1000) / 1000;
  return { value: rounded, fraction: String(rounded) };
}

const even = (value: number): number => Math.max(2, 2 * Math.round(value / 2));

/**
 * The size the converted picture has, from the size shown (after the rotation tag is applied):
 * scaled into the limit of a side, halved on request, both sides even (H.264 needs it).
 */
export function convertedSize(
  shown: { width: number; height: number },
  half: boolean,
): { width: number; height: number } {
  const fit = Math.min(1, MEDIA_LIMITS.side / Math.max(shown.width, shown.height));
  const factor = fit * (half ? 0.5 : 1);
  return { width: even(shown.width * factor), height: even(shown.height * factor) };
}

/** The filter that scales the picture, or null when the picture keeps its size. */
function scaleFilter(video: VideoFacts | null, half: boolean): string | null {
  if (video === null) {
    // A file whose facts ffmpeg alone knows: the same rules, as expressions on the frames.
    const share = `min(1,${MEDIA_LIMITS.side}/max(iw,ih))`;
    const divisor = half ? 4 : 2;
    return `scale=w='trunc(${share}*iw/${divisor})*2':h='trunc(${share}*ih/${divisor})*2'`;
  }
  const target = convertedSize({ width: video.width, height: video.height }, half);
  return target.width === video.width && target.height === video.height
    ? null
    : `scale=${target.width}:${target.height}:flags=lanczos`;
}

/** The filters that map HDR to standard range (ITU-R BT.709) in linear light; the stream is tagged as BT.709 either way. */
function toneMapFilters(tools: FfmpegMediaSupport): string[] {
  if (!tools.filters.zscale || !tools.filters.tonemap) {
    // Without them the colors come out washed; the matrix is at least converted to BT.709. The
    // frames are tagged as BT.709 too: newer ffmpeg encoders take the tags from the frames, not
    // from the output options, and would keep the source's HDR tags on a picture that is not HDR.
    return [
      'scale=out_color_matrix=bt709:out_range=tv',
      'setparams=colorspace=bt709:color_primaries=bt709:color_trc=bt709:range=tv',
    ];
  }
  return [
    'zscale=t=linear:npl=100',
    'format=gbrpf32le',
    'zscale=p=bt709',
    'tonemap=tonemap=hable:desat=0',
    'zscale=t=bt709:m=bt709:r=tv',
  ];
}

/** The bitrate an encoder without a quality setting gets, bits a second. */
function bitrateFor(video: VideoFacts | null, fps: number, options: ConvertOptions): number {
  if (video === null) return 8_000_000;
  const size = convertedSize({ width: video.width, height: video.height }, options.size === 'half');
  return Math.round(size.width * size.height * fps * BITS_PER_PIXEL[options.quality]);
}

/** The arguments of the encoder `encoder` at the quality asked for. */
function encoderArgs(
  encoder: ConversionEncoder,
  options: ConvertOptions,
  gop: string[],
  bitrate: number,
): string[] {
  const crf = String(CRF[options.quality]);
  switch (encoder) {
    case 'libx264':
      return [
        ...['-c:v', 'libx264', '-preset', X264_PRESET[options.quality], '-crf', crf],
        ...['-profile:v', 'high', '-bf', '2', ...gop, '-sc_threshold', '0'],
      ];
    case 'h264_nvenc':
      return [
        ...['-c:v', 'h264_nvenc', '-preset', 'p5', '-rc', 'vbr', '-cq', crf, '-b:v', '0'],
        ...['-profile:v', 'high', '-bf', '2', ...gop],
      ];
    case 'h264_qsv':
      return [
        ...['-c:v', 'h264_qsv', '-preset', 'medium', '-global_quality', crf],
        ...['-profile:v', 'high', ...gop],
      ];
    case 'h264_amf':
      return [
        ...['-c:v', 'h264_amf', '-quality', 'quality', '-rc', 'cqp', '-qp_i', crf, '-qp_p', crf],
        ...['-profile:v', 'high', ...gop],
      ];
    case 'h264_videotoolbox':
      return [
        ...['-c:v', 'h264_videotoolbox', '-b:v', String(bitrate), '-profile:v', 'high', ...gop],
      ];
    case 'libopenh264':
      return ['-c:v', 'libopenh264', '-b:v', String(bitrate), ...gop];
  }
}

/**
 * The sound tracks of the output: ffmpeg's `-map` options, and a filter graph when they are mixed.
 * `first`: the input's earliest time, seconds, when the copy keeps the original's times.
 */
function soundArgs(
  facts: MediaFacts,
  sounds: SoundChoice,
  tools: FfmpegMediaSupport,
  first: number | null = null,
): { maps: string[]; graph: string[]; any: boolean; mono: number[]; held: SoundChoice } {
  const count = Math.min(facts.sounds.length, MEDIA_LIMITS.soundTracks);
  const picked = sounds.tracks.filter((track) => track < count);
  if (picked.length === 0)
    return { maps: [], graph: [], any: false, mono: [], held: { tracks: [], mix: false } };
  if (sounds.mix && tools.filters.amix && picked.length > 1) {
    // With the input's times kept, amix puts a track that starts later up to its codec's delay
    // early (ffmpeg 6.1, seen on inputs that start after 0); padding every track with silence from
    // the input's earliest time, no later than any track's start, lines them up. first_pts counts
    // samples at the rate going in: one counted at another rate cuts a track away and stalls the
    // mix, so it follows the 48 kHz resample (https://ffmpeg.org/ffmpeg-resampler.html).
    const padded = first === null ? '' : `,aresample=first_pts=${Math.round(first * 48_000)}`;
    const inputs = picked.map(
      (track) => `[0:a:${track}]aresample=48000${padded},aformat=channel_layouts=stereo[s${track}]`,
    );
    const joined = picked.map((track) => `[s${track}]`).join('');
    const graph = `${inputs.join(';')};${joined}amix=inputs=${picked.length}:normalize=0[mixed]`;
    return {
      maps: ['-map', '[mixed]'],
      graph: ['-filter_complex', graph],
      any: true,
      mono: [],
      // One stream holds the mix.
      held: { tracks: [0], mix: false },
    };
  }
  // Each picked track as its own stream (a mixed choice of one track is that track).
  return {
    maps: picked.flatMap((track) => ['-map', `0:a:${track}`]),
    graph: [],
    any: true,
    mono: monoOf(facts, picked),
    // The streams of the output are numbered from 0 whatever the tracks of the input were.
    held: { tracks: numbersBelow(picked.length), mix: false },
  };
}

function numbersBelow(count: number): number[] {
  return Array.from({ length: count }, (_, index) => index);
}

/** A sound-only conversion keeps every track when none were picked. */
function soundOnlyChoice(sounds: SoundChoice): SoundChoice {
  return sounds.tracks.length === 0
    ? { tracks: numbersBelow(MEDIA_LIMITS.soundTracks), mix: false }
    : sounds;
}

/**
 * The sound the file a conversion writes really holds, in that file's own numbering: the kept
 * tracks renumbered from 0, one stream for a mix, and what the build without `amix` falls back to.
 */
export function convertedSounds(request: ConvertRequest): SoundChoice {
  const { facts, options, tools } = request;
  const chosen = convertedKind(facts) === 'm4a' ? soundOnlyChoice(options.sounds) : options.sounds;
  return soundArgs(facts, chosen, tools).held;
}

/** Which output streams (by their place) are made of a mono track: they take a lower bitrate. */
function monoOf(facts: MediaFacts, tracks: readonly number[]): number[] {
  return tracks.flatMap((track, place) => (facts.sounds[track]?.channels === 1 ? [place] : []));
}

/** The sound of the output: AAC at 48 kHz, 192 kb/s for stereo and 96 kb/s for a mono track (one channel needs half). */
function audioEncode(mono: readonly number[]): string[] {
  return [
    ...['-c:a', 'aac', '-b:a', '192k', '-ar', '48000'],
    ...mono.flatMap((place) => [`-b:a:${place}`, '96k']),
  ];
}
const MP4_OUTPUT = ['-movflags', '+faststart', '-map_metadata', '-1'];

/** What converting `facts` writes. */
export function convertedKind(facts: MediaFacts): ConvertedKind {
  if (facts.kind === 'image' && facts.image !== null && !facts.image.sequence) return 'png';
  if (
    facts.kind === 'audio' ||
    (facts.kind !== 'other' && facts.kind !== 'image' && facts.video === null)
  ) {
    return 'm4a';
  }
  return 'mp4';
}

/**
 * The input option. Only the `file` protocol is allowed: a crafted playlist or concat list inside
 * a file that merely looks like media must not make ffmpeg open other paths, `pipe:` or a
 * network address (the probe does the same).
 */
function inputArguments(request: ConvertRequest): string[] {
  const demuxer = demuxerOf(request.facts);
  return [
    ...(keptClock(request.facts, request.start) === null ? [] : ['-copyts']),
    '-protocol_whitelist',
    'file',
    ...(demuxer === null ? [] : ['-f', demuxer]),
    '-i',
    request.input,
  ];
}

/** The containers whose writer `parseLengthStart` reads. */
const MATROSKA: ReadonlySet<string> = new Set(['webm', 'matroska', 'mka']);

/** The containers whose times this application reads as they are, so that a copy keeps them. */
const OWN_CLOCK: ReadonlySet<string> = new Set([
  'mp4',
  'm4v',
  'mov',
  'm4a',
  'webm',
  'matroska',
  'mka',
]);

/**
 * The seconds taken off a copy that keeps the original's times (`-copyts`); null when it does not:
 * a start of 0 or none read. Without `-copyts` ffmpeg moves the earliest time to 0 before the
 * encoder puts the first picture on a frame of its rate, up to a frame off the sound
 * (https://ffmpeg.org/ffmpeg.html#Advanced-options); a later start is taken off after the encoders.
 */
function keptClock(facts: MediaFacts, start: number | null | undefined): { shift: number } | null {
  if (!hasOwnClock(facts) || start === null || start === undefined || start === 0) return null;
  return { shift: Math.max(0, start) };
}

/**
 * How long the copy of `facts` is, ms; null when not known. Unless its writer says (`lengthFrom`),
 * a length no longer than the start was not counted from 0: an MP4 of fragments without an edit
 * list plays only as long as its samples.
 */
export function copyLengthMs(
  facts: MediaFacts,
  start: number | null | undefined,
  lengthFrom: LengthStart | null = null,
): number | null {
  if (facts.durationMs === null) return null;
  if (lengthFrom === 'start' && MATROSKA.has(facts.container)) return facts.durationMs;
  const less = facts.durationMs - (keptClock(facts, start)?.shift ?? 0) * 1000;
  return less > 0 ? less : facts.durationMs;
}

function shiftArguments(request: ConvertRequest): string[] {
  const shift = keptClock(request.facts, request.start)?.shift ?? 0;
  return shift > 0 ? ['-output_ts_offset', String(-shift)] : [];
}

/** Seconds; null when the copy does not keep the original's times. */
function keptStart(request: ConvertRequest): number | null {
  return keptClock(request.facts, request.start) === null ? null : (request.start ?? null);
}

export function hasOwnClock(facts: MediaFacts): boolean {
  return OWN_CLOCK.has(facts.container);
}

/**
 * The ffmpeg demuxer to read the file with, for a file only ffmpeg recognised (`other`): the one
 * it was recognised as, so that ffmpeg does not choose again, and never reads a file that looks
 * like media as a playlist. Files the application reads itself are left to ffmpeg's detection,
 * since the names this application gives their containers (`m4v`, `heif`...) are not all names of
 * demuxers.
 */
export function demuxerOf(facts: MediaFacts): string | null {
  if (facts.kind !== 'other') return null;
  const name = facts.container === 'mpegps' ? 'mpeg' : facts.container;
  return /^[a-z0-9_]+$/.test(name) ? name : null;
}

function soundPlan(request: ConvertRequest): string[] {
  const { facts, options, tools } = request;
  const sound = soundArgs(facts, soundOnlyChoice(options.sounds), tools, keptStart(request));
  const downmix = facts.sounds.some((track) => (track.channels ?? 0) > 2);
  return [
    ...['-hide_banner', '-loglevel', 'error', '-nostats', '-progress', 'pipe:1', '-y'],
    ...inputArguments(request),
    ...['-vn', ...sound.graph, ...sound.maps],
    ...audioEncode(sound.mono),
    ...(downmix ? ['-ac', '2'] : []),
    ...shiftArguments(request),
    ...['-movflags', '+faststart', '-map_metadata', '-1', request.output],
  ];
}

/** The factor that brings a picture of `width` × `height` into the limits of pictures, never above 1. */
export function pictureFit(width: number, height: number): number {
  return Math.min(
    1,
    IMAGE_LIMITS.side / Math.max(width, height),
    Math.sqrt(IMAGE_LIMITS.pixels / (width * height)),
  );
}

function picturePlan(request: ConvertRequest): string[] {
  const { facts, tools } = request;
  const image = facts.image!;
  const filters: string[] = [];
  const fit = pictureFit(image.width, image.height);
  if (fit < 1) {
    filters.push(
      `scale=${Math.floor(image.width * fit)}:${Math.floor(image.height * fit)}:flags=lanczos`,
    );
  }
  const primaries = image.colour?.primaries ?? null;
  if (primaries !== null && primaries !== 1 && primaries !== 2 && tools.filters.zscale) {
    // Display P3 and the like to sRGB.
    filters.push(
      'zscale=t=linear:npl=100',
      'zscale=p=bt709',
      'zscale=t=iec61966-2-1:m=bt709:r=full',
    );
  }
  filters.push('format=rgb24');
  return [
    ...['-hide_banner', '-loglevel', 'error', '-nostats', '-progress', 'pipe:1', '-y'],
    ...inputArguments(request),
    ...['-frames:v', '1', '-vf', filters.join(',')],
    ...['-c:v', 'png', '-map_metadata', '-1', request.output],
  ];
}

/**
 * The constant frame rate a video copy is made at, its pictures put on its frames by their times
 * (the `fps` filter); null when the source's rate is constant and within the limit.
 */
function constantRateOf(facts: MediaFacts): { value: number; fraction: string } | null {
  const rates = facts.video?.frameRate ?? null;
  return rates !== null && (rates.variable || rates.average > MEDIA_LIMITS.fps)
    ? constantFrameRate(rates.average)
    : null;
}

/**
 * Added to the options a copy is recorded under, so that a copy written without it is not found:
 * `|clock` when it keeps the original's times, `|frames` when a changing rate is made constant.
 */
export function copyMark(facts: MediaFacts, start: number | null | undefined): string {
  if (keptClock(facts, start) !== null) return '|clock';
  const changing = facts.video?.frameRate?.variable === true;
  return convertedKind(facts) === 'mp4' && changing ? '|frames' : '';
}

/** The conversion of `request.facts` with ffmpeg (see the module's notes). */
export function convertArguments(request: ConvertRequest): string[] {
  const { facts, options, tools } = request;
  const kind = convertedKind(facts);
  if (kind === 'png') return picturePlan(request);
  if (kind === 'm4a') return soundPlan(request);
  const video = facts.video;
  const halved = options.size === 'half';
  const rates = video?.frameRate ?? null;
  const constant = constantRateOf(facts);
  const filtered =
    constant !== null && (rates?.variable === true || keptClock(facts, request.start) !== null);
  const filters: string[] = [];
  if (video?.progressive === false) {
    filters.push(tools.filters.bwdif ? 'bwdif=mode=send_frame' : 'yadif=mode=0');
  }
  // `-fps_mode cfr` puts a changing rate's pictures up to a frame off their times, and fills the
  // time from 0 to a kept first picture (packages/server/test/convert-timing.test.ts).
  if (filtered) {
    // `fps` drops a last picture it rounds onto the frame the video ends on, unless a clone ends
    // the video later (ffmpeg 6.1; https://ffmpeg.org/ffmpeg-filters.html#tpad).
    if (rates?.variable === true) {
      filters.push(`tpad=stop_mode=clone:stop_duration=${1 / constant.value}`);
    }
    filters.push(`fps=${constant.fraction}`);
  }
  const scale = scaleFilter(video, halved);
  if (scale !== null) filters.push(scale);
  const hdr = video !== null && isHdrVideo(video);
  if (hdr) filters.push(...toneMapFilters(tools));
  filters.push('format=yuv420p');
  const fps = constant?.value ?? rates?.average ?? 30;
  const gop =
    rates === null
      ? ['-force_key_frames', 'expr:if(isnan(prev_forced_t),1,gte(t-prev_forced_t,1))']
      : [
          '-g',
          String(Math.max(1, Math.round(fps))),
          '-keyint_min',
          String(Math.max(1, Math.round(fps))),
        ];

  const sound = soundArgs(facts, options.sounds, tools, keptStart(request));
  const downmix = facts.sounds.some((track) => (track.channels ?? 0) > 2);
  return [
    ...['-hide_banner', '-loglevel', 'error', '-nostats', '-progress', 'pipe:1', '-y'],
    ...inputArguments(request),
    ...[...sound.graph, '-map', '0:v:0', ...sound.maps],
    ...(constant === null || filtered
      ? [hasFpsMode(request.version) ? '-fps_mode' : '-vsync', 'passthrough']
      : [hasFpsMode(request.version) ? '-fps_mode' : '-vsync', 'cfr', '-r', constant.fraction]),
    ...['-vf', filters.join(',')],
    ...['-pix_fmt', 'yuv420p'],
    ...(hdr ? ['-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709'] : []),
    ...encoderArgs(request.encoder, options, gop, bitrateFor(video, fps, options)),
    ...(sound.any ? [...audioEncode(sound.mono), ...(downmix ? ['-ac', '2'] : [])] : ['-an']),
    ...shiftArguments(request),
    ...MP4_OUTPUT,
    request.output,
  ];
}
