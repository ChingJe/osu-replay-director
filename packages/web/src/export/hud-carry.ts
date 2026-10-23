/**
 * The HUD across a cut of an export (`HudBlend.carry`): with "continue", the numbers the HUD
 * shows run from their values where the earlier segment ended (`from`) to the play's values at
 * the frame, `amount` of the way (0 at the cut, 1 once they have caught up). Pure.
 */

import type { HitCounts } from '@ord/core';
import type { HudState } from '../render/types.ts';

/** The numbers of the HUD that run across a cut. */
export interface HudNumbers {
  readonly score: number;
  readonly accuracy: number;
  readonly combo: number;
  readonly judgements: Readonly<HitCounts>;
}

/** The numbers `hud` shows now (a copy). */
export function hudNumbers(hud: Readonly<HudState>): HudNumbers {
  return {
    score: hud.score,
    accuracy: hud.accuracy,
    combo: hud.combo,
    judgements: { ...hud.judgements },
  };
}

function between(from: number, to: number, amount: number): number {
  return from + (to - from) * amount;
}

/**
 * Sets `hud`'s numbers `amount` (0–1) of the way from `from` to their own values; counts stay
 * whole numbers.
 */
export function carryHud(hud: HudState, from: HudNumbers, amount: number): void {
  const t = Math.min(1, Math.max(0, amount));
  if (t >= 1) return;
  const whole = (a: number, b: number) => Math.round(between(a, b, t));
  hud.score = whole(from.score, hud.score);
  hud.accuracy = between(from.accuracy, hud.accuracy, t);
  hud.combo = whole(from.combo, hud.combo);
  const to = hud.judgements;
  hud.judgements = {
    count300: whole(from.judgements.count300, to.count300),
    count100: whole(from.judgements.count100, to.count100),
    count50: whole(from.judgements.count50, to.count50),
    countMiss: whole(from.judgements.countMiss, to.countMiss),
  };
}
