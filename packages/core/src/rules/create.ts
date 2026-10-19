/** Making the rule set of a play. */

import { normalizeMods } from './mods.ts';
import type { AppliedMod } from './mods.ts';
import {
  STABLE_APPROXIMATED_MODS,
  STABLE_SUPPORTED_MODS,
  STABLE_UNVERIFIED_MODS,
  createStableRules,
} from './stable/rules.ts';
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

/**
 * The mods (upper-case acronyms) whose judgement under `client`'s rules
 * matches the game's. Other mods can be played, but their results may
 * differ. Lazer's rules do not exist yet, so none for lazer.
 */
export function supportedMods(client: RulesClient): ReadonlySet<string> {
  switch (client) {
    case 'stable':
      return STABLE_SUPPORTED_MODS;
    case 'lazer':
      return new Set();
  }
}

/**
 * Mods that `client`'s rules can only judge approximately, whatever comes
 * later: stable does not record Autopilot's cursor, and Auto's stands in
 * for it (see `assistedFrames`).
 */
function approximatedMods(client: RulesClient): ReadonlySet<string> {
  return client === 'stable' ? STABLE_APPROXIMATED_MODS : new Set();
}

/**
 * The acronyms of `mods` (normalised: upper case, without duplicates, in
 * canonical order) that `client`'s rules do not judge as the game does yet;
 * see `supportedMods`. Empty when the judgement is supported. Mods judged
 * only approximately (see `approximateMods`) are not among them.
 */
export function unsupportedMods(mods: readonly AppliedMod[], client: RulesClient): string[] {
  const supported = supportedMods(client);
  const approximated = approximatedMods(client);
  return normalizeMods(mods)
    .map((mod) => mod.acronym)
    .filter((acronym) => !supported.has(acronym) && !approximated.has(acronym));
}

/**
 * The acronyms of `mods` (normalised) whose judgement under `client`'s
 * rules can only approximate the game's.
 */
export function approximateMods(mods: readonly AppliedMod[], client: RulesClient): string[] {
  const approximated = approximatedMods(client);
  return normalizeMods(mods)
    .map((mod) => mod.acronym)
    .filter((acronym) => approximated.has(acronym));
}

/**
 * The acronyms of `mods` (normalised) that `client`'s rules support (see
 * `supportedMods`) as documented, without having been checked against
 * replays the game recorded.
 */
export function unverifiedMods(mods: readonly AppliedMod[], client: RulesClient): string[] {
  const unverified: ReadonlySet<string> = client === 'stable' ? STABLE_UNVERIFIED_MODS : new Set();
  return normalizeMods(mods)
    .map((mod) => mod.acronym)
    .filter((acronym) => unverified.has(acronym));
}
