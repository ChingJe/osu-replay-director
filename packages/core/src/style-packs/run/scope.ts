/**
 * What an expression is evaluated against: the frame's values, the pack's parameters, the
 * theme, the box, and inside `repeat` or keyframes the item and the event. Built fresh for
 * each frame by the renderer; nothing in it outlives the frame.
 */

import type { FollowFrame } from './follow.ts';
import type { MoveTable } from './moves.ts';
import type { ListHistory, PackPlayData } from './play-data.ts';
import type { SideName } from '../sided-names.ts';
import type { Item, Value } from './values.ts';

/** The glides worked out for each repeat that moves its items, kept for as long as the history is the same. */
export type MoveTables = Map<
  object,
  { readonly history: ListHistory; readonly table: MoveTable | null }
>;

export interface PolygonPoints {
  readonly outline: number[];
  /** Without what `before` and `after` add. */
  readonly line: number[];
}

export type PointsMemos = Map<
  object,
  {
    readonly list: Value;
    readonly read: readonly Value[];
    readonly points: PolygonPoints;
    /** What working the points out counted towards `framePoints`, counted again when they are used. */
    readonly charged: number;
  }
>;

/** A point of a polygon. */
export interface Point {
  readonly x: number;
  readonly y: number;
}

/** The cursor an element reads: where it is on the playfield at the frame, −1 to 1 on each axis. */
export interface PackCursor {
  readonly x: number;
  readonly y: number;
  /** The weighted average of `axis` over the last `ms` of real time (see `cursorSmooth`). */
  smooth(axis: 'x' | 'y', ms: number): number;
}

/** The play on one side of a comparison. */
export interface ScopeSide {
  readonly play: PackPlayData | null;
  /** Beatmap ms; goes on past the end of the play. */
  readonly glideTime: number;
}

export interface EvalScope {
  /** Kept between frames by the renderer (nothing a frame evaluates changes it). */
  readonly moveTables?: MoveTables;
  readonly pointsMemos?: PointsMemos;
  /** The values the pack reads, by name (`hp`, `hitWindow.meh`, …). */
  readonly values: ReadonlyMap<string, Value>;
  /** The parameters, by key. */
  readonly params: ReadonlyMap<string, Value>;
  /** The theme's colours and fonts, by name (`theme.accent`). */
  readonly theme: ReadonlyMap<string, Value>;
  /** The pack's natural box (the element's actual box when it fills it). */
  readonly box: { readonly width: number; readonly height: number };
  /** Beatmap ms. */
  readonly time: number;
  /** Beatmap ms `glideTimeOf` gives, where not `time`. */
  readonly glideTime?: number | undefined;
  readonly play: PackPlayData | null;
  /** What the names with a side (`left.pp`) are of; absent or null on an element of one play. */
  readonly sides?: Readonly<Record<SideName, ScopeSide>> | null;
  /** The value of the variable `name` for this frame (worked out once). */
  variable(name: string): Value;
  /** Inside a `repeat`: the item (null for a count) and its place. */
  item: Item | null;
  index: number;
  count: number;
  /** Inside a `repeat` that moves its items: where the item is now, in places (see `moves.ts`). */
  slot: number;
  /** The window of a leaderboard that follows the play, for this frame; null without one. */
  follow: FollowFrame | null;
  /** In the `before` and `after` points of a polygon: its first and last point. */
  ends: { readonly first: Point; readonly last: Point } | null;
  /** Inside keyframes started by an event: what the event carries. */
  event: Item | null;
  /** The cursor of the element's play; absent or null without one. */
  readonly cursor?: PackCursor | null;
  /** What calls, joins and comparisons have read so far (see `readCost` in `compile.ts`). */
  work?: number;
  /** What the variables worked out so far have read, which `work` leaves out. */
  variableWork?: number;
}

export type Evaluator = (scope: EvalScope) => Value;

/** The time what glides to a change of the one play goes by: its numbers, places and window. */
export const glideTimeOf = (scope: EvalScope): number => scope.glideTime ?? scope.time;
