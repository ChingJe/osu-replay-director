/**
 * What the user chose for the media files they bring in (part of the prefs, see `prefs.ts`): from
 * what size a file is linked instead of copied, which sound tracks of a video come with it, the
 * quality of a conversion, how fast this computer converted last time (kept to make the next
 * estimate; a setting of this computer, never shown) and whether the card at the end of the video
 * follows a longer video. Anything missing or malformed in what is
 * read back falls back to the default.
 */

import type { ConvertQuality, MediaJudgePrefs } from '@ord/core';

export const MEDIA_SOUND_CHOICES = ['each', 'first', 'mixed', 'none'] as const;
export type MediaSoundChoice = (typeof MEDIA_SOUND_CHOICES)[number];

export const CONVERT_QUALITIES: readonly ConvertQuality[] = ['efficient', 'balanced', 'high'];

/** The sizes "Link files larger than" offers, bytes; 0 for never. */
export const LINK_THRESHOLDS: readonly { readonly bytes: number; readonly label: string }[] = [
  { bytes: 256 * 1024 ** 2, label: '256 MB' },
  { bytes: 512 * 1024 ** 2, label: '512 MB' },
  { bytes: 1024 ** 3, label: '1 GB' },
  { bytes: 2 * 1024 ** 3, label: '2 GB' },
  { bytes: 5 * 1024 ** 3, label: '5 GB' },
  { bytes: 0, label: 'Never' },
];

export interface MediaPrefs {
  /** Files larger than this many bytes are linked by default; 0 for never (they are copied). */
  readonly linkAboveBytes: number;
  /** The sound tracks of a video that come with it. */
  readonly sounds: MediaSoundChoice;
  /** The quality of a conversion. */
  readonly quality: ConvertQuality;
  /** Pixels a second this computer converted at the balanced quality; null before it converted. */
  readonly convertSpeed: number | null;
  /**
   * Whether the card that ends the video is lengthened when a file put on the time line makes the
   * video longer (with what is linked to it).
   */
  readonly extendEndCard: boolean;
}

export const DEFAULT_MEDIA_PREFS: Readonly<MediaPrefs> = Object.freeze({
  linkAboveBytes: 1024 ** 3,
  sounds: 'each',
  quality: 'balanced',
  convertSpeed: null,
  extendEndCard: true,
});

/** The media prefs from their stored form. */
export function parseMediaPrefs(value: unknown): MediaPrefs {
  const source =
    typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
  const { linkAboveBytes, sounds, quality, convertSpeed, extendEndCard } = source;
  return {
    linkAboveBytes:
      typeof linkAboveBytes === 'number' &&
      Number.isSafeInteger(linkAboveBytes) &&
      linkAboveBytes >= 0
        ? linkAboveBytes
        : DEFAULT_MEDIA_PREFS.linkAboveBytes,
    sounds: MEDIA_SOUND_CHOICES.includes(sounds as MediaSoundChoice)
      ? (sounds as MediaSoundChoice)
      : DEFAULT_MEDIA_PREFS.sounds,
    quality: CONVERT_QUALITIES.includes(quality as ConvertQuality)
      ? (quality as ConvertQuality)
      : DEFAULT_MEDIA_PREFS.quality,
    convertSpeed:
      typeof convertSpeed === 'number' && Number.isFinite(convertSpeed) && convertSpeed > 0
        ? convertSpeed
        : null,
    extendEndCard:
      typeof extendEndCard === 'boolean' ? extendEndCard : DEFAULT_MEDIA_PREFS.extendEndCard,
  };
}

/** What the main process is told to judge a file with. */
export function judgePrefsOf(prefs: MediaPrefs): MediaJudgePrefs {
  const { linkAboveBytes, sounds, quality, convertSpeed } = prefs;
  return { linkAboveBytes, sounds, quality, convertSpeed };
}
