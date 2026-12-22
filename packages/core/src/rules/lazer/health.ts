/**
 * Lazer's health bar and failing: the default `OsuHealthProcessor`, or the
 * Classic mod's `OsuLegacyHealthProcessor` (`classic_health`).
 *
 * Ported from osu!lazer's `HealthProcessor`, `DrainingHealthProcessor`,
 * `LegacyDrainingHealthProcessor`, `OsuHealthProcessor`,
 * `OsuLegacyHealthProcessor`, `ModSuddenDeath`, `OsuModSuddenDeath`,
 * `ModPerfect` and `ModEasyWithExtraLives` (Copyright (c) ppy Pty Ltd
 * <contact@ppy.sh>, MIT Licence).
 */

import type { HitObject, ProcessedBeatmap, Spinner } from '../../objects/types.ts';
import { difficultyRange } from '../../beatmap/difficulty.ts';
import { followsBreak } from '../../objects/combo.ts';
import { affectsCombo, isHit } from '../results.ts';
import type { HitResult } from '../results.ts';
import type { HealthProcessor, Judgement } from '../types.ts';
import { affectsAccuracy, isBonus, lazerJudgement, maxResultOf } from './judgements.ts';
import type { LazerJudged, LazerSliderStyle } from './judgements.ts';
import { Tally, perfectPlay } from './tally.ts';
import type { LazerSpinnerRequirement } from './spinner.ts';

/** Health below this after a judgement fails the player (`Precision.AlmostBigger`). */
const FAIL_EPSILON = 1e-7;

/** A mod that may prevent a fail: NF always does; EZ refills health while it has lives left. */
export type LazerFailOverride = 'noFail' | { readonly extraLives: number };

export interface LazerHealthOptions {
  /** The Classic mod's `classic_health`. */
  readonly classicHealth: boolean;
  /** How sliders are judged. */
  readonly sliders: LazerSliderStyle;
  /** SD: fail on a combo break (and with `failOnSliderTail` on a missed tail). */
  readonly suddenDeath: boolean;
  readonly failOnSliderTail: boolean;
  /** PF: fail on anything but the best result of an accuracy or combo result. */
  readonly perfect: boolean;
  /**
   * The mods that may prevent a fail, in the order lazer asks them (it
   * stops at the first that prevents it): NF, or EZ with its extra lives
   * (`retries`).
   */
  readonly failOverrides: readonly LazerFailOverride[];
  /**
   * Accuracy Challenge: fail once the accuracy (or, with
   * `maximumAchievable`, the best accuracy still possible) is below
   * `minimum`. Null without the mod.
   */
  readonly accuracyChallenge: {
    readonly minimum: number;
    readonly maximumAchievable: boolean;
  } | null;
  /** The rotations a spinner asks for and rewards. */
  spinnerRequirement(spinner: Spinner): LazerSpinnerRequirement;
}

/** A nested or top-level object and its best result, as the drain computations go through them. */
interface Simulated {
  readonly judged: LazerJudged;
  /** `GetEndTime()` of the judged object. */
  readonly time: number;
}

/** Lazer's nested objects of `object`, then `object` itself (`EnumerateHitObjects`). */
function judgedObjects(
  object: HitObject,
  spinnerTicks: (spinner: Spinner) => LazerSpinnerRequirement,
): {
  readonly nested: Simulated[];
  readonly self: Simulated;
} {
  const nested: Simulated[] = [];
  switch (object.kind) {
    case 'circle':
      return { nested, self: { judged: 'circle', time: object.time } };
    case 'slider':
      for (const event of object.events) {
        if (event.kind !== 'tail') nested.push({ judged: event.kind, time: event.time });
      }
      nested.push({ judged: 'tail', time: object.endTime });
      return { nested, self: { judged: 'slider', time: object.endTime } };
    case 'spinner': {
      const requirement = spinnerTicks(object);
      // Their times do not matter: they are bonuses, which the drain rate leaves out.
      for (let i = 0; i < requirement.smallBonusSpins; i++) {
        nested.push({ judged: 'spinnerTick', time: object.time });
      }
      for (let i = 0; i < requirement.largeBonusSpins; i++) {
        nested.push({ judged: 'spinnerBonusTick', time: object.time });
      }
      return { nested, self: { judged: 'spinner', time: object.endTime } };
    }
  }
}

