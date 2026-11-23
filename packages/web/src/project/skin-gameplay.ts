/**
 * The project's "Skin & gameplay" section as data: the switches and the slider it shows, the name
 * of each as a step of the undo history, and the reset to the settings' defaults. Pure; the
 * studio's panel draws it (`studio/panel/skin-section.ts`).
 */

import { sameData } from '@ord/core';
import type { GameplayLook } from '@ord/core';
import type { Prefs } from '../prefs/prefs.ts';
import { skinOfPrefs } from './project.ts';
import type { StudioProject } from './project.ts';

/** The switches of the gameplay look, in the order the section lists them. */
export type GameplaySwitch =
  | 'hideHit300'
  | 'automaticCursorSize'
  | 'skipIntro'
  | 'ignoreBeatmapSkin'
  | 'ignoreBeatmapColours'
  | 'ignoreBeatmapHitsounds';

/** One switch row: its label, the history step it makes and its hover tip. */
export interface SwitchRow {
  readonly key: GameplaySwitch;
  readonly label: string;
  /** The name of the step in the undo history. */
  readonly step: string;
  readonly tip: string;
  /** Whether the switch shows the opposite of the stored flag (the stored one is `hideHit300`). */
  readonly inverted?: boolean;
}

export const SWITCH_ROWS: readonly SwitchRow[] = [
  {
    key: 'automaticCursorSize',
    label: 'Follow circle size',
    step: 'Follow circle size',
    tip: 'Shrinks the cursor on beatmaps with smaller circles.',
  },
  {
    key: 'hideHit300',
    label: 'Show 300s',
    step: 'Show 300s',
    tip: 'osu! normally hides the 300 judgements; this draws them too.',
    inverted: true,
  },
  {
    key: 'skipIntro',
    label: 'Skip intro',
    step: 'Skip intro',
    tip: 'Starts the gameplay where the skip button would go, when the beatmap has an intro to skip.',
  },
  {
    key: 'ignoreBeatmapSkin',
    label: 'Ignore beatmap skin',
    step: 'Ignore beatmap skin',
    tip: 'Uses only the skin’s images, leaving out the skin elements a beatmap brings.',
  },
  {
    key: 'ignoreBeatmapColours',
    label: 'Ignore beatmap colours',
    step: 'Ignore beatmap colours',
    tip: 'Uses the skin’s combo and slider colours instead of the beatmap’s.',
  },
  {
    key: 'ignoreBeatmapHitsounds',
    label: 'Ignore beatmap hitsounds',
    step: 'Ignore beatmap hitsounds',
    tip: 'Plays the skin’s hitsounds instead of the beatmap’s own samples. Changes the video’s sound.',
  },
];

/** The name of the step that sets the cursor size. */
export const CURSOR_SIZE_STEP = 'Cursor size';
/** The name of the step that chooses the skin. */
export const SKIN_STEP = 'Change skin';
/** The name of the step that sets the section back to the settings' values. */
export const RESET_STEP = 'Reset skin & gameplay';

/** `gameplay` with the switch `row` set to what it shows (`on`). */
export function withSwitch(gameplay: GameplayLook, row: SwitchRow, on: boolean): GameplayLook {
  return { ...gameplay, [row.key]: row.inverted === true ? !on : on };
}

/** Whether the switch `row` shows on for `gameplay`. */
export function switchShown(gameplay: GameplayLook, row: SwitchRow): boolean {
  return row.inverted === true ? !gameplay[row.key] : gameplay[row.key];
}

/** Whether the project's skin and gameplay look are the settings' (the reset has nothing to do). */
export function sameAsDefaults(
  project: Pick<StudioProject, 'skinId' | 'gameplay'>,
  prefs: Pick<Prefs, 'skinId' | 'playback' | 'showHit300'>,
): boolean {
  const defaults = skinOfPrefs(prefs);
  return project.skinId === defaults.skinId && sameData(project.gameplay, defaults.gameplay);
}
