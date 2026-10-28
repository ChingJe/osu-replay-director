/** The rule set options of a recorded replay. */

import type { RulesOptions } from '../rules/create.ts';
import type { Replay } from './types.ts';

/**
 * The rules of a replay: those of the client that recorded it, for its
 * mods, its version and what tells the release that recorded it, and
 * whether the play failed when the replay records that (`recordedFail`).
 */
export function replayRulesOptions(
  replay: Pick<Replay, 'client' | 'mods' | 'version' | 'timestamp' | 'lazer' | 'lifeBar'>,
): RulesOptions {
  const clientVersion = replay.lazer?.clientVersion;
  const recordedFail = recordedFailOf(replay);
  return {
    client: replay.client,
    mods: replay.mods,
    replayVersion: replay.version,
    playedAt: replay.timestamp,
    ...(clientVersion ? { clientVersion } : {}),
    ...(recordedFail !== null ? { recordedFail } : {}),
  };
}

/**
 * Whether a stable replay's play failed, from its life bar graph: stable
 * stops recording the frames when the player fails, and the graph (health
 * every two seconds or so) then ends at 0. A play that passes ends with its
 * last objects judged, at more than 0 unless a judgement left health there,
 * which would have failed it; NF never fails. Null when the replay does not
 * tell: a lazer replay, or a stable replay without a graph (as the osu! API
 * serves them).
 */
function recordedFailOf(replay: Pick<Replay, 'client' | 'mods' | 'lifeBar'>): boolean | null {
  const last = replay.lifeBar.at(-1);
  if (replay.client !== 'stable' || last === undefined) return null;
  if (replay.mods.some((mod) => mod.acronym === 'NF')) return false;
  return last.health === 0;
}