/** The health a result of `judged` gives before any multiplier (`getHealthIncreaseFor`). */
function healthIncrease(judged: LazerJudged, result: HitResult, hp: number): number {
  switch (result) {
    case 'smallTickMiss':
    case 'largeTickMiss':
      return difficultyRange(hp, -0.02, -0.075, -0.14);
    case 0:
      return difficultyRange(hp, -0.03, -0.125, -0.2);
    case 'smallTickHit':
      return 0.02;
    case 'sliderTailHit':
    case 'largeTickHit':
      return judged === 'tick' ? 0.015 : 0.02;
    case 50:
      return 0.002;
    case 100:
      return 0.011;
    case 300:
      return 0.03;
    case 'smallBonus':
      return 0.0085;
    case 'largeBonus':
      return 0.01;
    default:
      return 0;
  }
}

/** A stretch of time without drain. */
interface Period {
  readonly start: number;
  readonly end: number;
}

/**
 * The breaks, each widened to the end of the last object before it and
 * the start of the first object after it: nothing drains in them. Breaks
 * between the same two objects are one period, so none overlap.
 */
function noDrainPeriods(beatmap: ProcessedBeatmap): Period[] {
  const widened = beatmap.breaks.map((period) => {
    let start = Number.NEGATIVE_INFINITY;
    let end = Number.POSITIVE_INFINITY;
    for (const object of beatmap.hitObjects) {
      if (object.endTime <= period.startTime) start = object.endTime;
    }
    for (const object of beatmap.hitObjects) {
      if (object.time >= period.endTime) {
        end = object.time;
        break;
      }
    }
    return { start, end };
  });
  widened.sort((a, b) => a.start - b.start);
  const merged: Period[] = [];
  for (const { start, end } of widened) {
    const last = merged.at(-1);
    if (last !== undefined && start <= last.end) {
      merged[merged.length - 1] = { start: last.start, end: Math.max(last.end, end) };
    } else {
      merged.push({ start, end });
    }
  }
  return merged;
}

/** Whether an object starts a combo and ends one, as lazer's health sees it. */
export interface LazerCombo {
  readonly newCombo: boolean;
  readonly lastInCombo: boolean;
}

/**
 * Lazer's combo flags (the legacy decoder's `NewCombo` and
 * `OsuHitObject.UpdateComboInformation`): the first object and the one
 * after a spinner always start a combo, others by their own flag or as the
 * first after a break (a spinner too, though it starts no combo for
 * numbering). An object ends a combo when the next object, not a spinner,
 * starts one; the last object of the beatmap ends none.
 *
 * @internal Exported for its tests.
 */
export function lazerCombos(beatmap: ProcessedBeatmap): LazerCombo[] {
  const objects = beatmap.hitObjects;
  const afterBreak = followsBreak(objects, beatmap.breaks);
  const newCombo = objects.map(
    (object, i) =>
      object.newComboFlag ||
      afterBreak[i]! ||
      (object.kind !== 'spinner' && (i === 0 || objects[i - 1]!.kind === 'spinner')),
  );
  return objects.map((_object, i) => {
    const next = objects[i + 1];
    return {
      newCombo: newCombo[i]!,
      lastInCombo: next !== undefined && next.kind !== 'spinner' && newCombo[i + 1]!,
    };
  });
}

/**
 * Lazer's health. Health is 1 at the start and drains at a fixed rate
 * from the first object to the end of the last, except during breaks;
 * results add or take away health. Draining alone never fails: a
 * judgement that leaves health at 0 does (unless it is a spinner bonus or
 * an ignored slider), and so do SD and PF on what they fail on. NF never
 * fails; EZ restores full health instead, as often as it has extra lives.
 */
