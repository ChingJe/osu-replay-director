/** The rule set options of a recorded replay. */

import type { RulesOptions } from '../rules/create.ts';
import type { Replay } from './types.ts';

/**
 * The rules of a replay: those of the client that recorded it, for its
 * mods, its version and what tells the release that recorded it.
 */
export function replayRulesOptions(
  replay: Pick<Replay, 'client' | 'mods' | 'version' | 'timestamp' | 'lazer'>,
): RulesOptions {
  const clientVersion = replay.lazer?.clientVersion;
  return {
    client: replay.client,
    mods: replay.mods,
    replayVersion: replay.version,
    playedAt: replay.timestamp,
    ...(clientVersion ? { clientVersion } : {}),
  };
}
