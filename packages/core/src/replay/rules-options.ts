/** The rule set options of a recorded replay. */

import type { RulesOptions } from '../rules/create.ts';
import type { LazerHitResult, LazerScoreInfo, LazerStatistics, Replay } from './types.ts';

/**
 * The rules of a replay: those of the client that recorded it, for its
 * mods, its version and what tells the release that recorded it, and
 * whether a stable play failed when the replay records that (`recordedFail`),
 * and whether a lazer play went on after failing (`continuesAfterFail`).
 */
export function replayRulesOptions(
  replay: Pick<Replay, 'client' | 'mods' | 'version' | 'timestamp' | 'lazer' | 'lifeBar'>,
): RulesOptions {
  const clientVersion = replay.lazer?.clientVersion;
  const recordedFail = recordedFailOf(replay);
  const continuesAfterFail = replayContinuesAfterFail(replay);
  return {
    client: replay.client,
    mods: replay.mods,
    replayVersion: replay.version,
    playedAt: replay.timestamp,
    ...(clientVersion ? { clientVersion } : {}),
    ...(recordedFail !== null ? { recordedFail } : {}),
    ...(continuesAfterFail ? { continuesAfterFail } : {}),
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

/**
 * Whether a lazer replay's play went on after it failed. A failed
 * single-player play stops, with the statistics of what was judged by then.
 * A failed multiplayer play only gets the rank F and goes on, its statistics
 * counting every judgement. So a replay of rank F whose statistics count as
 * many results as the beatmap has judged objects (`maximum_statistics`) did
 * not stop at its fail.
 *
 * A single-player play that failed on its very last judgement has the same
 * header: it is taken as one that went on. Its judgements, score and grade
 * are the same either way; only the effects of a play that stops (the
 * failure effect, its sound and the flag on the timeline) are not shown.
 */
export function replayContinuesAfterFail(replay: Pick<Replay, 'client' | 'lazer'>): boolean {
  const { lazer } = replay;
  return replay.client === 'lazer' && lazer?.rank === 'F' && countsEveryJudgement(lazer);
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
