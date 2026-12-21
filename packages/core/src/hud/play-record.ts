/**
 * The record of a play that the HUD reads its values from: every hit's
 * timing error, the unstable rate after each hit and the judgement counts
 * over time. The input of a playback is fixed, so the whole play is run
 * once in advance (the same run that works out its sounds) and the HUD
 * looks a time up in the record (see `hud-values.ts`): seeking or going
 * backwards shows exactly what playing up to that time would.
 *
 * Which hits count towards the unstable rate, and how it is worked out,
 * follow osu!lazer's `HitEventExtensions` (`AffectsUnstableRate`,
 * `CalculateUnstableRate`) (Copyright (c) ppy Pty Ltd <contact@ppy.sh>,
 * MIT Licence; see THIRD_PARTY_NOTICES.md).
 */

import type { Game } from '../game/game.ts';
import { playFrames } from '../game/playback.ts';
import type { GameEvent, GameFrame, TimingResult } from '../game/types.ts';
import { hitCounts } from '../rules/results.ts';
import type { BaseResult, HitCounts, HitResult, HitStatistics } from '../rules/results.ts';
import type { RulesClient } from '../types.ts';
import { recordHitBins } from './hit-bins.ts';
import type { HitBinRecord } from './hit-bins.ts';
import { recordValues } from './value-record.ts';
import type { ValueEntry } from './value-record.ts';

/** A circle or slider head hit by a click. */
export interface HitRecord {
  /** When it was judged (beatmap ms). */
  readonly time: number;
  /** The click's timing error: beatmap ms, negative when early. */
  readonly offset: number;
  /** The click's timing result: 300, 100 or 50 (lazer's great, ok and meh). */
  readonly result: TimingResult;
}

/** The judgement counts from `time` on. */
export interface CountsEntry {
  readonly time: number;
  readonly counts: Readonly<HitCounts>;
}

export interface PlayRecord {
  /**
   * The circles and slider heads hit, in time order: no misses, ticks,
   * repeats, tails or spinners. These make the hit error bar and the
   * unstable rate, in both clients (lazer's `AffectsUnstableRate`: objects
   * with hit windows, hit).
   */
  readonly hits: readonly HitRecord[];
  /**
   * The unstable rate once `hits[i]` is in, for every `i`: in beatmap time
   * for stable (a DT play shows 1.5 times its real spread), in real time
   * for lazer (since 2023.1130.0), whose errors are divided by the clock
   * rate.
   */
  readonly unstableRates: readonly number[];
  /**
   * The hit error meter's moving average once `hits[i]` is in, for every `i` (beatmap ms,
   * negative when early): each hit moves it a fifth of the way to the hit's timing error.
   */
  readonly averages: readonly number[];
  /**
   * The distribution of the hits' timing errors in bins across the 50 window (`hitBinsAt`), in
   * the unit of `unstableRates`.
   */
  readonly hitBins: HitBinRecord;
  /** The 300s, 100s, 50s and misses so far, at every time they change, in time order. */
  readonly counts: readonly CountsEntry[];
  /** The score after each judgement that changed it, in time order. */
  readonly scores: readonly ValueEntry[];
  /** The combo after each judgement that changed it, in time order. */
  readonly combos: readonly ValueEntry[];
  /**
   * The health whenever it differed from the last sample, taken after each replay frame (the
   * engine drains and rewards health as it processes them), in time order. Style packs smooth
   * the health with it (`transition(hp, …)`).
   */
  readonly health: readonly ValueEntry[];
  /** The health before the first frame. */
  readonly initialHealth: number;
  /** The accuracy whenever it differed from the last sample, taken like `health`. */
  readonly accuracy: readonly ValueEntry[];
  /** The accuracy before the first frame. */
  readonly initialAccuracy: number;
  /** Beatmap ms per real ms (DT, HT and their speed setting). */
  readonly clockRate: number;
  /** The client whose rules judged the play. */
  readonly client: RulesClient;
  /** When the play ended: the last judgement or the fail; null when neither came. */
  readonly endTime: number | null;
}

