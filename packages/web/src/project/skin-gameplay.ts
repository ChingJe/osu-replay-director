/**
 * The "Skin & gameplay" section of a playfield clip as data: the switches it shows, what each
 * says, and what the clips selected have in common. Pure; the studio's panel draws it
 * (`studio/panel/skin-rows.ts`).
 */

import { sameData } from '@ord/core';
import { DEFAULT_PLAYFIELD_LOOK } from '@ord/core/edit';
import type { FailClip, PlayfieldClip, PlayfieldLook } from '@ord/core/edit';

/** A clip that draws the play with a look of its own: a playfield clip, or a failure effect holding the play still. */
export type LookClip = PlayfieldClip | FailClip;

/** The look of `clip` (a failure effect of a time line that was not read has none: `fallback`, the look of the first gameplay clip). */
export function lookOf(
  clip: Readonly<LookClip>,
  fallback: Readonly<PlayfieldLook> = DEFAULT_PLAYFIELD_LOOK,
): Readonly<PlayfieldLook> {
  return clip.look ?? fallback;
}

/** The switches of a playfield clip's look, in the order the section lists them. */
export type PlayfieldSwitch =
  'hideHit300' | 'automaticCursorSize' | 'ignoreBeatmapSkin' | 'ignoreBeatmapColours';

/** One switch row: the field of the look it sets, its label and its hover tip. */
export interface SwitchRow {
  readonly key: PlayfieldSwitch;
  readonly label: string;
  readonly tip: string;
  /** Whether the switch shows the opposite of the stored flag (the stored one is `hideHit300`). */
  readonly inverted?: boolean;
}

export const SWITCH_ROWS: readonly SwitchRow[] = [
  {
    key: 'automaticCursorSize',
    label: 'Follow circle size',
    tip: 'Shrinks the cursor on beatmaps with smaller circles.',
  },
  {
    key: 'hideHit300',
    label: 'Show 300s',
    tip: 'osu! normally hides the 300 judgements; this draws them too.',
    inverted: true,
  },
  {
    key: 'ignoreBeatmapSkin',
    label: 'Ignore beatmap skin',
    tip: 'Uses only the skin’s images, leaving out the skin elements a beatmap brings.',
  },
  {
    key: 'ignoreBeatmapColours',
    label: 'Ignore beatmap colours',
    tip: 'Uses the skin’s combo and slider colours instead of the beatmap’s.',
  },
];

/** The tip of the row that sets how the game sound plays the hit sounds. */
export const HITSOUNDS_TIP =
  'Plays the skin’s hitsounds instead of the beatmap’s own samples. Changes the video’s sound.';

/** The tip of a row whose value differs between the clips selected. */
export const MIXED_TIP = 'The selected clips differ: setting a value sets it for all of them';

/** The hover text of the reset of the Skin & gameplay section: `same` when the clips already have what new projects start with. */
export function resetTip(same: boolean): string {
  return same ? 'Same as what new projects start with' : 'Reset to what new projects start with';
}

/** The value every one of `values` has, or null when they differ (or there are none). */
export function sharedValue<T>(values: readonly T[]): T | null {
  const first = values[0];
  return first !== undefined && values.every((value) => value === first) ? first : null;
}

/** What the switch `row` shows for `clips`: on or off, or null when they differ. */
export function switchShown(
  clips: readonly LookClip[],
  row: SwitchRow,
  fallback?: Readonly<PlayfieldLook>,
): boolean | null {
  const value = sharedValue(clips.map((clip) => lookOf(clip, fallback)[row.key]));
  return value === null ? null : row.inverted === true ? !value : value;
}

/** The look fields the switch `row` sets when it is turned `on` (what it shows). */
export function switchPatch(row: SwitchRow, on: boolean): Partial<PlayfieldLook> {
  return { [row.key]: row.inverted === true ? !on : on };
}

/** Whether every one of `clips` already has `look` (the reset has nothing to do). */
export function allHaveLook(
  clips: readonly LookClip[],
  look: Readonly<PlayfieldLook>,
  fallback?: Readonly<PlayfieldLook>,
): boolean {
  return clips.every((clip) => sameData(lookOf(clip, fallback), look));
}
