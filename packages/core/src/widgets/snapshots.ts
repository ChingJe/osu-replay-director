/**
 * The judgement snapshots `pp.play` computes a play's pp from: the statistics osu!lazer keeps
 * of a score (`ScoreInfo.Statistics`), counted from the engine's events.
 *
 * The engine judges by the rules of the client that made the play and reports lazer's results
 * for them (see `HitResult`), so most results are counted as they are. One differs: stable
 * judges a slider's tail as a combo point (`sliderTailHit`, or `ignoreMiss` when missed), while
 * a stable replay carries Classic (`CL`), whose sliders judge the tail as a small tick
 * (`LegacyTailJudgement`, osu!lazer's `SliderTailCircle`; Copyright (c) ppy Pty Ltd
 * <contact@ppy.sh>, MIT Licence), and the calculator reads the tails by that. Stable's heads,
 * ticks and repeats are already large ticks, as Classic judges them. A play by stable's rules
 * without Classic (Auto) keeps stable's tails, which are lazer's own without the mod.
 */

import type { ScoreSnapshot, ScoreStatistics } from '../api-performance.ts';
import type { GameEvent } from '../game/types.ts';
import { hasMod } from '../mods.ts';
import type { AppliedMod } from '../mods.ts';
import type { ProcessedBeatmap } from '../objects/types.ts';
import type { HitResult } from '../rules/results.ts';
import type { RulesClient } from '../types.ts';

/** The statistic a result counts towards; null for those `ScoreStatistics` does not keep. */
function statisticOf(result: HitResult): keyof ScoreStatistics | null {
  switch (result) {
    case 300:
      return 'great';
    case 100:
      return 'ok';
    case 50:
      return 'meh';
    case 0:
      return 'miss';
    case 'largeTickHit':
    case 'largeTickMiss':
    case 'smallTickHit':
    case 'smallTickMiss':
    case 'sliderTailHit':
      return result;
    // Slider bodies (lazer without Classic), a missed tail that keeps the combo, spinner
    // bonuses: lazer keeps them, but the calculator reads none of them.
    case 'ignoreHit':
    case 'ignoreMiss':
    case 'smallBonus':
    case 'largeBonus':
      return null;
  }
}

/** A stable tail as Classic judges it: a small tick. */
function classicTail(hit: boolean): HitResult {
  return hit ? 'smallTickHit' : 'smallTickMiss';
}

function emptyStatistics(): ScoreStatistics {
  return {
    great: 0,
    ok: 0,
    meh: 0,
    miss: 0,
    largeTickHit: 0,
    largeTickMiss: 0,
    smallTickHit: 0,
    smallTickMiss: 0,
    sliderTailHit: 0,
  };
}

/**
 * One snapshot per `judgement` event (a circle, a whole slider or a spinner judged), with
 * everything judged up to and with it; see `scoreSnapshots`. The beatmap is not read: the
 * events name every point they judge.
 */
export function judgementSnapshots(
  events: readonly GameEvent[],
  _beatmap: ProcessedBeatmap,
  client: RulesClient,
  mods: readonly AppliedMod[],
): ScoreSnapshot[] {
  const classicTails = client === 'stable' && hasMod(mods, 'CL');
  // ScoreV2 replaces stable's score, which the calculator would read as ScoreV1.
  const legacyScore = classicTails && !hasMod(mods, 'SV2');
  const statistics = emptyStatistics();
  const snapshots: ScoreSnapshot[] = [];
  let objects = 0;
  let maxCombo = 0;
  let score = 0;
  const count = (result: HitResult): void => {
    const statistic = statisticOf(result);
    if (statistic !== null) statistics[statistic]++;
  };
  for (const event of events) {
    switch (event.type) {
      case 'sliderPoint':
        score += event.scoreGained;
        maxCombo = Math.max(maxCombo, event.combo);
        count(classicTails && event.kind === 'tail' ? classicTail(event.hit) : event.result);
        break;
      case 'spinnerSpin':
        score += event.scoreGained;
        break;
      case 'judgement': {
        score += event.scoreGained;
        maxCombo = Math.max(maxCombo, event.combo);
        count(event.result);
        objects++;
        const snapshot: ScoreSnapshot = {
          time: event.time,
          objects,
          maxCombo,
          statistics: { ...statistics },
        };
        if (legacyScore) snapshot.legacyTotalScore = score;
        snapshots.push(snapshot);
        break;
      }
      default:
        break;
    }
  }
  return snapshots;
}
