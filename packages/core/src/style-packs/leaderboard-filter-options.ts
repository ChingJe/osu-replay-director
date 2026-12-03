/**
 * The options every leaderboard style has besides its own: which mods' scores the leaderboard
 * lists (see `leaderboard-filter.ts`). They are added to each style of the `leaderboard` type,
 * the application's and those of installed packs, so that the filter stays when the style
 * changes. They are the filter part of a clip's board data (`board-data-options.ts`), which the
 * inspector draws in a section of its own and leaves out of the generic form.
 */

import {
  COMBINATION_MODS,
  DEFAULT_MODS_FILTER,
  MAX_COMBINATIONS,
  MODS_MODES,
  MODS_MODE_LABELS,
  MODS_OPTION_KEYS,
} from '../widgets/leaderboard-filter.ts';
import type { OptionSpec } from '../styles/option-schema.ts';

/** Longest text of the combinations option: the longest combination and a comma, each. */
const COMBOS_MAX_LENGTH = MAX_COMBINATIONS * (2 * COMBINATION_MODS.length + 1);

export const LEADERBOARD_FILTER_OPTIONS: readonly OptionSpec[] = Object.freeze([
  {
    key: MODS_OPTION_KEYS.mode,
    kind: 'enum',
    label: 'Mods',
    default: DEFAULT_MODS_FILTER.mode,
    choices: MODS_MODES.map((value) => ({
      value,
      label: MODS_MODE_LABELS[value],
    })),
  },
  {
    key: MODS_OPTION_KEYS.combos,
    kind: 'text',
    label: 'Combinations',
    default: '',
    maxLength: COMBOS_MAX_LENGTH,
  },
  {
    key: MODS_OPTION_KEYS.hd,
    kind: 'boolean',
    label: 'Include HD variants',
    default: DEFAULT_MODS_FILTER.hd,
  },
  {
    key: MODS_OPTION_KEYS.sd,
    kind: 'boolean',
    label: 'Include SD variants',
    default: DEFAULT_MODS_FILTER.sd,
  },
  {
    key: MODS_OPTION_KEYS.pf,
    kind: 'boolean',
    label: 'Include PF variants',
    default: DEFAULT_MODS_FILTER.pf,
  },
]);

const FILTER_KEYS: ReadonlySet<string> = new Set(
  LEADERBOARD_FILTER_OPTIONS.map((spec) => spec.key),
);

/** Whether the option `key` is one of the filter's (the inspector draws those itself). */
export function isLeaderboardFilterKey(key: string): boolean {
  return FILTER_KEYS.has(key);
}
