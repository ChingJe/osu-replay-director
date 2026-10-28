/**
 * Stable's health bar while the engine plays (see `health.ts`), and
 * failing: a judgement that leaves health at 0 fails the player, unless NF
 * is on; with SD any combo break fails, with PF also any 100 or 50.
 * Draining alone never fails: health stays at 0 until the next judgement,
 * which fails the player unless it brings health back up. With EZ the
 * first two such failures spend an extra life instead and restore health.
 * When a replay records whether the play failed, health running out does
 * not fail the player (see `StableHealthOptions.decidesFail`); health still
 * moves, and SD and PF still fail on what they fail on.
 */

import type { HitObject, ProcessedBeatmap } from '../../objects/types.ts';
import { hasMod } from '../../mods.ts';
import type { AppliedMod } from '../../mods.ts';
import { affectsCombo, isHit } from '../results.ts';
import type { HealthProcessor, Judgement } from '../types.ts';
import { MAX_HEALTH, computeDrain, drainBetween, drainSegments, healthChange } from './health.ts';
import type { DrainSegment, HealthMultipliers, HealthResult } from './health.ts';

/** EZ: the times health may run out before the player fails. */
const EASY_EXTRA_LIVES = 2;
/**
 * EZ: the health a spent extra life restores. Stable's documentation gives
 * about 80 %, while osu!lazer's `ModEasyWithExtraLives` restores full
 * health; replays cannot tell the two apart (both give the same results on
 * every EZ replay available), so the documentation's value is kept.
 */
const EASY_REVIVED_HEALTH = 0.8 * MAX_HEALTH;

/** What a judgement means for health; null when it does not change it. */
function healthResult(judgement: Judgement): HealthResult | null {
  switch (judgement.type) {
    case 'object':
      return typeof judgement.result === 'number'
        ? { kind: 'object', result: judgement.result }
        : null;
    case 'sliderPoint':
      return {
        kind: judgement.point.kind === 'tick' ? 'sliderTick' : 'sliderEdge',
        hit: isHit(judgement.result),
      };
    case 'spinnerSpin':
      if (judgement.result === 'smallBonus') return { kind: 'spin', bonus: false };
      if (judgement.result === 'largeBonus') return { kind: 'spin', bonus: true };
      return judgement.result === 'ignoreHit' && judgement.spins > 0.5
        ? { kind: 'spin', bonus: false }
        : null;
  }
}

/** Whether the judgement fails a play with SD (`perfect`: PF). */
function failsSuddenDeath(judgement: Judgement, perfect: boolean): boolean {
  const { result } = judgement;
  if (judgement.type === 'spinnerSpin') return false;
  if (!isHit(result) && affectsCombo(result)) return true;
  return perfect && judgement.type === 'object' && (result === 100 || result === 50);
}

export interface StableHealthOptions {
  readonly mods: readonly AppliedMod[];
  /** Spinners follow the rules of builds before 2019-05-10 (drain is not slowed). */
  readonly oldSpinners: boolean;
  /**
   * Whether health running out fails the player. False when a replay
   * records whether the play failed, which then decides instead. SD and PF
   * fail either way: they fail on a single judgement, which the engine
   * reproduces, not on the approximated health.
   */
  readonly decidesFail: boolean;
  /** The half rotations a spinner needs. */
  spinnerHalfSpins(spinner: HitObject): number;
}

/**
 * Health is derived from its value at the last judgement (the anchor) and
 * the drain since, so it does not depend on how often the engine is
 * advanced. `value` is the fraction of full health.
 */
export class StableHealthProcessor implements HealthProcessor {
  private readonly hp: number;
  private readonly noFail: boolean;
  private readonly suddenDeath: boolean;
  private readonly perfect: boolean;
  private readonly decidesFail: boolean;
  private readonly drainRate: number;
  private readonly multipliers: HealthMultipliers;
  private readonly segments: readonly DrainSegment[];
  private health = MAX_HEALTH;
  private anchor = MAX_HEALTH;
  private anchorTime = Number.NEGATIVE_INFINITY;
  /** 100s, and 50s or misses, of objects in the current combo so far. */
  private comboHundreds = 0;
  private comboBad = 0;
  private livesLeft: number;
  /** Emptied for good (see `empty`). */
  private emptied = false;

  constructor(beatmap: ProcessedBeatmap, options: StableHealthOptions) {
    const { mods } = options;
    this.hp = beatmap.difficulty.hpDrainRate;
    this.noFail = hasMod(mods, 'NF');
    this.perfect = hasMod(mods, 'PF');
    this.suddenDeath = this.perfect || hasMod(mods, 'SD');
    this.decidesFail = options.decidesFail;
    this.livesLeft = hasMod(mods, 'EZ') ? EASY_EXTRA_LIVES : 0;
    const { drainRate, multipliers } = computeDrain(beatmap, options.spinnerHalfSpins);
    this.drainRate = drainRate;
    this.multipliers = multipliers;
    const halfTime = hasMod(mods, 'HT') || hasMod(mods, 'DC');
    this.segments = drainSegments(beatmap, halfTime, options.oldSpinners);
  }

  get value(): number {
    return this.health / MAX_HEALTH;
  }

  apply(judgement: Judgement, time: number): boolean {
    if (this.emptied) return false;
    this.drainTo(time);
    const result = healthResult(judgement);
    let change = result === null ? 0 : healthChange(result, this.hp, this.multipliers);
    if (judgement.type === 'object' && typeof judgement.result === 'number') {
      change += this.comboEnd(judgement.object, judgement.result);
    }
    this.health = Math.min(MAX_HEALTH, Math.max(0, this.health + change));
    this.anchor = this.health;
    this.anchorTime = time;
    if (this.suddenDeath && failsSuddenDeath(judgement, this.perfect)) return true;
    if (this.noFail || result === null || this.health > 0) return false;
    if (this.livesLeft > 0) {
      this.livesLeft--;
      this.health = EASY_REVIVED_HEALTH;
      this.anchor = this.health;
      return false;
    }
    return this.decidesFail;
  }

  empty(): void {
    this.emptied = true;
    this.health = 0;
    this.anchor = 0;
  }

  drainTo(time: number): null {
    if (this.emptied) return null;
    const drained = drainBetween(this.segments, this.anchorTime, time) * this.drainRate;
    this.health = Math.max(0, this.anchor - drained);
    return null;
  }

  /** Counts the result towards its combo; the extra gain when it ends the combo with a hit. */
  private comboEnd(object: HitObject, result: number): number {
    if (result === 100) this.comboHundreds++;
    else if (result !== 300) this.comboBad++;
    if (!object.lastInCombo) return 0;
    const grade = this.comboBad > 0 ? 'other' : this.comboHundreds > 0 ? 'good' : 'perfect';
    this.comboHundreds = 0;
    this.comboBad = 0;
    if (result === 0) return 0;
    return healthChange({ kind: 'comboEnd', grade }, this.hp, this.multipliers);
  }
}
