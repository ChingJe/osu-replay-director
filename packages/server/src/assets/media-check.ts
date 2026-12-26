// The check a media file passes before the library keeps it: only a file read as it is is kept.
// Nothing decodes it here; the page checks that the browser decodes its codec before it is used.

import { buildMediaIndex, inspectMedia, judgeMedia, VideoProblem } from '@ord/core';
import type { AssetType, MediaFacts } from '@ord/core';
import { OrdError } from '../errors.ts';
import { openFileBytes } from '../fs/file-bytes.ts';
import type { InspectedFile } from '../media/inspector.ts';
import { hasIndex, linkTypeOf } from '../media/link-type.ts';

export interface MediaChecks {
  /** The facts about the file `file` (its container's structure); NOT_FOUND when it cannot be read. */
  inspect(file: string): Promise<InspectedFile>;
  /**
   * Kept where windows find it with `keep`, else only built to find out. UNSUPPORTED_TYPE, with
   * what is wrong, when the file cannot be indexed (cut short, no frame, a first frame not a key
   * frame).
   */
  index(file: string, key: string, keep: boolean): Promise<void>;
}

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

export interface CheckedMedia {
  /** The library's kind of file: MP4, MOV, M4A, WebM or Matroska. */
  type: AssetType;
  /** How long it plays, ms; null when the file does not say. */
  durationMs: number | null;
  /** The picture still carries a rotation tag (a conversion is meant to leave it upright). */
  rotated: boolean;
}

/** Why `facts` are not read as they are, as a sentence; null when they are. */
function problemOf(facts: MediaFacts, bytes: number): string | null {
  const judgement = judgeMedia(facts, {
    ffmpeg: null,
    bytes,
    local: true,
    prefs: { linkMode: 'never', sounds: 'each', quality: 'balanced' },
    pageUnsupported: { video: false, sounds: [] },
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
 * UNSUPPORTED_TYPE, with what is wrong, when it is not a movie or sound file read as it is;
 * NOT_FOUND when it cannot be read. With `keep`, the media index made on the way is kept, so that a
 * file that passes can be played.
 */
export async function checkMediaFile(
  file: string,
  key: string,
  checks: MediaChecks,
  keep = true,
): Promise<CheckedMedia> {
  const { facts, bytes } = await checks.inspect(file);
  if (facts.problem !== null) throw new OrdError('UNSUPPORTED_TYPE', facts.problem);
  const kind = linkTypeOf(facts);
  // Only the containers read a part at a time through an index.
  const type = kind !== null && hasIndex(kind) ? kind : null;
  if (type === null || (facts.kind !== 'video' && facts.kind !== 'audio')) {
    throw new OrdError(
      'UNSUPPORTED_TYPE',
      'The file is not an MP4, MOV, M4A, WebM or Matroska file.',
    );
  }
  const problem = problemOf(facts, bytes);
  if (problem !== null) throw new OrdError('UNSUPPORTED_TYPE', problem);
  await checks.index(file, key, keep);
  return {
    type,
    durationMs: facts.durationMs,
    rotated: facts.video !== null && facts.video.orientation !== 0,
  };
}
