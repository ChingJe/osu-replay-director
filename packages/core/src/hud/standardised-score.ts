/** The score of a play on lazer's scale of a million, whichever client the play was set on. */

import type { GameEvent } from '../game/types.ts';
import { hasMod, normalizeMods } from '../mods.ts';
import type { ProcessedBeatmap, Slider, Spinner } from '../objects/types.ts';
import { classicTail } from '../rules/lazer/judgements.ts';
import { lazerScoreMultiplier } from '../rules/lazer/multipliers.ts';
import { LazerScoreProcessor } from '../rules/lazer/score-processor.ts';
import { lazerSpinnerRequirement } from '../rules/lazer/spinner.ts';
import type { Judgement, RuleSet, ScoreProcessor } from '../rules/types.ts';
import type { RulesClient } from '../types.ts';
import type { ValueEntry } from './value-record.ts';

/** What the engine made of a whole play. */
export interface ScoredPlay {
  /** The rules the play was run by. */
  readonly rules: RuleSet;
  readonly beatmap: ProcessedBeatmap;
  /** Every event of the play, in the order the engine reported them. */
  readonly events: readonly GameEvent[];
}

/**
 * The score after each judgement that changed it, up to the fail of a play that stopped there,
 * with today's mod multipliers. A stable play is counted as Classic judges it; lazer itself only
 * estimates an imported score from its final results:
 * https://github.com/ppy/osu/blob/master/osu.Game/Database/StandardisedScoreMigrationTools.cs
 */
export function standardisedScores(play: ScoredPlay): readonly ValueEntry[] {
  const { beatmap, rules } = play;
  const processor = rules.createNewestScoreProcessor?.(beatmap) ?? classicProcessor(play);
  // The engine goes on missing what falls due during a fail animation (see `failTime`).
  const failed = play.events.findIndex((event) => event.type === 'failed');
  const scores: ValueEntry[] = [];
  let latest = Number.NEGATIVE_INFINITY;
  for (const event of failed < 0 ? play.events : play.events.slice(0, failed)) {
    const judgement = judgementOf(beatmap, rules.client, event);
    if (judgement === null) continue;
    latest = Math.max(latest, event.time);
    processor.apply(judgement);
    if (processor.score !== (scores.at(-1)?.value ?? 0)) {
      scores.push({ time: latest, value: processor.score });
    }
  }
  return scores;
}

/** `standardisedScores` of `play`, worked out when first asked for. */
export function lazyStandardisedScores(play: ScoredPlay): () => readonly ValueEntry[] {
  let scores: readonly ValueEntry[] | null = null;
  return () => (scores ??= standardisedScores(play));
}

/** What counts a stable play: lazer's processor with the Classic mod added. */
function classicProcessor({ beatmap, rules }: ScoredPlay): ScoreProcessor {
  const mods = hasMod(rules.mods, 'CL')
    ? rules.mods
    : normalizeMods([...rules.mods, { acronym: 'CL' }]);
  return new LazerScoreProcessor(beatmap, {
    sliders: 'classic',
    silver: false,
    multiplier: lazerScoreMultiplier(mods, true, beatmap.baseDifficulty),
    roundOnce: false,
    spinnerRequirement: (spinner) =>
      lazerSpinnerRequirement(spinner, beatmap.difficulty.overallDifficulty),
  });
}

/** The judgement `event` of a play of `client` reports, as lazer counts it; null for any other. */
function judgementOf(
  beatmap: ProcessedBeatmap,
  client: RulesClient,
  event: GameEvent,
): Judgement | null {
  if (event.type === 'judgement') {
    const object = beatmap.hitObjects[event.objectIndex]!;
    return { type: 'object', object, result: event.result };
  }
  if (event.type === 'sliderPoint') {
    const slider = beatmap.hitObjects[event.objectIndex] as Slider;
    const point = slider.events[event.eventIndex]!;
    const classic = client === 'stable' && point.kind === 'tail';
    return {
      type: 'sliderPoint',
      slider,
      point,
      result: classic ? classicTail(event.hit) : event.result,
    };
  }
  if (event.type === 'spinnerSpin') {
    const spinner = beatmap.hitObjects[event.objectIndex] as Spinner;
    const { spins, bonus } = event;
    // Every turn lazer reports is a bonus; stable also reports turns that gave nothing.
    const scored = client === 'lazer' || event.scoreGained > 0 ? 'smallBonus' : 'ignoreHit';
    return {
      type: 'spinnerSpin',
      spinner,
      spins,
      bonus,
      result: bonus ? 'largeBonus' : scored,
    };
  }
  return null;
}
