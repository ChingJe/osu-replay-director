/**
 * Auto: generates a perfect input sequence for a processed beatmap. Used for
 * the Auto mod, by tests and for visual checks; it is not a replay format.
 *
 * What it plays:
 *
 * - Every circle and slider head is clicked exactly on time, alternating
 *   between two click sources (the natural style: see below).
 * - Sliders are held until their end while the cursor follows the ball.
 * - Spinners are held and spun clockwise faster than stable's speed cap.
 *
 * How the cursor moves over circles and sliders depends on
 * `AutoOptions.cursor`:
 *
 * - `'lazer'` (the default here): clicks at the stacked position and follows
 *   the ball exactly; between objects a straight line that starts fast and
 *   slows down on approach (`u * (2 - u)`), like osu!lazer's Auto.
 * - `'dancer'`: as `'lazer'`, but between objects a cubic Bézier curve that
 *   leaves along the direction the cursor came from (at the end of a slider,
 *   the ball's direction) and arrives heading for the object after.
 * - `'natural'`: a path, key presses and timing modelled on top players;
 *   see `playNatural` and `natural-cursor.ts`. Its presses are off time by a
 *   human error (always within three quarters of the 300 window), it uses
 *   its keys as `AutoCursorOptions.keys` says, plays spinners its own way
 *   (about 380 rpm, faster when a spinner needs it) and leaves a slider
 *   after its last scoring point (`sliderLastPoint`).
 *
 * Spinners (except with `'natural'`) are played as described above whatever
 * the style, and the cursor travels to them in a straight line at constant
 * speed. With `travel: false` the cursor jumps between objects instead.
 *
 * Bounds of the styles: at every click the cursor is within 0.85 radii of
 * the centre of the circle or slider head, and while a slider is followed it
 * is within 2.1 radii of the ball at every moment the game looks (its
 * tracking grid, scoring points and every input, with the cursor of the
 * input before for a check that comes before an input at the same time) up
 * to its last scoring point, the later of the tail judgement and every tick
 * and repeat (`'lazer'` and `'dancer'`: up to its end).
 *
 * Limits: objects that overlap in time (a circle during a slider or spinner)
 * are clicked on time, but the slider or spinner loses the cursor meanwhile
 * (such objects are played without the style); and a slider of zero duration
 * cannot have its tail hit by a click made exactly at its start time.
 *
 * The styles live in `direct.ts` (`'lazer'`, `'dancer'`) and
 * `natural-run.ts`; `frame-fixups.ts` then fits the inputs to stable's frame
 * rules.
 */

import type { GameInput } from '../game/types.ts';
import type { ProcessedBeatmap } from '../objects/types.ts';
import { clockRate } from '../rules/mods.ts';
import type { AppliedMod } from '../rules/mods.ts';
import { normalizeAutoCursor } from './auto-cursor.ts';
import type { AutoCursorOptions } from './auto-cursor.ts';
import { playDirect } from './direct.ts';
import { clearBeforeLateHeads, spinnerFrameInterval, thinSpinnerMoves } from './frame-fixups.ts';
import { playNatural } from './natural-run.ts';
import { Output } from './output.ts';
import type { StyleContext } from './output.ts';

export interface AutoOptions {
  /**
   * Milliseconds between cursor samples while following a slider, spinning
   * and travelling between objects. Default 8. (`'natural'` samples a slider
   * on the game's tracking grid as well.)
   */
  readonly interval?: number;
  /** Set to false to jump between objects instead of travelling. Default true. */
  readonly travel?: boolean;
  /**
   * Mods of the game the inputs are for. Only their clock rate matters, and
   * only for the `'natural'` style, whose timings are in real time (longer
   * in beatmap time under DT).
   */
  readonly mods?: readonly AppliedMod[];
  /** How the cursor moves. Default: style `'lazer'`. */
  readonly cursor?: AutoCursorOptions;
}

/**
 * Generates Auto's inputs for `beatmap`, sorted by time and ready to be fed
 * to a `Game` in order. Times are beatmap time, so the same inputs serve
 * every mod combination (the `'natural'` style excepted, see
 * `AutoOptions.mods`).
 */
export function generateAutoInputs(
  beatmap: ProcessedBeatmap,
  options: AutoOptions = {},
): GameInput[] {
  return generate(beatmap, options, Number.NEGATIVE_INFINITY);
}

/**
 * The inputs of `generateAutoInputs(beatmap, options)` with a time after
 * `fromTime`, exactly (the same inputs in the same order), for regenerating
 * Auto from a point on.
 *
 * The cost: the natural style computes every run of objects it plays that
 * can have inputs after `fromTime` from the run's start (a run ends at an
 * object played without the style, i.e. objects that overlap in time).
 * Without such objects the whole map is one run, which costs as much as
 * `generateAutoInputs`.
 *
 * @internal Only its tests call it so far: the application regenerates the
 * whole map. It stays because it pins down that a run of the natural style
 * can be computed from its start alone.
 */
export function generateAutoInputsFrom(
  beatmap: ProcessedBeatmap,
  options: AutoOptions,
  fromTime: number,
): GameInput[] {
  return generate(beatmap, options, fromTime).filter((input) => input.time > fromTime);
}

function generate(beatmap: ProcessedBeatmap, options: AutoOptions, fromTime: number): GameInput[] {
  const interval = options.interval !== undefined && options.interval > 0 ? options.interval : 8;
  const travel = options.travel ?? true;
  const cursor = normalizeAutoCursor(options.cursor);
  const output = new Output();
  const context: StyleContext = {
    beatmap,
    interval,
    travel,
    output,
    clockRate: clockRate(options.mods ?? []),
  };
  if (cursor.style === 'natural') playNatural(context, cursor, fromTime);
  else playDirect(context, cursor.style);
  clearBeforeLateHeads(output.entries, beatmap.hitObjects);
  return thinSpinnerMoves(
    output.sorted(),
    beatmap,
    spinnerFrameInterval(context, cursor.style),
    cursor.style === 'natural',
  );
}
