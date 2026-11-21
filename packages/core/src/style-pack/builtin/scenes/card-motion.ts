/**
 * How the elements of a card enter. An element's progress is a function of the card's time
 * alone: linear from its delay over its duration, put through a cubic ease-out (`entrance`), the
 * same for every property it moves (its opacity, its offset, its scale), so that a frame is the
 * same however the card was reached. The progress is a variable of the pack, one for each
 * delay and duration the card uses.
 *
 * The entrances are written as expressions of `scene.time`, not as `keyframes` on `scene.enter`.
 * An animation that has not started (it waits for its delay) or has ended is not running, and a
 * property then has the value the node itself is written with; a delayed element would be fully
 * there before its delay and an entrance could not hold its start (hidden) and its end (shown)
 * at once. An expression is the same at every time, and it is the sum the cards were always
 * drawn with (`(1 - progress) * distance`), where keyframes mix as `a + (b - a) * progress`,
 * which can differ in the last bit.
 */

import { num } from './card-expression.ts';
import type { CardEffect, CardMotion } from './card-spec.ts';

/** How far a rising element starts below its place, and a sliding one beside it, in pixels. */
const RISE_PX = 34;
const SLIDE_PX = 50;

/** The name of the variable that holds the progress of `motion`. */
export function progressName(motion: Pick<CardMotion, 'delay' | 'duration'>): string {
  return `m${motion.delay}d${motion.duration}`;
}

/** The variables of the pack for the motions of `motions`, by name. */
export function progressVars(
  motions: readonly Pick<CardMotion, 'delay' | 'duration'>[],
): Record<string, string> {
  const vars: Record<string, string> = {};
  for (const motion of motions) {
    vars[progressName(motion)] =
      `ease((scene.time - ${num(motion.delay)}) / ${num(motion.duration)}, out-cubic)`;
  }
  return vars;
}

/** The properties of a node that make it enter by `motion`; a slide goes in from `from`. */
export function entranceProperties(
  motion: Pick<CardMotion, 'delay' | 'duration' | 'effect'>,
  from: 'left' | 'right',
): Record<string, unknown> {
  const progress = `var(--${progressName(motion)})`;
  const effect: CardEffect = motion.effect;
  const properties: Record<string, unknown> = { opacity: progress };
  if (effect === 'rise') properties.translate = [0, `(1 - ${progress}) * ${RISE_PX}`];
  else if (effect === 'slide') {
    properties.translate = [`${from === 'right' ? '' : '-'}(1 - ${progress}) * ${SLIDE_PX}`, 0];
  } else if (effect === 'scale') properties.scale = `0.94 + 0.06 * ${progress}`;
  return properties;
}