export class LazerHealthProcessor implements HealthProcessor {
  private readonly options: LazerHealthOptions;
  private readonly hp: number;
  private readonly drainStart: number;
  private readonly drainEnd: number;
  private readonly periods: readonly Period[];
  private readonly drainRate: number;
  /** The classic processor's multiplier of every gain. */
  private readonly gainMultiplier: number;
  private health = 1;
  private drainedUntil = Number.NEGATIVE_INFINITY;
  /** The lives left of each EZ among `failOverrides`, by its position there. */
  private readonly livesLeft: number[];
  /** Per object: whether it starts a combo and ends one, as lazer sees it (`lazerCombos`). */
  private readonly combos: readonly LazerCombo[];
  /** How the current combo is going: 2 perfect, 1 good, 0 neither (`ComboResult`). */
  private comboResult = 2;
  /** Accuracy Challenge's tallies of the play and of a perfect one. */
  private readonly accuracy: { readonly current: Tally; readonly perfect: Tally } | null;

  constructor(beatmap: ProcessedBeatmap, options: LazerHealthOptions) {
    this.options = options;
    this.hp = Math.fround(beatmap.difficulty.hpDrainRate);
    this.livesLeft = options.failOverrides.map((override) =>
      override === 'noFail' ? 0 : override.extraLives,
    );
    this.combos = lazerCombos(beatmap);
    const first = beatmap.hitObjects[0];
    const last = beatmap.hitObjects.at(-1);
    this.drainStart = first?.time ?? 0;
    this.drainEnd = last?.endTime ?? 0;
    this.periods = noDrainPeriods(beatmap);
    this.accuracy = options.accuracyChallenge
      ? {
          current: new Tally(),
          perfect: perfectPlay(beatmap, {
            sliders: options.sliders,
            spinnerRequirement: options.spinnerRequirement,
          }),
        }
      : null;
    if (options.classicHealth) {
      const { drainRate, multiplier } = this.legacyDrainRate(beatmap);
      this.drainRate = drainRate;
      this.gainMultiplier = multiplier;
    } else {
      this.drainRate = this.drainRateFor(beatmap);
      this.gainMultiplier = 1;
    }
  }

  get value(): number {
    return this.health;
  }

  apply(judgement: Judgement, time: number): boolean {
    this.drain(time);
    const info = lazerJudgement(judgement, this.options.sliders);
    this.health = Math.min(
      1,
      Math.max(0, this.health + this.increase(info.judged, info.result, judgement)),
    );
    // Accuracy Challenge counts every result, whatever else fails.
    const failsChallenge = this.failsAccuracyChallenge(info.result, info.maxResult);
    const fails =
      (!isBonus(info.maxResult) && info.result !== 'ignoreHit' && this.health < FAIL_EPSILON) ||
      this.failsByMods(info.judged, info.result, info.maxResult) ||
      failsChallenge;
    return fails && !this.overridesFail();
  }

  /**
   * Whether a mod prevents the fail (lazer's `PerformFail`, asked of each
   * mod in order until one returns false): NF does; EZ refills health and
   * uses up a life, while it has one.
   */
  private overridesFail(): boolean {
    for (const [i, override] of this.options.failOverrides.entries()) {
      if (override === 'noFail') return true;
      if (this.livesLeft[i]! > 0) {
        this.livesLeft[i]!--;
        this.health = 1;
        return true;
      }
    }
    return false;
  }

  drainTo(time: number): null {
    this.drain(time);
    return null;
  }

  /** Drains from where it last stopped up to `time`, skipping the periods without drain. */
  private drain(time: number): void {
    const from = Math.max(this.drainedUntil, this.drainStart);
    const to = Math.min(time, this.drainEnd);
    if (time > this.drainedUntil) this.drainedUntil = time;
    if (to <= from) return;
    let length = to - from;
    for (const period of this.periods) {
      length -= Math.max(0, Math.min(to, period.end) - Math.max(from, period.start));
    }
    this.health = Math.max(0, this.health - this.drainRate * length);
  }

