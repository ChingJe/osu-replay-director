/**
 * The rows of Settings › Playback that say which layout preset new projects start from and whether
 * applying one to a project changes it, and what they do to the rows that hold what new projects
 * start with: those the layout preset has a value of its own for (the rules of its time line, its
 * skin and gameplay look, its Auto cursor) are greyed while it is the one new projects start from.
 */

import { BUILTIN_LAYOUT_PRESETS, shapeOfLayoutPreset } from '@ord/core';
import type { LayoutPreset, StoredLayoutPreset } from '@ord/core';
import { layoutPresetKey } from '../layout-presets/layout-preset-library.ts';
import { startPresetIn } from '../layout-presets/start-thumbnail.ts';
import {
  followsAppliedLayoutPreset,
  forgetLayoutPreset,
  rememberLayoutPreset,
  selectedLayoutPreset,
  setFollowsAppliedLayoutPreset,
} from '../prefs/prefs-store.ts';
import type { SelectedLayoutPreset } from '../prefs/prefs-store.ts';
import { Select } from '../ui/select.ts';
import type { SelectOption } from '../ui/select.ts';
import { createSwitch } from '../ui/switch.ts';
import type { SettingsContext } from './settings-context.ts';

/** The value of the list's first option: the default look, no layout preset. */
const DEFAULT_VALUE = 'default';

/** What the list of `New projects start from` shows. */
export interface StartChoice {
  readonly options: readonly SelectOption<string>[];
  /** The option selected: the layout preset new projects start from now, else `Default`. */
  readonly value: string;
}

/**
 * The list of `New projects start from` for the layout preset chosen (null: none) and the user's
 * layout presets (null while they are not read). `Default`, the built-in layout presets, and the
 * user's that have tracks, a look to start a project from; none for vertical videos, as a new
 * project is horizontal. A choice that is not in the list (it
 * was deleted) shows `Default`, as the next project does; the name shown is the layout preset's
 * name now. While the list is not read, the choice is shown by the name it was remembered with.
 */
export function startChoiceOf(
  selected: SelectedLayoutPreset | null,
  presets: readonly StoredLayoutPreset[] | null,
): StartChoice {
  const options: SelectOption<string>[] = [
    { value: DEFAULT_VALUE, label: 'Default' },
    ...BUILTIN_LAYOUT_PRESETS.filter((preset) => shapeOfLayoutPreset(preset) === 'horizontal').map(
      (preset) => ({ value: preset.id, label: preset.name }),
    ),
  ];
  for (const stored of presets ?? []) {
    if (shapeOfLayoutPreset(stored.layoutPreset) === 'vertical') continue;
    const value = layoutPresetKey(stored.id);
    // One chosen before it lost its tracks is still what new projects start from: it is shown.
    if (stored.layoutPreset.parts.tracks !== undefined || value === selected?.id) {
      options.push({ value, label: stored.layoutPreset.manifest.name });
    }
  }
  if (selected === null) return { options, value: DEFAULT_VALUE };
  if (presets === null && !options.some((option) => option.value === selected.id)) {
    options.push({ value: selected.id, label: selected.name === '' ? selected.id : selected.name });
  }
  const found = options.some((option) => option.value === selected.id);
  return { options, value: found ? selected.id : DEFAULT_VALUE };
}

/** The user's layout preset new projects start from, when it is chosen and the list is read; else null. */
function chosenLayoutPreset(
  selected: SelectedLayoutPreset | null,
  presets: readonly StoredLayoutPreset[] | null,
): LayoutPreset | null {
  return selected === null || presets === null ? null : startPresetIn(presets, selected);
}

/**
 * The name of the layout preset new projects start from when it has a time line of its own (the
 * rules of the cards, the music, the failure effect and the mix), so that the rows of Video
 * export that new projects would take those from have no effect; null when it has none, when
 * none is chosen, or while the layout presets are not read.
 */
export function ownRulesOf(
  selected: SelectedLayoutPreset | null,
  presets: readonly StoredLayoutPreset[] | null,
): string | null {
  const found = chosenLayoutPreset(selected, presets);
  return found?.parts.timeline === undefined ? null : found.manifest.name;
}

