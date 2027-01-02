// Reading a file with the user's ffmpeg when the application's own reader cannot. ffmpeg's exit
// code says nothing here: it always complains that it has no output, so its text is read.

import path from 'node:path';
import type { FfmpegInfo, MediaFacts, SoundFacts } from '@ord/core';
import { withoutPaths } from './encoder.ts';
import { runProgram } from './detect.ts';
import type { RunProgram } from './detect.ts';

/**
 * How long ffmpeg may take to look at a file, ms. Reading a header takes well under a second; the
 * time allowed is for a first run held up by a virus scan or a slow disk, and it is short because
 * a folder of files that are not media is looked at one after another.
 */
const PROBE_TIMEOUT_MS = 10_000;

/** A picture of ffmpeg's: it reads a still image as a video stream of one frame. */
export interface FfmpegPicture {
  codec: string;
  width: number;
  height: number;
}

export interface FfmpegRead {
  /** The first name ffmpeg gives the format (`mov`, `avi`, `matroska`). */
  format: string;
  /** Null when the file does not say (`Duration: N/A`, as a still picture does not). */
  durationMs: number | null;
  hasVideo: boolean;
  /** Set when the file is a single still picture (a stream of one frame and no sound); it is converted to a PNG. */
  picture: FfmpegPicture | null;
  /** The sound streams, numbered as `-map 0:a:<n>` numbers them. */
  sounds: readonly { codec: string; channels: number | null; sampleRate: number | null }[];
}

export type FfmpegProbe =
  | { readable: true; read: FfmpegRead }
  | {
      readable: false;
      reason: string;
      started: boolean;
      /**
       * What ffmpeg found when it found streams but nothing the application can convert (a format
       * and its codecs, such as `mpegts, h264`); null when it found no stream.
       */
      streams: string | null;
    };

const CHANNELS: Readonly<Record<string, number>> = { mono: 1, stereo: 2, '5.1': 6, '7.1': 8 };