  /** The health a judgement gives in play. */
  private increase(judged: LazerJudged, result: HitResult, judgement: Judgement): number {
    const base = healthIncrease(judged, result, this.hp);
    if (this.options.classicHealth) {
      const missed = result === 0 || result === 'smallTickMiss' || result === 'largeTickMiss';
      return missed ? base : base * this.gainMultiplier;
    }
    return base + this.comboEnd(judged, result, judgement);
  }

  /**
   * The default processor's gain when a hit ends a combo: 0.07 when the
   * combo had only perfect results, 0.05 when good, 0.03 otherwise. A new
   * combo starts over when its first object (not its first slider point)
   * receives its result, as lazer has it.
   */
  private comboEnd(judged: LazerJudged, result: HitResult, judgement: Judgement): number {
    const combo = judgement.type === 'object' ? this.combos[judgement.object.index]! : null;
    if (combo?.newCombo) this.comboResult = 2;
    if (result === 'largeTickMiss' || result === 100)
      this.comboResult = Math.min(this.comboResult, 1);
    if (result === 50 || result === 0) this.comboResult = 0;
    if (judged === 'tail' && !isHit(result)) this.comboResult = Math.min(this.comboResult, 1);
    if (combo === null || !combo.lastInCombo || !isHit(result)) return 0;
    return [0.03, 0.05, 0.07][this.comboResult]!;
  }

  /** SD, PF and their settings. */
  private failsByMods(judged: LazerJudged, result: HitResult, maxResult: HitResult): boolean {
    const { suddenDeath, failOnSliderTail, perfect } = this.options;
    if (suddenDeath || perfect) {
      if (affectsCombo(result) && !isHit(result)) return true;
      if (failOnSliderTail && judged === 'tail' && !isHit(result)) return true;
    }
    if (!perfect) return false;
    const minResult = minResultOf(maxResult);
    const relevant = (r: HitResult): boolean => affectsAccuracy(r) || affectsCombo(r);
    return (relevant(minResult) || relevant(maxResult) || relevant(result)) && result !== maxResult;
  }

  /** Accuracy Challenge, from the score's accuracy after this result. */
  private failsAccuracyChallenge(result: HitResult, maxResult: HitResult): boolean {
    const challenge = this.options.accuracyChallenge;
    if (challenge === null || this.accuracy === null) return false;
    const { current, perfect } = this.accuracy;
    current.add(result, maxResult);
    const accuracy = challenge.maximumAchievable
      ? current.maximumAccuracy(perfect)
      : current.accuracy;
    return accuracy < challenge.minimum;
  }

  /** `DrainingHealthProcessor.ComputeDrainRate`: a binary search on a play that hits everything. */
  private drainRateFor(beatmap: ProcessedBeatmap): number {
    const increases: { time: number; amount: number }[] = [];
    for (const object of beatmap.hitObjects) {
      const { nested, self } = judgedObjects(object, this.options.spinnerRequirement);
      for (const judged of [...nested, self]) {
        const max = maxResultOf(judged.judged, this.options.sliders);
        if (isBonus(max)) continue;
        increases.push({ time: judged.time, amount: healthIncrease(judged.judged, max, this.hp) });
      }
    }
    if (increases.length <= 1) return 0;
    const target = Math.min(1, Math.max(0, difficultyRange(this.hp, 0.99, 0.9, 0.4)));
    const breaks = beatmap.breaks;
    let adjustment = 1;
    let result = 1;
    while (adjustment > 0) {
      let health = 1;
      let lowest = 1;
      let currentBreak = 0;
      for (let i = 0; i < increases.length; i++) {
        const time = increases[i]!.time;
        let lastTime = i > 0 ? increases[i - 1]!.time : this.drainStart;
        while (currentBreak < breaks.length && breaks[currentBreak]!.endTime <= time) {
          lastTime = time;
          currentBreak++;
        }
        health -= (time - lastTime) * result;
        lowest = Math.min(lowest, health);
        health = Math.min(1, health + increases[i]!.amount);
        if (lowest < 0) break;
      }
      if (Math.abs(lowest - target) <= 0.01) break;
      // Lazer's `int` overflows to a negative number after 31 doublings:
      // that last step still applies, and ends the search.
      adjustment = (adjustment * 2) | 0;
      result += (1 / adjustment) * Math.sign(lowest - target);
    }
    return result;
  }

