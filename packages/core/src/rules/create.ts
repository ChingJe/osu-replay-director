/** Making the rule set of a play. */

import { normalizeMods } from '../mods.ts';
import type { AppliedMod } from '../mods.ts';
import {
  STABLE_APPROXIMATED_MODS,
  STABLE_SUPPORTED_MODS,
  STABLE_UNVERIFIED_MODS,
  createStableRules,
} from './stable/rules.ts';
import { LAZER_SUPPORTED_MODS, LAZER_UNVERIFIED_MODS, createLazerRules } from './lazer/rules.ts';
import type { RuleSet } from './types.ts';
import type { RulesClient } from '../types.ts';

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
  /**
   * When a replay was played (milliseconds since 1970-01-01 UTC, the `.osr`
   * timestamp), for lazer's rules, which changed over time without a change
   * of the replay version. Default: the current rules.
   */
  readonly playedAt?: number;
  /**
   * The client version in a lazer replay's score information (e.g.
   * `2025.710.0-lazer-windows`): for lazer's rules, it tells the release
   * more surely than `playedAt`.
   */
  readonly clientVersion?: string;
  /**
   * For lazer's rules: the real milliseconds between two display updates,
   * at each of which lazer judges a replay between its frames (see
   * `FrameUpdates`); at least `MIN_DISPLAY_INTERVAL`. Default: 1 ms.
   */
  readonly displayInterval?: number;
  /**
   * For stable's rules: whether the play failed, as the replay records it
   * (`replayRulesOptions` reads it from stable's life bar graph). Stable's
   * health bar can only be approximated, and near 0 the approximation
   * decides wrongly now and then; the replay knows. When given, the play
   * fails at its last frame (true) or not at all (false) whatever health
   * does. Default: health decides.
   */
  readonly recordedFail?: boolean;
  /**
   * For lazer's rules: the play kept going after its fail, as lazer's
   * multiplayer does (`replayRulesOptions` reads it from the replay). Health
   * running out then only marks the play failed; it does not end it.
   * Default: a fail ends the play.
   */
  readonly continuesAfterFail?: boolean;
}

/** The rules a play is judged, scored and failed by. Auto and replays are played by rules made here. */
export function createRules(options: RulesOptions): RuleSet {
  const mods = normalizeMods(options.mods ?? []);
  switch (options.client) {
    case 'stable':
      return createStableRules(mods, options.replayVersion, options.recordedFail ?? null);
    case 'lazer':
      return createLazerRules(
        mods,
        options.replayVersion,
        {
          ...(options.playedAt !== undefined ? { playedAt: options.playedAt } : {}),
          ...(options.clientVersion !== undefined ? { clientVersion: options.clientVersion } : {}),
        },
        options.displayInterval,
        options.continuesAfterFail ?? false,
      );
  }
}

/**
 * The mods (upper-case acronyms) whose judgement under `client`'s rules
 * matches the game's. Other mods can be played, but their results may
 * differ.
 */
export function supportedMods(client: RulesClient): ReadonlySet<string> {
  switch (client) {
    case 'stable':
      return STABLE_SUPPORTED_MODS;
    case 'lazer':
      return LAZER_SUPPORTED_MODS;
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
  const unverified = client === 'stable' ? STABLE_UNVERIFIED_MODS : LAZER_UNVERIFIED_MODS;
  return normalizeMods(mods)
    .map((mod) => mod.acronym)
    .filter((acronym) => unverified.has(acronym));
}
