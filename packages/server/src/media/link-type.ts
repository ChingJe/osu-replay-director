/**
 * What kind of file the library keeps a linked file as, from its container: the movies and M4A
 * files the page reads a part at a time through a media index, and the plain sound files it
 * decodes whole (which have no index).
 */

import { judgeMedia } from '@ord/core';
import type { AssetType, MediaFacts } from '@ord/core';

/** The kind of file the library keeps a linked file of this container as; null for one it does not link. */
export function linkTypeOf(facts: MediaFacts): AssetType | null {
  switch (facts.container) {
    case 'mp4':
    case 'm4v':
      return 'mp4';
    case 'mov':
    case 'm4a':
    case 'webm':
    case 'wav':
    case 'mp3':
    case 'ogg':
    case 'flac':
      return facts.container;
    case 'matroska':
    case 'mka':
      return 'mkv';
    default:
      return null;
  }
}

/** Whether a file of `type` is read through a media index (a container) rather than decoded whole. */
export function hasIndex(type: AssetType): boolean {
  return type !== 'wav' && type !== 'mp3' && type !== 'ogg' && type !== 'flac';
}

/** Whether the application reads the file as it is (it needs no conversion), whatever ffmpeg is there. */
export function readAsItIs(facts: MediaFacts, bytes: number): boolean {
  return (
    judgeMedia(facts, {
      ffmpeg: null,
      bytes,
      local: true,
      prefs: { linkAboveBytes: 0, sounds: 'each', quality: 'balanced' },
      pageUnsupported: { video: false, sounds: [] },
      convertPixelsPerSecond: null,
    }).outcome === 'ready'
  );
}

/** Whether files of `type` hold sound only (a movie has a picture too). */
export function isSoundOnly(type: AssetType): boolean {
  return type === 'm4a' || type === 'wav' || type === 'mp3' || type === 'ogg' || type === 'flac';
}
