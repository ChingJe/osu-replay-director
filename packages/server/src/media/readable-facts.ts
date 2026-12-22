/**
 * What to do with a file the application's own reader cannot make sense of (it fails on a detail,
 * does not know the format, or only recognises it, as an AVI): the user's ffmpeg is asked before
 * the file is refused, since a file that plays elsewhere is far more often unusual than damaged.
 *
 * - ffmpeg reads it: its facts stand in, and the file is converted.
 * - ffmpeg cannot read it either: a file the application recognised as media may be damaged or
 *   incomplete, and says why; a file it did not recognise is not a media file at all.
 * - ffmpeg finds streams but nothing it can convert (no length, not a single picture): the kind
 *   of file is not supported, which is not a damaged file.
 * - the file is clearly not media (text, archives, the application's own files): not asked.
 * - there is no ffmpeg: nothing is known; the user is told how to find out. A recognised format
 *   keeps its facts, whose judgement asks for ffmpeg.
 */

import path from 'node:path';
import { trimEndOf } from '@ord/core';
import type { FfmpegInfo, MediaFacts } from '@ord/core';
import { runProgram } from '../ffmpeg/detect.ts';
import type { RunProgram } from '../ffmpeg/detect.ts';
import { factsFromRead, probeWithFfmpeg } from '../ffmpeg/probe.ts';
import { demuxerOf } from './convert-args.ts';

/** Said for a file the application cannot read when there is no ffmpeg to ask. */
export const NO_FFMPEG_TO_READ =
  'This file cannot be read here (it may not be damaged). Install ffmpeg to try converting it.';

/** Said for a file that is not media, with ffmpeg's answer or without asking it. */
export const NOT_MEDIA = 'This is not a video, sound or picture file that can be read.';

/** Extensions of files that are not media: ffmpeg is not run on them, since it would only take time to say so. */
export const NOT_MEDIA_EXTENSIONS: ReadonlySet<string> = new Set([
  ...['.txt', '.md', '.json', '.xml', '.csv', '.log', '.ini', '.cfg', '.html', '.htm'],
  ...['.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx', '.rtf'],
  ...['.zip', '.rar', '.7z', '.tar', '.gz', '.bz2', '.xz'],
  ...['.exe', '.dll', '.msi', '.bat', '.cmd', '.sh', '.app', '.dmg', '.iso'],
  // The application's own files and the osu! ones.
  ...['.osr', '.osz', '.osk', '.olz', '.osu', '.osb', '.db'],
]);

export interface ReadableFactsOptions {
  /** Where a failure of the application's own reader is noted, with its detail (the log). */
  warn?: (message: string) => void;
  /** For tests: runs ffmpeg. */
  run?: RunProgram;
}

/** Whether the application's own reader failed on `facts` or only recognised the format (so that ffmpeg is asked). */
function needsFfmpegRead(facts: MediaFacts): boolean {
  return facts.problem !== null || facts.kind === 'unknown' || facts.kind === 'other';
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
  if (facts.kind === 'unknown' && NOT_MEDIA_EXTENSIONS.has(path.extname(file).toLowerCase())) {
    return { ...facts, problem: NOT_MEDIA };
  }
  const recognised = facts.kind === 'other';
  if (recognised && !ffmpeg.found) return facts;
  const failure = recognised
    ? `${file} is only recognised (${facts.container}).`
    : `The reader of this application could not read ${file}: ${facts.problem ?? 'the format is not known'}.`;
  const probe = await probeWithFfmpeg(ffmpeg, file, options.run ?? runProgram, demuxerOf(facts));
  if (probe.readable && recognised) {
    return { ...factsFromRead(probe.read), container: facts.container };
  }
  if (probe.readable) {
    options.warn?.(`${failure} ffmpeg reads it (${probe.read.format}), so it is converted.`);
    return factsFromRead(probe.read);
  }
  if (!ffmpeg.found) {
    options.warn?.(`${failure} There is no ffmpeg to try.`);
    return { ...facts, problem: NO_FFMPEG_TO_READ };
  }
  if (probe.streams !== null) {
    options.warn?.(`${failure} ffmpeg finds streams it cannot convert (${probe.streams}).`);
    return {
      ...facts,
      problem: `This kind of file is not supported (ffmpeg sees ${probe.streams}).`,
    };
  }
  options.warn?.(`${failure} ffmpeg cannot read it either: ${probe.reason}`);
  // A file nothing recognised is not media; "damaged" is only for what looked like media.
  if (facts.kind === 'unknown') return { ...facts, problem: NOT_MEDIA };
  return {
    ...facts,
    problem: `The file may be damaged or incomplete (ffmpeg says: ${trimEndOf(probe.reason, /[.\s]/)}).`,
  };
}
