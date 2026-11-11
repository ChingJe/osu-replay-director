/**
 * The check a media file passes before the library keeps it, whether the user added it or a
 * layout preset or project brought it: core's `inspectMedia` reads its container (its kind by its
 * first bytes, never its name) and `judgeMedia` says whether it is read as it is. Only a file
 * that is read as it is is kept: one that would have to be converted is refused, with what is
 * wrong with it, and that includes a sound track of a video that would have to be converted. The
 * file is read a part at a time, never held whole, and by the worker threads of the application
 * (see `MediaChecks`), so that a large recording never holds up the main process. Nothing decodes
 * it here: the page checks that the browser can decode its codec (WebCodecs) before an element
 * uses it.
 */

import { buildMediaIndex, inspectMedia, judgeMedia, VideoProblem } from '@ord/core';
import type { AssetType, MediaFacts } from '@ord/core';
import { OrdError } from '../errors.ts';
import { openFileBytes } from '../fs/file-bytes.ts';
import type { InspectedFile } from '../media/inspector.ts';

/** What reads a media file for the checks: the application's workers, or {@link inProcessChecks}. */
export interface MediaChecks {
  /** The facts about the file `file` (its container's structure); NOT_FOUND when it cannot be read. */
  inspect(file: string): Promise<InspectedFile>;
  /**
   * Makes the media index of `file`, named in the library by `key`, and keeps it where windows
   * find it (`keep`), or only builds it to find out; UNSUPPORTED_TYPE, with what is wrong, when
   * the file cannot be indexed (cut short, no frame, a first frame that is not a key frame).
   */
  index(file: string, key: string, keep: boolean): Promise<void>;
}

/**
 * The checks done in the calling thread, the index only built and not kept. For callers that have
 * no workers (tests); the application passes its workers' (`createMediaInspector`, `createMediaIndexer`).
 */
export const inProcessChecks: MediaChecks = {
  async inspect(file) {
    const opened = openFileBytes(file);
    try {
      return { facts: inspectMedia(opened.bytes), bytes: opened.bytes.length };
    } finally {
      opened.close();
    }
  },
  async index(file, key) {
    const opened = openFileBytes(file);
    try {
      buildMediaIndex(opened.bytes, key);
    } catch (error) {
      if (error instanceof VideoProblem) throw new OrdError('UNSUPPORTED_TYPE', error.message);
      throw error;
    } finally {
      opened.close();
    }
  },
};

/** What the check found. */
export interface CheckedMedia {
  /** The library's kind of file: MP4, MOV, M4A, WebM or Matroska. */
  type: AssetType;
  /** How long it plays, ms; null when the file does not say. */
  durationMs: number | null;
}

/** The kind of file a container is in the library; null for a container that is not a movie or sound file. */
function typeOfContainer(container: string): AssetType | null {
  switch (container) {
    case 'mp4':
    case 'm4v':
      return 'mp4';
    case 'mov':
      return 'mov';
    case 'm4a':
      return 'm4a';
    case 'webm':
      return 'webm';
    case 'matroska':
    case 'mka':
      return 'mkv';
    default:
      return null;
  }
}

/** Why `facts` are not read as they are, as a sentence; null when they are. */
function problemOf(facts: MediaFacts, bytes: number): string | null {
  const judgement = judgeMedia(facts, {
    ffmpeg: null,
    bytes,
    local: true,
    prefs: { linkAboveBytes: 0, sounds: 'each', quality: 'balanced' },
    pageUnsupported: { video: false, sounds: [] },
    convertPixelsPerSecond: null,
  });
  if (judgement.outcome === 'refused') return judgement.refusal ?? 'The file cannot be used.';
  // Everything the file holds must be read as it is, a sound track too: what has to be converted
  // is refused whole, with the reason, and not left silent.
  for (const fact of judgement.facts) {
    if (fact.verdict === 'direct') continue;
    return fact.reason === null
      ? 'The file cannot be used as it is.'
      : `${fact.reason.detail} It has to be converted before it can be used.`;
  }
  if (facts.video === null && !judgement.sounds.some((sound) => sound.verdict === 'direct')) {
    return 'The file has no sound that can be used as it is.';
  }
  return null;
}

/**
 * Checks the media file `file`, which the library names `key`, and tells what it is;
 * UNSUPPORTED_TYPE, with what is wrong, when it is not a movie or sound file read as it is, NOT_FOUND
 * when it cannot be read. The media index of the file is made on the way and, when `keep`, kept
 * (by the application's checks), so that a file that passes can be played.
 */
export async function checkMediaFile(
  file: string,
  key: string,
  checks: MediaChecks,
  keep = true,
): Promise<CheckedMedia> {
  const { facts, bytes } = await checks.inspect(file);
  if (facts.problem !== null) throw new OrdError('UNSUPPORTED_TYPE', facts.problem);
  const type = typeOfContainer(facts.container);
  if (type === null || (facts.kind !== 'video' && facts.kind !== 'audio')) {
    throw new OrdError(
      'UNSUPPORTED_TYPE',
      'The file is not an MP4, MOV, M4A, WebM or Matroska file.',
    );
  }
  const problem = problemOf(facts, bytes);
  if (problem !== null) throw new OrdError('UNSUPPORTED_TYPE', problem);
  await checks.index(file, key, keep);
  return { type, durationMs: facts.durationMs };
}
