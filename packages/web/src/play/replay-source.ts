/**
 * Playing an imported replay: fetching and reading its `.osr` file, and the
 * rules it is judged by, with what the user should know about them.
 */

import {
  ReplayParseError,
  approximateMods,
  createRules,
  parseOsr,
  replayUrl,
  unsupportedMods,
  unverifiedMods,
} from '@ord/core';
import type { AppliedMod, Replay, ReplayInfo, RuleSet, RulesClient } from '@ord/core';
import { fetchBytes } from '../fetch.ts';
import { PlayLoadError } from './load.ts';

/** Something about a replay's judgement worth telling the user, in a short and a long form. */
export interface ReplayNotice {
  readonly label: string;
  readonly detail: string;
}

/** What the user should know about how a replay with these mods, from this client, is judged. */
export function replayNotices(replay: {
  readonly client: RulesClient;
  readonly mods: readonly AppliedMod[];
}): ReplayNotice[] {
  const notices: ReplayNotice[] = [];
  const unjudged = unsupportedMods(replay.mods, replay.client);
  if (unjudged.length > 0) {
    const list = unjudged.join(', ');
    notices.push({
      label: `${list}: judgement later`,
      detail: `Judgement with ${list} is not supported yet: the replay plays, but its results may differ from the game.`,
    });
  }
  // Lazer records the cursor its Autopilot moved; only stable's is rebuilt.
  const approximated = replay.client === 'stable' ? approximateMods(replay.mods, 'stable') : [];
  if (approximated.length > 0) {
    const list = approximated.join(', ');
    notices.push({
      label: `${list}: approximate`,
      detail: `The game does not record the cursor of ${list} in a replay: it is rebuilt from Auto's, so the results may differ from the game.`,
    });
  }
  const unverified = unverifiedMods(replay.mods, replay.client);
  if (unverified.length > 0) {
    const list = unverified.join(', ');
    notices.push({
      label: `${list}: not verified`,
      detail: `Judgement with ${list} follows the documented rules but has not been checked against replays from the game, so the results may differ.`,
    });
  }
  return notices;
}

/**
 * The rules a replay is played by: those of the client that recorded it,
 * for its mods, version and the time it was played.
 */
export function replayRules(
  replay: Pick<Replay, 'client' | 'mods' | 'version' | 'timestamp'>,
): RuleSet {
  return createRules({
    client: replay.client,
    mods: replay.mods,
    replayVersion: replay.version,
    playedAt: replay.timestamp,
  });
}

/** Fetches and reads an imported replay. Throws `PlayLoadError` when it cannot be read. */
export async function loadReplay(info: Pick<ReplayInfo, 'id'>): Promise<Replay> {
  let bytes: ArrayBuffer;
  try {
    bytes = await fetchBytes(replayUrl(info.id));
  } catch (error) {
    console.error(error);
    throw new PlayLoadError('The replay file could not be read.');
  }
  try {
    return parseOsr(new Uint8Array(bytes));
  } catch (error) {
    if (error instanceof ReplayParseError) {
      throw new PlayLoadError(`The replay file is corrupt: ${error.message}`);
    }
    throw error;
  }
}
