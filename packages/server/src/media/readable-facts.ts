/**
 * What to do with a file the application's own reader cannot make sense of (it fails on a detail
 * it does not know, or does not know the format): the user's ffmpeg is asked before the file is
 * refused, since a file that plays elsewhere is far more often unusual than damaged.
 *
 * - ffmpeg reads it: its facts stand in, and the file is converted like any format the application
 *   does not read itself.
 * - ffmpeg cannot read it either: the file may be damaged or incomplete, and says why.
 * - there is no ffmpeg: nothing is known; the file may be fine, and the user is told how to find out.
 */

import type { FfmpegInfo, MediaFacts } from '@ord/core';
import { runProgram } from '../ffmpeg/detect.ts';
import type { RunProgram } from '../ffmpeg/detect.ts';
import { factsFromRead, probeWithFfmpeg } from '../ffmpeg/probe.ts';

/** Said for a file the application cannot read when there is no ffmpeg to ask. */
export const NO_FFMPEG_TO_READ =
  'This file cannot be read here (it may not be damaged). Install ffmpeg to try converting it.';

export interface ReadableFactsOptions {
  /** Where a failure of the application's own reader is noted, with its detail (the log). */
  warn?: (message: string) => void;
  /** For tests: runs ffmpeg. */
  run?: RunProgram;
}

/** Whether the application's own reader failed on `facts` (so that ffmpeg is asked). */
export function needsFfmpegRead(facts: MediaFacts): boolean {
  return facts.problem !== null || facts.kind === 'unknown';
}

/**
 * `facts` as they are when the application read the file; otherwise what ffmpeg read of it, or
 * `facts` with `problem` set to what is told the user.
 */
export async function readableFacts(
  facts: MediaFacts,
  file: string,
  ffmpeg: FfmpegInfo,
  options: ReadableFactsOptions = {},
): Promise<MediaFacts> {
  if (!needsFfmpegRead(facts)) return facts;
  const failure = `The reader of this application could not read ${file}: ${facts.problem ?? 'the format is not known'}.`;
  const probe = await probeWithFfmpeg(ffmpeg, file, options.run ?? runProgram);
  if (probe.readable) {
    options.warn?.(`${failure} ffmpeg reads it (${probe.read.format}), so it is converted.`);
    return factsFromRead(probe.read);
  }
  if (!ffmpeg.found) {
    options.warn?.(`${failure} There is no ffmpeg to try.`);
    return { ...facts, problem: NO_FFMPEG_TO_READ };
  }
  options.warn?.(`${failure} ffmpeg cannot read it either: ${probe.reason}`);
  return {
    ...facts,
    problem: `The file may be damaged or incomplete (ffmpeg says: ${probe.reason.replace(/[.\s]+$/, '')}).`,
  };
}
