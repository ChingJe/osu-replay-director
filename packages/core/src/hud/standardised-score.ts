/** The score of a play on lazer's scale of a million, whichever client the play was set on. */

import type { GameEvent } from '../game/types.ts';
import { hasMod, normalizeMods } from '../mods.ts';
import type { AppliedMod } from '../mods.ts';
import type { ProcessedBeatmap, Slider, Spinner } from '../objects/types.ts';
import { classicTail } from '../rules/lazer/judgements.ts';
import { lazerScoreMultiplier } from '../rules/lazer/multipliers.ts';
import { LazerScoreProcessor } from '../rules/lazer/score-processor.ts';
import { lazerSpinnerRequirement } from '../rules/lazer/spinner.ts';
import type { Judgement } from '../rules/types.ts';
import type { RulesClient } from '../types.ts';
import { recordValues } from './value-record.ts';
import type { ValueEntry } from './value-record.ts';

/** What the engine made of a whole play. */
export interface ScoredPlay {
  readonly client: RulesClient;
  readonly beatmap: ProcessedBeatmap;
  readonly mods: readonly AppliedMod[];
  /** Every event of the play, in the order the engine reported them. */
  readonly events: readonly GameEvent[];
}

/**
 * The score after each judgement that changed it, up to the fail of a play that stopped there.
 * A stable play is counted as Classic judges it (a spinner turn that stable gave points for is a
 * small bonus, a bonus turn a large one) with the latest mod multipliers; lazer itself only
 * estimates an imported score from its final results:
 * https://github.com/ppy/osu/blob/master/osu.Game/Database/StandardisedScoreMigrationTools.cs
 */
export function standardisedScores(play: ScoredPlay): readonly ValueEntry[] {
  // The engine goes on missing what falls due during a fail animation (see `failTime`).
  const failed = play.events.findIndex((event) => event.type === 'failed');
  const events = failed < 0 ? play.events : play.events.slice(0, failed);
  return play.client === 'lazer' ? recordValues(events).scores : recounted(play, events);
}

/** `standardisedScores` of `play`, worked out when first asked for. */
export function lazyStandardisedScores(play: ScoredPlay): () => readonly ValueEntry[] {
  let scores: readonly ValueEntry[] | null = null;
  return () => (scores ??= standardisedScores(play));
}

function recounted(play: ScoredPlay, events: readonly GameEvent[]): readonly ValueEntry[] {
  const { beatmap } = play;
  const mods = hasMod(play.mods, 'CL')
    ? play.mods
    : normalizeMods([...play.mods, { acronym: 'CL' }]);
  const processor = new LazerScoreProcessor(beatmap, {
    sliders: 'classic',
    silver: false,
    multiplier: lazerScoreMultiplier(mods, true, beatmap.baseDifficulty),
    roundOnce: false,
    spinnerRequirement: (spinner) =>
      lazerSpinnerRequirement(spinner, beatmap.difficulty.overallDifficulty),
  });
  const scores: ValueEntry[] = [];
  let latest = Number.NEGATIVE_INFINITY;
  for (const event of events) {
    const judgement = judgementOf(beatmap, event);
    if (judgement === null) continue;
    latest = Math.max(latest, event.time);
    processor.apply(judgement);
    if (processor.score !== (scores.at(-1)?.value ?? 0)) {
      scores.push({ time: latest, value: processor.score });
    }
  }
  return scores;
}

/** The judgement `event` reports, as Classic counts it; null for any other event. */
function judgementOf(beatmap: ProcessedBeatmap, event: GameEvent): Judgement | null {
  if (event.type === 'judgement') {
    const object = beatmap.hitObjects[event.objectIndex]!;
    return { type: 'object', object, result: event.result };
  }
  if (event.type === 'sliderPoint') {
    const slider = beatmap.hitObjects[event.objectIndex] as Slider;
    const point = slider.events[event.eventIndex]!;
    const result = point.kind === 'tail' ? classicTail(event.hit) : event.result;
    return { type: 'sliderPoint', slider, point, result };
  }
  if (event.type === 'spinnerSpin') {
    const spinner = beatmap.hitObjects[event.objectIndex] as Spinner;
    const { spins, bonus } = event;
    const scored = event.scoreGained > 0 ? 'smallBonus' : 'ignoreHit';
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
