/**
 * What an expression is evaluated against: the frame's values, the pack's parameters, the
 * theme, the box, and inside `repeat` or keyframes the item and the event. Built fresh for
 * each frame by the renderer; nothing in it outlives the frame.
 */

import type { PackPlayData } from './play-data.ts';
import type { Item, Value } from './values.ts';

export interface EvalScope {
  /** The values the pack reads, by name (`hp`, `windows.hit50`, …). */
  readonly values: ReadonlyMap<string, Value>;
  /** The parameters, by key. */
  readonly params: ReadonlyMap<string, Value>;
  /** The theme's colours and fonts, by name (`theme.accent`). */
  readonly theme: ReadonlyMap<string, Value>;
  /** The pack's natural box (the element's actual box when it fills it). */
  readonly box: { readonly width: number; readonly height: number };
  /** Beatmap ms. */
  readonly time: number;
  readonly play: PackPlayData | null;
  /** The value of the variable `name` for this frame (worked out once). */
  variable(name: string): Value;
  /** Inside a `repeat`: the item (null for a count) and its place. */
  item: Item | null;
  index: number;
  count: number;
  /** Inside keyframes started by an event: what the event carries. */
  event: Item | null;
}

export type Evaluator = (scope: EvalScope) => Value;
