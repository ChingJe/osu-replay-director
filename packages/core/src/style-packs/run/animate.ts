/**
 * Keyframe animation as a function of the play's time: which animations of a node are running at
 * a time, how far each has got, and the value of each animated property there. An animation
 * started by an event runs from the event's latest happening (`on`); one with a condition
 * (`while`) loops with the play time as its clock. Nothing is kept between frames, so any time
 * gives the same values however it was reached.
 */

import type { Easing } from './easing.ts';
import { mixColours, isColour } from './values.ts';
import type { CompiledAnimation, PropertyStops, PropEvaluator, Raw, Share } from './program.ts';
import { glideTimeOf } from './scope.ts';
import type { EvalScope } from './scope.ts';
import type { Item } from './values.ts';

/** How far an animation has got at the scope's time; null when it is not running. */
export interface AnimationState {
  /** 0–1 across the whole duration (one iteration). */
  readonly progress: number;
  /** What the event that started it carries (null for a condition). */
  readonly event: Item | null;
}

/** The state of `animation` at `scope.time`, or null when it does not run then. */
export function animationState(
  animation: CompiledAnimation,
  scope: EvalScope,
): AnimationState | null {
  const duration = animation.duration(scope);
  if (typeof duration !== 'number' || !(duration > 0)) return null;
  const { play } = scope;
  if (animation.on === null) {
    if (animation.condition?.(scope) !== true) return null;
    const clock = scope.time / (play?.clockRate ?? 1);
    return { progress: (((clock % duration) + duration) % duration) / duration, event: null };
  }
  const event = play?.lastEvent(animation.on, scope.time) ?? null;
  if (play === null || event === null) return null;
  const delay = animation.delay?.(scope);
  // Past the end of the play it goes on to its end, as a glide does (`glideTimeOf`).
  const elapsed = play.elapsed(event, glideTimeOf(scope)) - (typeof delay === 'number' ? delay : 0);
  if (elapsed < 0 || elapsed >= duration * animation.iterations) return null;
  return { progress: (elapsed / duration) % 1, event: event.data };
}

function isShare(value: unknown): value is Share {
  return typeof value === 'object' && value !== null && 'share' in value;
}

/** A geometry value as pixels of a parent `dimension` pixels wide (or high). */
export function resolveShare(value: Raw, dimension: number): Raw {
  return isShare(value) ? value.share * dimension : value;
}

/** The value `t` of the way from `a` to `b`: numbers, colours and lists or objects of them glide; anything else switches at the end. */
function interpolate(a: Raw, b: Raw, t: number): Raw {
  if (typeof a === 'number' && typeof b === 'number') return a + (b - a) * t;
  if (isColour(a) && isColour(b)) return mixColours(a, b, t);
  if (Array.isArray(a) && Array.isArray(b) && a.length === b.length) {
    return a.map((entry: Raw, index: number) => interpolate(entry, b[index], t));
  }
  if (typeof a === 'number' && Array.isArray(b)) {
    return b.map((entry: Raw) => interpolate(a, entry, t));
  }
  if (Array.isArray(a) && typeof b === 'number') {
    return a.map((entry: Raw) => interpolate(entry, b, t));
  }
  if (
    typeof a === 'object' &&
    a !== null &&
    typeof b === 'object' &&
    b !== null &&
    !Array.isArray(a) &&
    !isColour(a)
  ) {
    // Fields only one side has (a keyframe that writes the border's colour but not its width)
    // keep the value of the side that has them.
    const result: Record<string, Raw> = { ...(a as Record<string, Raw>) };
    for (const key of Object.keys(b)) {
      const from = (a as Record<string, Raw>)[key];
      result[key] =
        from === undefined
          ? (b as Record<string, Raw>)[key]
          : interpolate(from, (b as Record<string, Raw>)[key], t);
    }
    return result;
  }
  return t < 1 ? a : b;
}

/**
 * The value of an animated property at `progress` (0–1 of the whole animation). A keyframe set
 * that does not write 0% or 100% starts or ends at `base`, the node's own value (when it has
 * none, at the nearest keyframe). The easing applies between each pair of neighbouring
 * keyframes.
 */
export function sampleProperty(
  stops: PropertyStops,
  progress: number,
  easing: Easing,
  base: Raw,
  dimension: number,
  scope: EvalScope,
): Raw {
  type Stop = { offset: number; evaluate: PropEvaluator };
  const list: Stop[] = [...stops.stops];
  if (base !== undefined) {
    if (list[0]!.offset > 0) list.unshift({ offset: 0, evaluate: () => base });
    if (list[list.length - 1]!.offset < 1) list.push({ offset: 1, evaluate: () => base });
  }
  const value = (stop: Stop): Raw => resolveShare(stop.evaluate(scope), dimension);
  if (progress <= list[0]!.offset) return value(list[0]!);
  for (let i = 0; i + 1 < list.length; i++) {
    const from = list[i]!;
    const to = list[i + 1]!;
    if (progress > to.offset) continue;
    const span = to.offset - from.offset;
    const local = span <= 0 ? 1 : (progress - from.offset) / span;
    return interpolate(value(from), value(to), easing(local));
  }
  return value(list[list.length - 1]!);
}