/**
 * The name of the layout preset new projects start from when it has a skin part (the skin, the
 * gameplay look and the intro skip), so that the rows of Playback that new projects would take
 * those from have no effect; null when it has none, when none is chosen, or while the layout
 * presets are not read.
 */
export function ownSkinOf(
  selected: SelectedLayoutPreset | null,
  presets: readonly StoredLayoutPreset[] | null,
): string | null {
  const found = chosenLayoutPreset(selected, presets);
  return found?.parts.skin === undefined ? null : found.manifest.name;
}

/** `ownSkinOf` for the cursor part: Auto's cursor, which makes `Default Auto cursor` have no effect. */
export function ownCursorOf(
  selected: SelectedLayoutPreset | null,
  presets: readonly StoredLayoutPreset[] | null,
): string | null {
  const found = chosenLayoutPreset(selected, presets);
  return found?.parts.cursor === undefined ? null : found.manifest.name;
}

/** The tip of the name and controls of a row that the layout preset `name` has its own value for. */
export function ownValueReason(name: string | null): string | null {
  return name === null
    ? null
    : `“${name}” has its own value. Change it in a project and save the layout preset.`;
}

/** Why the two rows of Video export are off now (the tip of their name and controls); null when they are not. */
export function ownRulesReason(ctx: SettingsContext): string | null {
  return ownValueReason(ownRulesOf(selectedLayoutPreset(), ctx.data.layoutPresets));
}

/** Why the eight rows of Playback that a skin part gives new projects are off now; null when they are not. */
export function ownSkinReason(ctx: SettingsContext): string | null {
  return ownValueReason(ownSkinOf(selectedLayoutPreset(), ctx.data.layoutPresets));
}

/** Why `Default Auto cursor` is off now; null when it is not. */
export function ownCursorReason(ctx: SettingsContext): string | null {
  return ownValueReason(ownCursorOf(selectedLayoutPreset(), ctx.data.layoutPresets));
}

/** The rows of Playback that a layout preset's skin part gives new projects, and its cursor part. */
export const SKIN_PART_ROWS: readonly string[] = [
  'skin',
  'show-hit300',
  'cursor-size',
  'automatic-cursor-size',
  'skip-intro',
  'ignore-beatmap-skin',
  'ignore-beatmap-colours',
  'ignore-beatmap-hitsounds',
];
export const CURSOR_PART_ROWS: readonly string[] = ['auto-cursor'];

/** Every row the layout preset new projects start from greys out, to draw again when the choice changes. */
export const GREYED_ROWS: readonly string[] = [
  'intro-music',
  'loudness',
  ...SKIN_PART_ROWS,
  ...CURSOR_PART_ROWS,
];

/**
 * The list's choice `value` (one of its options): `Default` forgets the layout preset, any other
 * is the one new projects start from now. The switch that follows an applied layout preset does
 * not matter here: the list always chooses.
 */
export function chooseStart(options: readonly SelectOption<string>[], value: string): void {
  const chosen = options.find((option) => option.value === value);
  if (value === DEFAULT_VALUE || chosen === undefined) forgetLayoutPreset();
  else rememberLayoutPreset({ id: value, name: chosen.label });
}

export function startLayoutPresetControl(ctx: SettingsContext): HTMLElement {
  const { options, value } = startChoiceOf(selectedLayoutPreset(), ctx.data.layoutPresets);
  return new Select<string>({
    label: 'New projects start from',
    name: 'start-layout-preset',
    options,
    value,
    onChange: (next) => {
      chooseStart(options, next);
      // The rows the layout preset gives new projects values for may be greyed by the new choice.
      for (const id of GREYED_ROWS) ctx.refreshRow(id);
    },
  }).element;
}

export function followAppliedControl(): HTMLElement {
  return createSwitch({
    label: 'Follow the last applied layout preset',
    stateText: { on: 'On', off: 'Off' },
    checked: followsAppliedLayoutPreset(),
    name: 'follow-applied-layout-preset',
    onChange: setFollowsAppliedLayoutPreset,
  });
}