function channelsOf(text: string): number | null {
  const named = /,\s*(mono|stereo|5\.1|7\.1)(?:\(|,|\s|$)/.exec(text);
  if (named !== null) return CHANNELS[named[1]!] ?? null;
  const counted = /,\s*(\d+) channels/.exec(text);
  return counted === null ? null : Number(counted[1]);
}

/** The length of one frame of the video stream in `line`, ms; null when it does not say. */
function framePeriodMs(line: string): number | null {
  const rate = /,\s*(\d+(?:\.\d+)?)\s*(?:fps|tbr)\b/.exec(line);
  const perSecond = rate === null ? 0 : Number(rate[1]);
  return perSecond > 0 ? 1000 / perSecond : null;
}

/** Codecs that only ever hold pictures (a video in them is a sequence of stills, not a film). */
const STILL_CODECS: ReadonlySet<string> = new Set([
  'png',
  'apng',
  'bmp',
  'tiff',
  'webp',
  'gif',
  'jpeg2000',
  'jpegls',
  'jpegxl',
  'ppm',
  'pgm',
  'pgmyuv',
  'pbm',
  'pam',
  'sgi',
  'targa',
  'psd',
  'dds',
  'xbm',
  'xpm',
  'xwd',
  'pcx',
  'qoi',
  'exr',
  'hdr',
  'sunrast',
  'svg',
  'heif',
]);

/**
 * Whether the input is a picture and not a raw video stream that prints no length either: the
 * demuxer is the image one (`image2`, `png_pipe`, ...) or the codec is one only pictures use. A raw
 * `.h264` or `.m2v` stream has neither.
 */
function looksLikePicture(demuxer: string, codec: string): boolean {
  const names = demuxer.split(',').map((name) => name.trim().toLowerCase());
  return (
    names.some((name) => name === 'image2' || name === 'image2pipe' || name.endsWith('_pipe')) ||
    STILL_CODECS.has(codec.toLowerCase())
  );
}

/**
 * Anything else is refused, which keeps out the demuxers that read other files or addresses named
 * inside the file (playlists, concat lists, scripts) and those nobody has checked. The name is the
 * first one ffmpeg prints; the still picture demuxers `*_pipe` are allowed by their suffix.
 */
const ALLOWED_FORMATS: ReadonlySet<string> = new Set([
  ...['mov', 'matroska', 'webm', 'avi', 'mpeg', 'mpegps', 'mpegts', 'ogg', 'flv', 'asf', 'nut'],
  ...['ivf', 'mxf', 'rm', 'swf', 'gif', 'caf', 'aiff', 'au', 'w64', 'voc', 'wtv', 'gxf'],
  ...[
    'wav',
    'mp3',
    'flac',
    'aac',
    'ac3',
    'eac3',
    'dts',
    'truehd',
    'mlp',
    'amr',
    'ape',
    'tta',
    'wv',
    'mpc',
    'dsf',
  ],
  // Raw video streams (these are read, then refused for having no length).
  ...['h264', 'hevc', 'mpegvideo', 'obu', 'm4v', 'vc1', 'avs2', 'avs3'],
  ...['image2', 'image2pipe', 'apng'],
]);

function isAllowedFormat(format: string): boolean {
  return ALLOWED_FORMATS.has(format) || format.endsWith('_pipe');
}

/**
 * What ffmpeg's output says of the file, or the reason it gives for not reading it. `demuxer` is
 * the one the file was read with when the application recognised its format, null when ffmpeg chose.
 */
export function parseProbe(
  output: string,
  file: string,
  demuxer: string | null = null,
): FfmpegProbe {
  const lines = output.split(/\r?\n/);
  const input = /^Input #0, (.+?), (?:from|to) /.exec(
    lines.find((line) => line.startsWith('Input #0')) ?? '',
  );
  const duration = /^\s*Duration: (\d+):(\d+):(\d+(?:\.\d+)?)/.exec(
    lines.find((line) => /^\s*Duration:/.test(line)) ?? '',
  );
  let hasVideo = false;
  const videos: { codec: string; line: string }[] = [];
  const soundAt = new Map<number, FfmpegRead['sounds'][number]>();
  for (const line of lines) {
    const stream =
      /^\s*Stream #0:(\d+)(?:\[[^\]]*\])?(?:\([^)]*\))?: (Video|Audio): (\S+)(.*)$/.exec(line);
    if (stream === null) continue;
    if (stream[2] === 'Video') {
      // A cover picture of a sound file is not a video.
      if (!/\(attached pic\)/.test(line)) {
        hasVideo = true;
        videos.push({ codec: stream[3]!.replace(/,$/, ''), line });
      }
    } else {
      soundAt.set(Number(stream[1]), {
        codec: stream[3]!.replace(/,$/, ''),
        channels: channelsOf(stream[4] ?? ''),
        sampleRate: Number(/(?<!\d)(\d+) Hz/.exec(stream[4] ?? '')?.[1]) || null,
      });
    }
  }
  // The streams of a transport stream are listed program by program: one that two programs share
  // is listed twice, and one can come before another with a lower number.
  const sounds = [...soundAt.keys()].sort((a, b) => a - b).map((at) => soundAt.get(at)!);
  if (input !== null && !isAllowedFormat(input[1]!.split(',')[0]!.trim().toLowerCase())) {
    return {
      readable: false,
      reason: 'It is not a kind of media file the application converts.',
      started: true,
      streams: null,
    };
  }
  if (input !== null && (hasVideo || sounds.length > 0)) {
    const format = input[1]!.split(',')[0]!.trim().toLowerCase();
    const durationMs =
      duration === null
        ? null
        : Math.round(
            (Number(duration[1]) * 3600 + Number(duration[2]) * 60 + Number(duration[3])) * 1000,
          );
    // A still picture is a video of one frame: no length, none, or a single frame's.
    const only = videos[0];
    const size = only === undefined ? null : /,\s*(\d{1,5})x(\d{1,5})(?=[\s,[]|$)/.exec(only.line);
    if (
      demuxer === null &&
      only !== undefined &&
      videos.length === 1 &&
      sounds.length === 0 &&
      size !== null &&
      looksLikePicture(input[1]!, only.codec)
    ) {
      const frame = framePeriodMs(only.line);
      if (
        durationMs === null ||
        durationMs === 0 ||
        (frame !== null && durationMs <= frame * 1.5)
      ) {
        return {
          readable: true,
          read: {
            format,
            durationMs: null,
            hasVideo: true,
            picture: { codec: only.codec, width: Number(size[1]), height: Number(size[2]) },
            sounds: [],
          },
        };
      }
    }
    const hasLength = durationMs !== null && durationMs > 0;
    if (hasLength || demuxer !== null) {
      return {
        readable: true,
        read: {
          format,
          durationMs: hasLength ? durationMs : null,
          hasVideo,
          picture: null,
          sounds,
        },
      };
    }
    // Streams without a length that are not one picture: not damaged, but not something to convert.
    const codecs = [...videos.map((video) => video.codec), ...sounds.map((sound) => sound.codec)];
    return {
      readable: false,
      reason: 'It has no length.',
      started: true,
      streams: `${format}, ${codecs.join(', ')}`,
    };
  }
  // The reason is the last line ffmpeg printed about the file (`<file>: Invalid data found ...`).
  const reasons = lines
    .map((line) => line.trim())
    .filter((line) => line !== '' && !line.startsWith('At least one output'));
  const last = reasons.at(-1) ?? 'It found nothing it can read in it.';
  const reason = withoutPaths(last, [file]).replace(/^<path>:\s*/, '');
  return { readable: false, reason, started: true, streams: null };
}

/**
 * Only the `file` protocol is allowed, so that a crafted playlist inside the file cannot make
 * ffmpeg open `pipe:`, a network address or `subfile:`. The path is made absolute, so that a name
 * starting with `-` is never read as an option or as standard input.
 */
export function probeArguments(file: string, demuxer: string | null = null): string[] {
  return [
    ...['-hide_banner', '-nostdin', '-protocol_whitelist', 'file'],
    ...(demuxer === null ? [] : ['-f', demuxer]),
    ...['-i', path.resolve(file)],
  ];
}

/** Asks `ffmpeg` to read `file`, as the format of `demuxer` or, with null, as whatever ffmpeg takes it for. */
export async function probeWithFfmpeg(
  ffmpeg: FfmpegInfo,
  file: string,
  run: RunProgram = runProgram,
  demuxer: string | null = null,
): Promise<FfmpegProbe> {
  if (!ffmpeg.found || ffmpeg.path === null) {
    return { readable: false, reason: 'There is no ffmpeg.', started: false, streams: null };
  }
  try {
    const { code, stderr } = await run(ffmpeg.path, probeArguments(file, demuxer), {
      timeoutMs: PROBE_TIMEOUT_MS,
    });
    if (code === null) {
      return { readable: false, reason: 'It took too long to read.', started: true, streams: null };
    }
    return parseProbe(stderr, file, demuxer);
  } catch {
    return {
      readable: false,
      reason: 'ffmpeg could not be started.',
      started: false,
      streams: null,
    };
  }
}

/**
 * The lines of ffmpeg's `-i` output before the chapters and streams, and the index of the input's
 * length line among them (-1 when there is none).
 */
function headOf(output: string): { head: string[]; length: number } {
  // A file name or a metadata key may hold a line break and a line made up like the length. ffmpeg
  // prints both before its own length line, which the chapters and streams follow
  // (https://github.com/FFmpeg/FFmpeg/blob/master/libavformat/dump.c).
  const length = /^ {2}Duration: (?:N\/A|\d+:\d\d:\d\d(?:\.\d+)?),/;
  const lines = output.split(/\r?\n/);
  const after = lines.findIndex((text) => /^\s*(?:Chapters:|Stream #)/.test(text));
  const head = after === -1 ? lines : lines.slice(0, after);
  return { head, length: head.findLastIndex((text) => length.test(text)) };
}

/**
 * The earliest time of the input that ffmpeg's `-i` prints (`Duration: ..., start: -0.021000`),
 * seconds: the earliest time of any of its streams, before 0 when a codec's delay is. Null when it
 * prints none.
 */
export function parseStart(output: string): number | null {
  const { head, length } = headOf(output);
  const start = /,\s*start:\s*(-?\d+(?:\.\d+)?)/.exec(head[length] ?? '');
  return start === null ? null : Number(start[1]);
}

/** Where the length a file says it has is counted from: 0, or its earliest time. */
export type LengthStart = 'zero' | 'start';

/**
 * Where the length ffmpeg's `-i` prints of a Matroska or WebM file is counted from, by the program
 * that wrote it: its `MuxingApp`, which ffmpeg prints as `encoder`
 * (https://github.com/FFmpeg/FFmpeg/blob/master/libavformat/matroskadec.c). ffmpeg counts from 0,
 * mkvmerge (libebml and libmatroska) from the first picture or sound. Null for another program, or
 * none named.
 */
export function parseLengthStart(output: string): LengthStart | null {
  const { head, length } = headOf(output);
  const encoder = head
    .slice(0, Math.max(0, length))
    .findLast((text) => /^ {4}encoder\s*: /i.test(text))
    ?.replace(/^ {4}encoder\s*: /i, '');
  if (encoder === undefined) return null;
  if (/^Lavf/.test(encoder)) return 'zero';
  return /^libebml\b|mkvmerge/i.test(encoder) ? 'start' : null;
}

/** What ffmpeg reads of a file's times (see `parseStart` and `parseLengthStart`). */
export interface FileClock {
  readonly start: number | null;
  readonly lengthFrom: LengthStart | null;
}

const UNKNOWN_CLOCK: FileClock = { start: null, lengthFrom: null };

/**
 * The times of `file` as ffmpeg reads them (see `FileClock`); unknown when it cannot tell, also
 * when `signal` is aborted, which stops ffmpeg.
 */
export async function clockWithFfmpeg(
  ffmpeg: FfmpegInfo,
  file: string,
  run: RunProgram = runProgram,
  signal?: AbortSignal,
): Promise<FileClock> {
  if (!ffmpeg.found || ffmpeg.path === null) return UNKNOWN_CLOCK;
  try {
    const { code, stderr } = await run(ffmpeg.path, probeArguments(file), {
      timeoutMs: PROBE_TIMEOUT_MS,
      ...(signal === undefined ? {} : { signal }),
    });
    return code === null
      ? UNKNOWN_CLOCK
      : { start: parseStart(stderr), lengthFrom: parseLengthStart(stderr) };
  } catch {
    return UNKNOWN_CLOCK;
  }
}

/** The facts of a file ffmpeg read, as the application's judgement takes them (the file is converted, never read as it is). */
export function factsFromRead(read: FfmpegRead): MediaFacts {
  const sounds: SoundFacts[] = read.sounds.map((sound, index) => ({
    index,
    codec: 'other',
    codecId: sound.codec,
    codecName: sound.codec,
    direct: false,
    channels: sound.channels,
    sampleRate: sound.sampleRate,
    bitDepth: null,
    name: null,
    language: null,
    encrypted: false,
  }));
  if (read.picture !== null) {
    // A single picture is converted to a PNG like the pictures the application does not read itself.
    return {
      kind: 'image',
      container: read.format,
      fragmented: false,
      durationMs: null,
      video: null,
      sounds: [],
      image: {
        format: read.picture.codec,
        width: read.picture.width,
        height: read.picture.height,
        frames: 1,
        sequence: false,
        colour: null,
      },
      problem: null,
    };
  }
  return {
    // With a picture it is converted like the formats only recognised by their first bytes; one
    // that is only sound is converted to a sound file.
    kind: read.hasVideo ? 'other' : 'audio',
    container: read.format,
    fragmented: false,
    durationMs: read.durationMs,
    video: null,
    sounds,
    image: null,
    problem: null,
  };
}
