/**
 * What the user chose for the media files they bring in (part of the prefs, see `prefs.ts`): from
 * what size a file is linked instead of copied, which sound tracks of a video come with it, the
 * quality of a conversion, how fast this computer converted last time (kept to make the next
 * estimate; a setting of this computer, never shown) and how long a picture lasts on the
 * timeline. Anything missing or malformed in what is
 * read back falls back to the default.
 */

import type { ConvertQuality, LinkMode, MediaJudgePrefs } from '@ord/core';

export const MEDIA_SOUND_CHOICES = ['each', 'first', 'mixed', 'none'] as const;
export type MediaSoundChoice = (typeof MEDIA_SOUND_CHOICES)[number];

export const CONVERT_QUALITIES: readonly ConvertQuality[] = ['efficient', 'balanced', 'high'];

/** What "Link files larger than" offers: every file, the files above a size, or none. */
export const LINK_CHOICES: readonly { readonly mode: LinkMode; readonly label: string }[] = [
  { mode: 'all', label: 'All files' },
  { mode: { above: 256 * 1024 ** 2 }, label: '256 MB' },
  { mode: { above: 512 * 1024 ** 2 }, label: '512 MB' },
  { mode: { above: 1024 ** 3 }, label: '1 GB' },
  { mode: { above: 2 * 1024 ** 3 }, label: '2 GB' },
  { mode: { above: 5 * 1024 ** 3 }, label: '5 GB' },
  { mode: 'never', label: 'Never' },
];

/** `mode` as the value of a choice in a list. */
export function linkModeKey(mode: LinkMode): string {
  return typeof mode === 'string' ? mode : String(mode.above);
}

/** `mode` from what its key stands for; null when it is none of the choices. */
export function linkModeOfKey(key: string): LinkMode | null {
  return LINK_CHOICES.find((choice) => linkModeKey(choice.mode) === key)?.mode ?? null;
}

/** `value` as a link mode, or null when it is none. */
function parseLinkMode(value: unknown): LinkMode | null {
  if (value === 'all' || value === 'never') return value;
  if (typeof value !== 'object' || value === null) return null;
  const { above } = value as Record<string, unknown>;
  return typeof above === 'number' && Number.isSafeInteger(above) && above >= 0 ? { above } : null;
}

/** How long a picture may be set to last on the timeline, seconds (like a video editor's still image duration). */
export const PICTURE_SECONDS_LIMITS = Object.freeze({ min: 1, max: 600 });

export interface MediaPrefs {
  /** Which files are linked by default; the others are copied. */
  readonly linkMode: LinkMode;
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
  linkMode: 'all',
  askOnDrop: false,
  sounds: 'each',
  quality: 'balanced',
  pictureSeconds: 5,
});

/** The media prefs from their stored form. */
export function parseMediaPrefs(value: unknown): MediaPrefs {
  const source =
    typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
  const { linkMode, askOnDrop, sounds, quality, pictureSeconds } = source;
  return {
    linkMode: parseLinkMode(linkMode) ?? DEFAULT_MEDIA_PREFS.linkMode,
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
  const { linkMode, sounds, quality } = prefs;
  return { linkMode, sounds, quality };
}
