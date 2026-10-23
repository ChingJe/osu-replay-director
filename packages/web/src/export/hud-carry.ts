/**
 * The HUD across a cut of an export (`HudBlend.carry`): with "continue", the numbers the HUD
 * shows run from their values where the earlier segment ended (`from`) to the play's values at
 * the frame, `amount` of the way (0 at the cut, 1 once they have caught up). That holds for the
 * skin's and our own counters (score, accuracy, combo, health, judgement counts) and for the
 * information widgets' numbers (pp, stars, their health); what tells where the play is (the
 * progress, the tempo, the strain graph's position) and the leaderboard's places do not run.
 * Pure.
 */

import type { HitCounts, WidgetFrame } from '@ord/core';
import type { HudState } from '../render/types.ts';

/** The numbers of the HUD that run across a cut. */
export interface HudNumbers {
  readonly score: number;
  readonly accuracy: number;
  readonly combo: number;
  readonly health: number;
  readonly judgements: Readonly<HitCounts>;
  /** The widgets' numbers; null while the widgets show nothing. */
  readonly widgets: {
    readonly stars: number | null;
    readonly pp: number | null;
    readonly health: number;
  } | null;
}

/** The numbers `hud` shows now (a copy). */
export function hudNumbers(hud: Readonly<HudState>): HudNumbers {
  const widgets = hud.widgets ?? null;
  return {
    score: hud.score,
    accuracy: hud.accuracy,
    combo: hud.combo,
    health: hud.health,
    judgements: { ...hud.judgements },
    widgets:
      widgets === null
        ? null
        : { stars: widgets.stars, pp: widgets.pp.current, health: widgets.health },
  };
}

function between(from: number, to: number, amount: number): number {
  return from + (to - from) * amount;
}

/** `to` run from `from`, or `to` as it is when either is unknown. */
function maybeBetween(from: number | null, to: number | null, amount: number): number | null {
  return from === null || to === null ? to : between(from, to, amount);
}

/** The widgets' numbers `amount` of the way from `from`, in a copy of `frame`. */
function carriedWidgets(
  frame: WidgetFrame,
  from: NonNullable<HudNumbers['widgets']>,
  amount: number,
): WidgetFrame {
  return {
    ...frame,
    stars: maybeBetween(from.stars, frame.stars, amount),
    pp: { ...frame.pp, current: maybeBetween(from.pp, frame.pp.current, amount) },
    health: between(from.health, frame.health, amount),
  };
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
  hud.health = between(from.health, hud.health, t);
  const to = hud.judgements;
  hud.judgements = {
    count300: whole(from.judgements.count300, to.count300),
    count100: whole(from.judgements.count100, to.count100),
    count50: whole(from.judgements.count50, to.count50),
    countMiss: whole(from.judgements.countMiss, to.countMiss),
  };
  if (hud.widgets && from.widgets) hud.widgets = carriedWidgets(hud.widgets, from.widgets, t);
}
