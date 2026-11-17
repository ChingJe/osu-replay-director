/** The rule set options of a recorded replay. */

import type { RulesOptions } from '../rules/create.ts';
import type { LazerHitResult, LazerScoreInfo, LazerStatistics, Replay } from './types.ts';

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
 * Whether the play failed, as far as the replay records it; null when it
 * does not tell.
 *
 * A stable replay's life bar graph: stable stops recording the frames when
 * the player fails, and the graph (health every two seconds or so) then
 * ends at 0. A play that passes ends with its last objects judged, at more
 * than 0 unless a judgement left health there, which would have failed it;
 * NF never fails. Null for a stable replay without a graph (as the osu! API
 * serves them).
 *
 * A lazer replay: a failed single-player play stops, with the statistics of
 * what was judged by then. A failed multiplayer play only gets the rank F
 * and goes on, its statistics counting every judgement. So a replay of rank
 * F whose statistics count as many results as the beatmap has judged
 * objects (`maximum_statistics`) did not stop at its fail: false. A play
 * that failed at its very last judgement looks the same, and is judged the
 * same either way. Null for other lazer replays: health decides.
 */
function recordedFailOf(
  replay: Pick<Replay, 'client' | 'mods' | 'lifeBar' | 'lazer'>,
): boolean | null {
  if (replay.client === 'lazer') {
    const { lazer } = replay;
    return lazer?.rank === 'F' && countsEveryJudgement(lazer) ? false : null;
  }
  const last = replay.lifeBar.at(-1);
  if (last === undefined) return null;
  if (replay.mods.some((mod) => mod.acronym === 'NF')) return false;
  return last.health === 0;
}

/** The results that make up a play's accuracy, in lazer's names. */
const ACCURACY_RESULTS: readonly LazerHitResult[] = ['great', 'ok', 'meh', 'miss'];

/** Whether the statistics hold a result for each object the play could judge (`maximumStatistics`). */
function countsEveryJudgement(lazer: LazerScoreInfo): boolean {
  const sum = (statistics: LazerStatistics): number =>
    ACCURACY_RESULTS.reduce((total, result) => total + (statistics[result] ?? 0), 0);
  const maximum = sum(lazer.maximumStatistics);
  return maximum > 0 && sum(lazer.statistics) === maximum;
}
