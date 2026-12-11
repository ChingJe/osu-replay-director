/**
 * What the helper's `pp.scores` gets for a replay of the library: the judgement counts osu!lazer
 * would hold for the play (`ScoreStatistics`), from what the replay file says.
 */
import type { LazerScoreInfo, LazerStatistics, ReplayInfo, ScoreStatistics } from '@ord/core';
import type { PpScore } from '../helper/protocol.ts';

/** The counts of a play as stable's header gives them: tick and tail fields 0. */
function headerStatistics(counts: ReplayInfo['counts']): ScoreStatistics {
  return {
    great: counts.n300,
    ok: counts.n100,
    meh: counts.n50,
    miss: counts.miss,
    largeTickHit: 0,
    largeTickMiss: 0,
    smallTickHit: 0,
    smallTickMiss: 0,
    sliderTailHit: 0,
  };
}

/** The statistics a lazer replay file stores (lazer's names in snake case), as `ScoreStatistics`. */
function lazerStatistics(statistics: LazerStatistics): ScoreStatistics {
  return {
    great: statistics.great ?? 0,
    ok: statistics.ok ?? 0,
    meh: statistics.meh ?? 0,
    miss: statistics.miss ?? 0,
    largeTickHit: statistics.large_tick_hit ?? 0,
    largeTickMiss: statistics.large_tick_miss ?? 0,
    smallTickHit: statistics.small_tick_hit ?? 0,
    smallTickMiss: statistics.small_tick_miss ?? 0,
    sliderTailHit: statistics.slider_tail_hit ?? 0,
  };
}

/**
 * Stable's total score (ScoreV1) when osu!lazer's calculator should estimate the play's slider
 * breaks from it: for a stable replay, whose mods include Classic and not ScoreV2 (whose total
 * is not ScoreV1). Undefined otherwise.
 */
function legacyTotalScore(
  replay: Pick<ReplayInfo, 'client' | 'mods' | 'score'>,
): number | undefined {
  if (replay.client !== 'stable') return undefined;
  const acronyms = new Set(replay.mods.map((mod) => mod.acronym));
  return acronyms.has('CL') && !acronyms.has('SV2') ? replay.score : undefined;
}

/**
 * Whether a play ended before its end (osu! gives such plays no pp): lazer's grade says F, or,
 * without a grade, the header judges fewer objects than the beatmap has. Every hit object of a
 * finished play gets one of the header's four judgements, in stable and in lazer alike.
 */
export function isUnfinishedPlay(
  replay: Pick<ReplayInfo, 'counts' | 'rank'>,
  objectCount: number,
): boolean {
  if (replay.rank !== undefined) return replay.rank === 'F';
  const { n300, n100, n50, miss } = replay.counts;
  return n300 + n100 + n50 + miss < objectCount;
}

/**
 * What `pp.scores` gets for a replay of the library: the header's counts (and, with Classic and
 * without ScoreV2, the total score) for a stable replay; the full statistics of the score data
 * for a lazer replay, with the maximum statistics when the file stores them (older lazer
 * replays store none). `lazer` is the replay file's score data, unused for stable replays; the type allows null for a
 * lazer replay too, which would fall back to the header's counts (the service never asks for it:
 * a lazer replay without score data gets no input).
 */
export function scoreInput(
  replay: Pick<ReplayInfo, 'client' | 'mods' | 'score' | 'counts' | 'maxCombo'>,
  file: string,
  lazer: LazerScoreInfo | null,
): PpScore {
  const base = { path: file, mods: replay.mods, maxCombo: replay.maxCombo };
  if (replay.client === 'stable' || lazer === null) {
    const total = legacyTotalScore(replay);
    return {
      ...base,
      statistics: headerStatistics(replay.counts),
      ...(total === undefined ? {} : { legacyTotalScore: total }),
    };
  }
  const maximum = lazerStatistics(lazer.maximumStatistics);
  return {
    ...base,
    statistics: lazerStatistics(lazer.statistics),
    ...(Object.values(maximum).some((count) => count > 0) ? { maximumStatistics: maximum } : {}),
  };
}