/** A play and its record. */
export interface RecordedPlay {
  /** Every event of the play, in the order the engine reported them. */
  readonly events: readonly GameEvent[];
  readonly record: PlayRecord;
}

/**
 * Plays `frames` through the fresh engine `game` to the end (`playFrames`)
 * and records what the HUD shows.
 */
export function recordPlay(game: Game, frames: Iterable<GameFrame>): RecordedPlay {
  const initialHealth = game.health;
  const health: ValueEntry[] = [];
  let lastHealth = initialHealth;
  const initialAccuracy = game.accuracy;
  const accuracy: ValueEntry[] = [];
  let lastAccuracy = initialAccuracy;
  const events = playFrames(game, frames, undefined, () => {
    if (game.health !== lastHealth) {
      lastHealth = game.health;
      health.push({ time: game.time, value: lastHealth });
    }
    if (game.accuracy !== lastAccuracy) {
      lastAccuracy = game.accuracy;
      accuracy.push({ time: game.time, value: lastAccuracy });
    }
  });

  const hits: HitRecord[] = [];
  const changes: { time: number; result: BaseResult }[] = [];
  let endTime: number | null = null;
  for (const event of events) {
    if (event.type === 'completed' || event.type === 'failed') {
      endTime ??= event.time;
      continue;
    }
    if (event.type !== 'judgement' && event.type !== 'sliderPoint') continue;
    if (isBaseResult(event.result)) changes.push({ time: event.time, result: event.result });
    if (event.hitOffset === undefined || event.hitResult === undefined) continue;
    hits.push({ time: event.time, offset: event.hitOffset, result: event.hitResult });
  }
  // `Array.prototype.sort` is stable: events of the same time keep their order.
  hits.sort((a, b) => a.time - b.time);
  changes.sort((a, b) => a.time - b.time);
  const { scores, combos } = recordValues(events);

  const rate = game.rules.client === 'lazer' && game.clockRate > 0 ? game.clockRate : 1;
  return {
    events,
    record: {
      hits,
      unstableRates: unstableRates(hits, rate),
      averages: movingAverages(hits),
      hitBins: recordHitBins(hits, game.hitWindows, rate),
      counts: cumulativeCounts(changes),
      scores,
      combos,
      health,
      initialHealth,
      accuracy,
      initialAccuracy,
      clockRate: game.clockRate,
      client: game.rules.client,
      endTime,
    },
  };
}

function isBaseResult(result: HitResult): result is BaseResult {
  return result === 300 || result === 100 || result === 50 || result === 0;
}

/**
 * Ten times the population standard deviation of the timing errors so far,
 * after each hit, with every error divided by `rate`. Welford's online
 * algorithm, as lazer's `CalculateUnstableRate`.
 */
function unstableRates(hits: readonly HitRecord[], rate: number): number[] {
  const rates: number[] = [];
  let count = 0;
  let mean = 0;
  let sumOfSquares = 0;
  for (const hit of hits) {
    count++;
    const value = hit.offset / rate;
    const nextMean = mean + (value - mean) / count;
    sumOfSquares += (value - mean) * (value - nextMean);
    mean = nextMean;
    rates.push(10 * Math.sqrt(sumOfSquares / count));
  }
  return rates;
}

/**
 * The moving average of the timing errors after each hit, as the hit error meters of osu!lazer
 * keep it (`BarHitErrorMeter`, `LegacyBarHitErrorMeter`): it starts at zero and each hit weighs a
 * fifth.
 */
function movingAverages(hits: readonly HitRecord[]): number[] {
  const averages: number[] = [];
  let average = 0;
  for (const hit of hits) {
    average = average * 0.8 + hit.offset * 0.2;
    averages.push(average);
  }
  return averages;
}

/** The counts after each change, in time order. */
function cumulativeCounts(changes: readonly { time: number; result: BaseResult }[]): CountsEntry[] {
  const statistics: HitStatistics = {};
  return changes.map(({ time, result }) => {
    statistics[result] = (statistics[result] ?? 0) + 1;
    return { time, counts: hitCounts(statistics) };
  });
}
