/**
 * Reading a file with the user's ffmpeg when the application's own reader cannot (it fails on a
 * detail it does not know, or does not know the format). `ffmpeg -hide_banner -i <file>` prints
 * what it finds (the format, the length, each stream) and then complains that it has no output;
 * the exit code says nothing, the text does. A file counts as read when ffmpeg finds a picture or
 * a sound stream and a length.
 *
 * What a file ffmpeg reads is then converted like any other format the application does not read
 * itself: only conversion has to understand it, and ffmpeg does.
 */

import type { FfmpegInfo, MediaFacts, SoundFacts } from '@ord/core';
import { withoutPaths } from './encoder.ts';
import { runProgram } from './detect.ts';
import type { RunProgram } from './detect.ts';

/** How long ffmpeg may take to look at a file, ms (reading a header is quick; a stuck disk is not waited for). */
const PROBE_TIMEOUT_MS = 30_000;

/** What ffmpeg found in a file it reads. */
export interface FfmpegRead {
  /** The first name ffmpeg gives the format (`mov`, `avi`, `matroska`). */
  format: string;
  durationMs: number;
  hasVideo: boolean;
  /** The sound streams, in order. */
  sounds: readonly { codec: string; channels: number | null; sampleRate: number | null }[];
}

/** ffmpeg's answer for a file: what it read, or why it could not (a short line of its own). */
export type FfmpegProbe =
  { readable: true; read: FfmpegRead } | { readable: false; reason: string; started: boolean };

const CHANNELS: Readonly<Record<string, number>> = { mono: 1, stereo: 2, '5.1': 6, '7.1': 8 };

function channelsOf(text: string): number | null {
  const named = /,\s*(mono|stereo|5\.1|7\.1)(?:\(|,|\s|$)/.exec(text);
  if (named !== null) return CHANNELS[named[1]!] ?? null;
  const counted = /,\s*(\d+) channels/.exec(text);
  return counted === null ? null : Number(counted[1]);
}

/** What ffmpeg's output says of the file, or the reason it gives for not reading it. */
export function parseProbe(output: string, file: string): FfmpegProbe {
  const lines = output.split(/\r?\n/);
  const input = /^Input #0, (.+?), (?:from|to) /.exec(
    lines.find((line) => line.startsWith('Input #0')) ?? '',
  );
  const duration = /^\s*Duration: (\d+):(\d+):(\d+(?:\.\d+)?)/.exec(
    lines.find((line) => /^\s*Duration:/.test(line)) ?? '',
  );
  let hasVideo = false;
  const sounds: FfmpegRead['sounds'][number][] = [];
  for (const line of lines) {
    const stream = /^\s*Stream #0:\d+(?:\[[^\]]*\])?(?:\([^)]*\))?: (Video|Audio): (\S+)(.*)$/.exec(
      line,
    );
    if (stream === null) continue;
    if (stream[1] === 'Video') {
      // A cover picture of a sound file is not a video.
      if (!/\(attached pic\)/.test(line)) hasVideo = true;
    } else {
      sounds.push({
        codec: stream[2]!.replace(/,$/, ''),
        channels: channelsOf(stream[3] ?? ''),
        sampleRate: Number(/(\d+) Hz/.exec(stream[3] ?? '')?.[1]) || null,
      });
    }
  }
  if (input !== null && duration !== null && (hasVideo || sounds.length > 0)) {
    const durationMs = Math.round(
      (Number(duration[1]) * 3600 + Number(duration[2]) * 60 + Number(duration[3])) * 1000,
    );
    if (durationMs > 0) {
      return {
        readable: true,
        read: {
          format: input[1]!.split(',')[0]!.trim().toLowerCase(),
          durationMs,
          hasVideo,
          sounds,
        },
      };
    }
  }
  // The reason is the last line ffmpeg printed about the file (`<file>: Invalid data found ...`).
  const reasons = lines
    .map((line) => line.trim())
    .filter((line) => line !== '' && !line.startsWith('At least one output'));
  const last = reasons.at(-1) ?? 'It found nothing it can read in it.';
  const reason = withoutPaths(last, [file]).replace(/^<path>:\s*/, '');
  return { readable: false, reason, started: true };
}

/** Asks `ffmpeg` to read `file`. */
export async function probeWithFfmpeg(
  ffmpeg: FfmpegInfo,
  file: string,
  run: RunProgram = runProgram,
): Promise<FfmpegProbe> {
  if (!ffmpeg.found || ffmpeg.path === null) {
    return { readable: false, reason: 'There is no ffmpeg.', started: false };
  }
  try {
    const { code, stderr } = await run(ffmpeg.path, ['-hide_banner', '-nostdin', '-i', file], {
      timeoutMs: PROBE_TIMEOUT_MS,
    });
    if (code === null)
      return { readable: false, reason: 'It took too long to read.', started: true };
    return parseProbe(stderr, file);
  } catch {
    return { readable: false, reason: 'ffmpeg could not be started.', started: false };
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
  return {
    // With a picture it is converted like the formats only recognised by their first bytes; one
    // that is only sound is converted to a sound file.
    kind: read.hasVideo ? 'other' : 'audio',
    container: read.format,
    fragmented: false,
    durationMs: read.durationMs,
    video: null,
    // ffmpeg picks the sound tracks of an `other` file by itself.
    sounds: read.hasVideo ? [] : sounds,
    image: null,
    problem: null,
  };
}
