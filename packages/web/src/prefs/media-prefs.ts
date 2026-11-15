/**
 * What the user chose for the media files they bring in (part of the prefs, see `prefs.ts`): from
 * what size a file is linked instead of copied, which sound tracks of a video come with it, the
 * quality of a conversion, how fast this computer converted last time (kept to make the next
 * estimate; a setting of this computer, never shown) and how long a picture lasts on the
 * timeline. Anything missing or malformed in what is
 * read back falls back to the default.
 */

import type { ConvertQuality, MediaJudgePrefs } from '@ord/core';

export const MEDIA_SOUND_CHOICES = ['each', 'first', 'mixed', 'none'] as const;
export type MediaSoundChoice = (typeof MEDIA_SOUND_CHOICES)[number];

export const CONVERT_QUALITIES: readonly ConvertQuality[] = ['efficient', 'balanced', 'high'];

/** "Link files larger than" at 1 byte: every file that has content is linked. */
export const LINK_ALL_FILES = 1;

/** The sizes "Link files larger than" offers, bytes; 0 for never. */
export const LINK_THRESHOLDS: readonly { readonly bytes: number; readonly label: string }[] = [
  { bytes: LINK_ALL_FILES, label: 'All files' },
  { bytes: 256 * 1024 ** 2, label: '256 MB' },
  { bytes: 512 * 1024 ** 2, label: '512 MB' },
  { bytes: 1024 ** 3, label: '1 GB' },
  { bytes: 2 * 1024 ** 3, label: '2 GB' },
  { bytes: 5 * 1024 ** 3, label: '5 GB' },
  { bytes: 0, label: 'Never' },
];

/** How long a picture may be set to last on the timeline, seconds (like a video editor's still image duration). */
export const PICTURE_SECONDS_LIMITS = Object.freeze({ min: 1, max: 600 });

export interface MediaPrefs {
  /** Files larger than this many bytes are linked by default; 0 for never (they are copied). */
  readonly linkAboveBytes: number;
  /** Whether every file dropped from the desktop opens the import panel instead of importing at once. */
  readonly askOnDrop: boolean;
  /** The sound tracks of a video that come with it. */
  readonly sounds: MediaSoundChoice;
  /** The quality of a conversion. */
  readonly quality: ConvertQuality;
  /** How long a picture put on the timeline lasts, seconds (1–600). */
  readonly pictureSeconds: number;
}

export const DEFAULT_MEDIA_PREFS: Readonly<MediaPrefs> = Object.freeze({
  linkAboveBytes: LINK_ALL_FILES,
  askOnDrop: false,
  sounds: 'each',
  quality: 'balanced',
  pictureSeconds: 5,
});

/** The media prefs from their stored form. */
export function parseMediaPrefs(value: unknown): MediaPrefs {
  const source =
    typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
  const { linkAboveBytes, askOnDrop, sounds, quality, pictureSeconds } = source;
  return {
    linkAboveBytes:
      typeof linkAboveBytes === 'number' &&
      Number.isSafeInteger(linkAboveBytes) &&
      linkAboveBytes >= 0
        ? linkAboveBytes
        : DEFAULT_MEDIA_PREFS.linkAboveBytes,
    askOnDrop: typeof askOnDrop === 'boolean' ? askOnDrop : DEFAULT_MEDIA_PREFS.askOnDrop,
    sounds: MEDIA_SOUND_CHOICES.includes(sounds as MediaSoundChoice)
      ? (sounds as MediaSoundChoice)
      : DEFAULT_MEDIA_PREFS.sounds,
    quality: CONVERT_QUALITIES.includes(quality as ConvertQuality)
      ? (quality as ConvertQuality)
      : DEFAULT_MEDIA_PREFS.quality,
    // Out of range it is taken at the nearest end, as the settings row does; not a number: the default.
    pictureSeconds:
      typeof pictureSeconds === 'number' && !Number.isNaN(pictureSeconds)
        ? Math.min(PICTURE_SECONDS_LIMITS.max, Math.max(PICTURE_SECONDS_LIMITS.min, pictureSeconds))
        : DEFAULT_MEDIA_PREFS.pictureSeconds,
  };
}

/** What the main process is told to judge a file with. */
export function judgePrefsOf(prefs: MediaPrefs): MediaJudgePrefs {
  const { linkAboveBytes, sounds, quality } = prefs;
  return { linkAboveBytes, sounds, quality };
}