  /**
   * `LegacyDrainingHealthProcessor.ComputeDrainRate`: the drain rate and the
   * multiplier of every gain, adjusted until a play that hits everything
   * stays high enough.
   */
  private legacyDrainRate(beatmap: ProcessedBeatmap): { drainRate: number; multiplier: number } {
    const hp = this.hp;
    const lowestHpEver = difficultyRange(hp, 0.975, 0.8, 0.3);
    const lowestHpEnd = difficultyRange(hp, 0.99, 0.9, 0.4);
    const recoveryAvailable = difficultyRange(hp, 0.04, 0.02, 0);
    const breaks = beatmap.breaks;
    let multiplier = 1;
    let testDrop = 0.00025;
    if (beatmap.hitObjects.length === 0) return { drainRate: testDrop, multiplier };
    for (;;) {
      let currentHp = 1;
      let uncapped = 1;
      let lowestHp = currentHp;
      let lastTime = this.drainStart;
      let currentBreak = 0;
      let fail = false;
      const reduce = (amount: number): void => {
        uncapped = Math.max(0, uncapped - amount);
        currentHp = Math.max(0, currentHp - amount);
      };
      const increase = (judged: Simulated): void => {
        const max = maxResultOf(judged.judged, this.options.sliders);
        const amount = healthIncrease(judged.judged, max, hp) * multiplier;
        uncapped += amount;
        currentHp = Math.max(0, Math.min(1, currentHp + amount));
      };
      for (const object of beatmap.hitObjects) {
        while (currentBreak < breaks.length && breaks[currentBreak]!.endTime <= object.time) {
          lastTime = object.time;
          currentBreak++;
        }
        reduce(testDrop * (object.time - lastTime));
        lastTime = object.endTime;
        if (currentHp < lowestHp) lowestHp = currentHp;
        if (currentHp <= lowestHpEver) {
          fail = true;
          testDrop *= 0.96;
          break;
        }
        const reduction = testDrop * (object.endTime - object.time);
        const overkill = Math.max(0, reduction - currentHp);
        reduce(reduction);
        const { nested, self } = judgedObjects(object, this.options.spinnerRequirement);
        for (const judged of nested) if (judged.judged !== 'spinnerBonusTick') increase(judged);
        if (overkill > 0 && currentHp - overkill <= lowestHpEver) {
          fail = true;
          testDrop *= 0.96;
          break;
        }
        increase(self);
      }
      if (!fail && currentHp < lowestHpEnd) {
        fail = true;
        testDrop *= 0.94;
        multiplier *= 1.01;
      }
      const recovery = (uncapped - 1) / Math.max(1, beatmap.hitObjects.length);
      if (!fail && recovery < recoveryAvailable) {
        fail = true;
        testDrop *= 0.96;
        multiplier *= 1.01;
      }
      if (!fail && !Number.isFinite(multiplier)) return { drainRate: 0, multiplier: 1 };
      if (!fail) return { drainRate: testDrop, multiplier };
    }
  }
}

/** The worst result of an object whose best is `maxResult` (`Judgement.MinResult`). */
function minResultOf(maxResult: HitResult): HitResult {
  switch (maxResult) {
    case 'smallBonus':
    case 'largeBonus':
    case 'ignoreHit':
    case 'sliderTailHit':
      return 'ignoreMiss';
    case 'smallTickHit':
      return 'smallTickMiss';
    case 'largeTickHit':
      return 'largeTickMiss';
    default:
      return 0;
  }
}
