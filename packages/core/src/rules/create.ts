/** Making the rule set of a play. */

import { normalizeMods } from './mods.ts';
import type { AppliedMod } from './mods.ts';
import { createStableRules } from './stable/rules.ts';
import type { RuleSet, RulesClient } from './types.ts';

export interface RulesOptions {
  /** Whose rules: osu! stable's or osu!lazer's. */
  readonly client: RulesClient;
  /** The mods of the play; duplicates are ignored. Default: none. */
  readonly mods?: readonly AppliedMod[];
  /**
   * The game version a replay was recorded with (the `.osr` version field),
   * for the rules that changed over time. Default: the current rules.
   */
  readonly replayVersion?: number;
}

/**
 * The rules a play is judged, scored and failed by. Auto and replays are
 * played by rules made here. Only stable's rules exist so far; asking for
 * lazer's throws a `RangeError`.
 */
export function createRules(options: RulesOptions): RuleSet {
  const mods = normalizeMods(options.mods ?? []);
  switch (options.client) {
    case 'stable':
      return createStableRules(mods, options.replayVersion);
    case 'lazer':
      throw new RangeError('The rules of osu!lazer are not available yet.');
  }
}
