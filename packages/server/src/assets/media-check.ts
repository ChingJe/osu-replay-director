/**
 * The check a media file passes before the library keeps it, whether the user added it or a
 * layout preset or project brought it: core's `inspectMedia` reads its container (its kind by its
 * first bytes, never its name) and `judgeMedia` says whether it is read as it is. Only a file
 * that is read as it is is kept: one that would have to be converted is refused, with what is
 * wrong with it. The file is read a part at a time, never held whole. Nothing decodes it here:
 * the page checks that the browser can decode its codec (WebCodecs) before an element uses it.
 */

import { inspectMedia, judgeMedia } from '@ord/core';
import type { AssetType, MediaFacts } from '@ord/core';
import { OrdError } from '../errors.ts';
import { openFileBytes } from '../fs/file-bytes.ts';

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
  // What the picture and the file are matters; a sound track that is not read is only left silent.
  for (const fact of judgement.facts) {
    if (fact.property === 'sound' || fact.verdict === 'direct') continue;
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
 * Checks the media file `file` and tells what it is; UNSUPPORTED_TYPE, with what is wrong, when it
 * is not a movie or sound file read as it is, NOT_FOUND when it cannot be read.
 */
export function checkMediaFile(file: string): CheckedMedia {
  const opened = openFileBytes(file);
  try {
    const facts = inspectMedia(opened.bytes);
    if (facts.problem !== null) throw new OrdError('UNSUPPORTED_TYPE', facts.problem);
    const type = typeOfContainer(facts.container);
    if (type === null || (facts.kind !== 'video' && facts.kind !== 'audio')) {
      throw new OrdError(
        'UNSUPPORTED_TYPE',
        'The file is not an MP4, MOV, M4A, WebM or Matroska file.',
      );
    }
    const problem = problemOf(facts, opened.bytes.length);
    if (problem !== null) throw new OrdError('UNSUPPORTED_TYPE', problem);
    return { type, durationMs: facts.durationMs };
  } finally {
    opened.close();
  }
}
