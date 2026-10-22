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
 * The `'lazer'` style's travel (the `Easing.Out` curve), the spin radius and the 50 ms a key
 * stays down on a circle follow osu!lazer's `OsuAutoGenerator`, `OsuAutoGeneratorBase` and
 * `AutoGenerator` (Copyright (c) ppy Pty Ltd <contact@ppy.sh>, MIT Licence); the rest (key
 * use, spinning speed and start, sampling) is this project's own.
 */

import type { InputSource, Vec2 } from '../types.ts';
import { sliderBallPositionAt } from '../objects/slider.ts';
import type { HitObject, ProcessedBeatmap, Slider } from '../objects/types.ts';
import { SPINNER_MAX_SPEED } from '../rules/stable/spinner-model.ts';
import { clockRate } from '../rules/mods.ts';
import type { AppliedMod } from '../rules/mods.ts';
import type { GameInput } from '../game/types.ts';
import { sliderLastPoint } from '../game/playback.ts';
import { normalizeAutoCursor } from './auto-cursor.ts';
import type { AutoCursorOptions, AutoCursorStyle, NormalizedAutoCursor } from './auto-cursor.ts';
import { add, cubicBezier, distance, lerpPoint, normalize, point, scale, sub } from '../math.ts';
import type { Point } from '../math.ts';
import { hitWindows } from '../rules/stable/judgement.ts';
import { stableSliderTime } from '../rules/stable/times.ts';
import { stableBallPosition } from '../rules/stable/ball.ts';
import { spinnerDuration, spinnerHalfSpins } from '../rules/stable/spinner.ts';
import { NATURAL_FRAME, naturalPath } from './natural-cursor.ts';
import type { NaturalObject, NaturalRun } from './natural-cursor.ts';

/** The two click sources Auto alternates between. */
export const AUTO_SOURCES: readonly [InputSource, InputSource] = ['auto1', 'auto2'];

/** How long Auto keeps a key down on a circle. */
export const AUTO_CIRCLE_HOLD = 50;

/** Distance from the spinner centre at which Auto spins. */
export const AUTO_SPIN_RADIUS = 50;

/**
 * Auto's spinning speed (radians per beatmap millisecond) as a multiple of
 * stable's speed cap. Stable caps how fast the spinner turns, in real
 * time, not how fast the cursor goes; turning the cursor half again as
 * fast keeps the spinner at the cap under HT (0.75 speed) too.
 */
export const AUTO_SPIN_SPEED_FACTOR = 1.5;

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

interface Keyed {
  input: GameInput;
  /** Inputs at equal times are ordered by object, then in generation order. */
  objectIndex: number;
  order: number;
}

interface Played {
  inputs: GameInput[];
  start: Point;
  end: Point;
  /** When the key goes up (also among `inputs`). */
  releaseTime: number;
}

const byTime = (a: Keyed, b: Keyed): number =>
  a.input.time - b.input.time || a.objectIndex - b.objectIndex || a.order - b.order;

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

/**
 * Least time (ms) between Auto's cursor samples during a spinner. Stable
 * measures how fast the cursor turns over 1000/60 ms whenever frames come
 * at least that often (in real time), so denser samples count as slower
 * spinning; at 20 ms it measures over the real interval.
 */
export const AUTO_SPINNER_FRAME_INTERVAL = 20;

/**
 * The least time between spinner samples in beatmap milliseconds. The
 * direct styles turn faster than the speed cap, which leaves room for
 * samples that come more often than every 20 real ms under DT. The natural
 * style turns at a human speed, so its samples stay at least one 60 fps
 * frame apart in real time (closer ones would count as slower spinning),
 * less a hundredth of a millisecond for the rounding of its sample grid.
 */
function spinnerFrameInterval(context: StyleContext, style: AutoCursorStyle): number {
  const rate = context.clockRate > 0 ? context.clockRate : 1;
  return style === 'natural' ? NATURAL_FRAME * rate - GRID_ROUNDING : AUTO_SPINNER_FRAME_INTERVAL;
}

/** Room for the rounding of the natural style's sample grid (beatmap ms). */
const GRID_ROUNDING = 0.01;

/**
 * Drops the cursor samples inside each spinner that come less than
 * `minimum` ms after the last one kept, unless another object overlaps the
 * spinner (its samples are needed). Presses and releases stay. With
 * `keepEdges`, so do the samples within 1 ms after the spinner's start and
 * before its end (in whole ms): the first frame inside a spinner only notes
 * the cursor's angle and frames after the last one inside do not turn it,
 * so these waste the least of a short spinner.
 */
function thinSpinnerMoves(
  inputs: GameInput[],
  beatmap: ProcessedBeatmap,
  minimum: number,
  keepEdges: boolean,
): GameInput[] {
  const objects = beatmap.hitObjects;
  const spinners = objects.filter(
    (spinner) =>
      spinner.kind === 'spinner' &&
      !objects.some(
        (other) =>
          other !== spinner && other.time <= spinner.endTime && other.endTime >= spinner.time,
      ),
  );
  if (spinners.length === 0) return inputs;
  const kept: GameInput[] = [];
  let spinnerIndex = 0;
  let lastKept = Number.NEGATIVE_INFINITY;
  for (const input of inputs) {
    while (spinnerIndex < spinners.length && spinners[spinnerIndex]!.endTime <= input.time) {
      spinnerIndex++;
    }
    const spinner = spinners[spinnerIndex];
    const inside = spinner !== undefined && input.time > spinner.time;
    if (input.type === 'move' && inside) {
      const edge =
        keepEdges &&
        (input.time <= Math.trunc(spinner.time) + 1 ||
          (input.time >= Math.trunc(spinner.endTime) - 1 &&
            input.time < Math.trunc(spinner.endTime)));
      if (!edge && input.time - lastKept < minimum) continue;
      // The frame at the start only notes the angle: the next one may follow
      // it closely (its turn is measured as slightly slow, but the spinner's
      // speed cannot rise faster than that so early).
      if (edge && input.time <= Math.trunc(spinner.time) + 1) {
        kept.push(input);
        continue;
      }
    }
    if (input.type === 'move') lastKept = input.time;
    kept.push(input);
  }
  return kept;
}

/**
 * Stable misses a slider's head once a frame comes at or after one
 * millisecond before the slider's end (rounded up) without the head hit. A
 * head pressed later than that (a slider of almost no length pressed on
 * time) must have no frame in between: the cursor samples there are
 * dropped and the releases there come half a millisecond before it (at the
 * press itself they would make a frame of their own, without the press),
 * but always after their own press, and before every gap overlapping
 * theirs. Changes `entries` in place and leaves them in no particular
 * order (the caller sorts them).
 *
 * @internal Exported for its tests.
 */
export function clearBeforeLateHeads(entries: Keyed[], objects: readonly HitObject[]): void {
  const gaps: { from: number; to: number }[] = [];
  for (const { input, objectIndex } of entries) {
    if (input.type !== 'press') continue;
    const object = objects[objectIndex];
    if (object?.kind !== 'slider') continue;
    const from = stableSliderTime(object.endTime);
    if (input.time > from) gaps.push({ from, to: input.time });
  }
  if (gaps.length === 0) return;
  // Gaps of objects milliseconds apart can overlap: merged, a release moved
  // out of one is out of all of them. Gaps that only touch stay apart (the
  // press ending the earlier one may be the release's own press).
  gaps.sort((a, b) => a.from - b.from);
  const merged: { from: number; to: number }[] = [];
  for (const gap of gaps) {
    const last = merged[merged.length - 1];
    if (last && gap.from < last.to) last.to = Math.max(last.to, gap.to);
    else merged.push({ ...gap });
  }
  entries.sort(byTime);
  const lastPress = new Map<InputSource, number>();
  const kept: Keyed[] = [];
  let g = 0;
  for (const entry of entries) {
    const { input } = entry;
    while (g < merged.length && merged[g]!.to <= input.time) g++;
    const gap = merged[g] !== undefined && merged[g]!.from <= input.time ? merged[g] : undefined;
    if (input.type === 'press') lastPress.set(input.source, input.time);
    if (!gap || input.type === 'press') {
      kept.push(entry);
      continue;
    }
    if (input.type === 'move') continue;
    const pressed = lastPress.get(input.source) ?? -Infinity;
    // Half a millisecond before the gap, or halfway between the gap and
    // whichever is later of the press and the end of the gap before it, when
    // that is closer than half a millisecond. Before a gap that the one
    // before it touches, there is no room: the release goes before that one
    // instead. Left alone when its press is inside the gap.
    let k = g;
    let time: number | undefined;
    while (pressed < merged[k]!.from) {
      const from = merged[k]!.from;
      const free = Math.max(pressed, k > 0 ? merged[k - 1]!.to : -Infinity);
      if (free < from) {
        time = free < from - 0.5 ? from - 0.5 : (free + from) / 2;
        break;
      }
      k--;
    }
    kept.push(time === undefined ? entry : { ...entry, input: { ...input, time } });
  }
  entries.length = 0;
  entries.push(...kept);
}

/** Collects inputs with their sort keys. */
class Output {
  readonly entries: Keyed[] = [];
  private order = 0;

  add(objectIndex: number, input: GameInput): Keyed {
    const entry = { input, objectIndex, order: this.order++ };
    this.entries.push(entry);
    return entry;
  }

  move(objectIndex: number, time: number, position: Point): Keyed {
    return this.add(objectIndex, { type: 'move', time, x: position.x, y: position.y });
  }

  sorted(): GameInput[] {
    return this.entries.sort(byTime).map((entry) => entry.input);
  }
}

/**
 * A straight line at constant speed from where the cursor was left, sampled
 * every `interval` before `arrival`. Nothing when the cursor was left at or
 * after `arrival`.
 */
function straightTravel(
  leftAt: { time: number; position: Point },
  arrival: number,
  target: Point,
  interval: number,
  emit: (time: number, position: Point) => void,
): void {
  if (leftAt.time >= arrival) return;
  const span = arrival - leftAt.time;
  for (let time = leftAt.time + interval; time < arrival; time += interval) {
    emit(time, lerpPoint(leftAt.position, target, (time - leftAt.time) / span));
  }
}

/**
 * The inputs of object `index` from its time on, as the direct styles play
 * it: the click at the stacked position, the ball followed exactly, the
 * spinner spun, and the release.
 */
function playObject(
  objects: readonly HitObject[],
  index: number,
  interval: number,
  spinnerStep: number,
): Played {
  const object = objects[index]!;
  const inputs: GameInput[] = [];
  const move = (time: number, position: Point): void => {
    inputs.push({ type: 'move', time, x: position.x, y: position.y });
  };
  const source = AUTO_SOURCES[index % 2]!;
  const start = startPosition(object);
  move(object.time, start);
  inputs.push({ type: 'press', time: object.time, source });

  let end: Point = start;
  switch (object.kind) {
    case 'circle':
      break;
    case 'slider': {
      // Follow the ball on a regular grid and at every scoring point.
      const times = new Set<number>();
      for (let time = object.time + interval; time < object.endTime; time += interval) {
        times.add(time);
      }
      for (const event of object.events) {
        if (event.time > object.time && event.time < object.endTime) times.add(event.time);
      }
      for (const time of [...times].sort((a, b) => a - b)) {
        move(time, sliderBallPositionAt(object, time));
      }
      end = object.stackedEndPosition;
      if (object.endTime > object.time) move(object.endTime, end);
      break;
    }
    case 'spinner': {
      const speed = SPINNER_MAX_SPEED * AUTO_SPIN_SPEED_FACTOR;
      const at = (time: number): Vec2 => {
        const angle = speed * (time - object.time);
        return {
          x: object.stackedPosition.x + AUTO_SPIN_RADIUS * Math.cos(angle),
          y: object.stackedPosition.y + AUTO_SPIN_RADIUS * Math.sin(angle),
        };
      };
      const step = Math.max(interval, spinnerStep);
      for (let time = object.time + step; time < object.endTime; time += step) {
        move(time, at(time));
      }
      end = at(object.endTime);
      if (object.endTime > object.time) move(object.endTime, end);
      break;
    }
  }
  const release = releaseInput(objects, index);
  inputs.push(release);
  return { inputs, start, end, releaseTime: release.time };
}

/** Lets go of object `index`: after the hold, or in time for the object after next. */
function releaseInput(objects: readonly HitObject[], index: number): GameInput {
  const object = objects[index]!;
  let time = object.kind === 'circle' ? object.time + AUTO_CIRCLE_HOLD : object.endTime;
  // The same source clicks the object after next.
  const sameSourceNext = objects[index + 2];
  if (sameSourceNext) time = Math.min(time, sameSourceNext.time);
  return { type: 'release', time: Math.max(time, object.time), source: AUTO_SOURCES[index % 2]! };
}

function startPosition(object: HitObject): Point {
  if (object.kind !== 'spinner') return object.stackedPosition;
  return { x: object.stackedPosition.x + AUTO_SPIN_RADIUS, y: object.stackedPosition.y };
}

// ----------------------------------------------------------------- styles

interface StyleContext {
  readonly beatmap: ProcessedBeatmap;
  readonly interval: number;
  readonly travel: boolean;
  readonly output: Output;
  /** Beatmap milliseconds per real millisecond (DT). */
  readonly clockRate: number;
}

/** Where the cursor clicks object `index` with a direct style. */
function clickPoint(context: StyleContext, index: number): Point | null {
  const object = context.beatmap.hitObjects[index];
  if (!object) return null;
  return startPosition(object);
}

/** Styles `'lazer'` and `'dancer'`: the click and the slider as always, a different travel. */
function playDirect(context: StyleContext, style: 'lazer' | 'dancer'): void {
  const { beatmap, interval, travel, output } = context;
  const objects = beatmap.hitObjects;
  let leftAt: { time: number; position: Point } | null = null;
  /** Where the object before the previous one left the cursor. */
  let leftBefore: Point | null = null;

  objects.forEach((object, index) => {
    const played = playObject(objects, index, interval, spinnerFrameInterval(context, style));
    if (travel && leftAt) {
      const from = leftAt;
      const emit = (time: number, position: Point): void => {
        output.move(index, time, position);
      };
      if (object.kind === 'spinner') {
        straightTravel(from, object.time, played.start, interval, emit);
      } else if (from.time < object.time) {
        const start = from.time;
        const a = from.position;
        const b = played.start;
        let curve: (u: number) => Point;
        if (style === 'lazer') {
          curve = (u) => lerpPoint(a, b, u * (2 - u));
        } else {
          // Leave along the way the cursor came, arrive heading for the next object.
          const previous = objects[index - 1];
          let leaving: Point | null = null;
          if (previous?.kind === 'slider') leaving = sliderExitDirection(previous);
          leaving ??= normalize(leftBefore ? sub(a, leftBefore) : sub(b, a));
          const next = clickPoint(context, index + 1);
          const arriving = normalize(next ? sub(next, b) : sub(b, a));
          const reach = distance(a, b) * 0.45;
          const c1 = add(a, scale(leaving, reach));
          const c2 = sub(b, scale(arriving, reach));
          curve = (u) => cubicBezier(a, c1, c2, b, u);
        }
        const span = object.time - start;
        for (let time = start + interval; time < object.time; time += interval) {
          emit(time, curve((time - start) / span));
        }
      }
    }
    for (const input of played.inputs) output.add(index, input);
    leftBefore = leftAt?.position ?? null;
    leftAt = { time: Math.max(object.endTime, object.time), position: played.end };
  });
}

/** Direction of the ball over the last 48 ms of `slider`, or null when it hardly moves. */
function sliderExitDirection(slider: Slider): Point | null {
  const end = sliderBallPositionAt(slider, slider.endTime);
  const before = sliderBallPositionAt(slider, Math.max(slider.time, slider.endTime - 48));
  const direction = sub(end, before);
  return Math.hypot(direction.x, direction.y) > 0.5 ? normalize(direction) : null;
}

// ---------------------------------------------------------------- natural

/**
 * Style `'natural'`; the path and presses come from `naturalPath`
 * (`natural-cursor.ts`).
 *
 * The style plays runs of consecutive objects: the circles, sliders and
 * spinners (with its own spinning). Objects that overlap in time (one that
 * starts before an earlier one ends or at the same time as the one before,
 * and that earlier one) are played as the direct styles play them, with a
 * straight travel to them; the run after one starts where it left the
 * cursor. With `travel: false` only the moves during the objects are kept:
 * the click, the follow of a slider until the style leaves it, and the
 * spinning.
 */
function playNatural(
  context: StyleContext,
  options: NormalizedAutoCursor,
  fromTime = Number.NEGATIVE_INFINITY,
): void {
  const { beatmap, interval, travel, output } = context;
  const objects = beatmap.hitObjects;
  const rate = context.clockRate > 0 ? context.clockRate : 1;
  // Only objects that overlap in time are not played by the style.
  const plain = objects.map(() => false);
  /** The object that ends last so far. */
  let latest = -1;
  objects.forEach((object, index) => {
    if (latest >= 0) {
      const earlier = objects[latest]!;
      if (object.time < earlier.endTime || object.time <= objects[index - 1]!.time) {
        plain[index] = true;
        plain[latest] = true;
        plain[index - 1] = true;
      }
    }
    if (latest < 0 || object.endTime >= objects[latest]!.endTime) latest = index;
  });

  const window300 = hitWindows(beatmap.difficulty.overallDifficulty).hit300;
  let leftAt: { time: number; position: Point } | null = null;
  /** When the plain objects played so far end (the latest). */
  let plainUntil = Number.NEGATIVE_INFINITY;
  /** When each key is let go by the plain objects so far. */
  const keysFreeAt: [number, number] = [Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY];
  for (let first = 0; first < objects.length;) {
    const object = objects[first]!;
    if (plain[first]) {
      // Plain objects are played the direct way (a spinner turns faster than
      // the speed cap), so they take the direct styles' spacing.
      const played = playObject(objects, first, interval, AUTO_SPINNER_FRAME_INTERVAL);
      const index = first;
      if (travel && leftAt) {
        straightTravel(leftAt, object.time, played.start, interval, (time, p) =>
          output.move(index, time, p),
        );
      }
      for (const input of played.inputs) output.add(index, input);
      keysFreeAt[index % 2] = Math.max(keysFreeAt[index % 2]!, played.releaseTime);
      // Among overlapping objects, the one that ends last leaves the cursor
      // (a tap during a hold does not end the hold).
      const end = Math.max(object.endTime, object.time);
      if (!(plainUntil > end)) leftAt = { time: end, position: played.end };
      plainUntil = Math.max(plainUntil, end);
      first++;
      continue;
    }
    let last = first;
    while (last + 1 < objects.length && !plain[last + 1]) last++;
    const members = objects.slice(first, last + 1);
    const after = objects[last + 1];
    // A run with nothing after `fromTime` (nor in the straight travel to the
    // object after it, which starts from where the run ends) is skipped.
    const runEnd = objects[last]!.endTime + 1500 * rate;
    if (runEnd <= fromTime && (!after || after.time <= fromTime)) {
      leftAt = { time: runEnd, position: point(0, 0) };
      first = last + 1;
      continue;
    }
    const ballAt = (k: number, time: number): [number, number] => {
      const ball = sliderBallPositionAt(members[k] as Slider, time);
      return [ball.x, ball.y];
    };
    const run: NaturalRun = {
      radius: beatmap.difficulty.radius,
      window300,
      objects: members.map((member) => naturalObject(member, beatmap.difficulty)),
      ballAt,
      checkedBallsAt: (k, time) => {
        const stable = stableBallPosition(members[k] as Slider, time);
        return [ballAt(k, time), [stable.x, stable.y]];
      },
      start: leftAt ? { t: leftAt.time, p: [leftAt.position.x, leftAt.position.y] } : null,
      next: after ? { t: after.time, key: ((last + 1) % 2) as 0 | 1 } : null,
      keysFreeAt: [keysFreeAt[0], keysFreeAt[1]],
      endHold: !after,
      clockRate: context.clockRate,
    };
    const path = naturalPath(run, options);
    // A move belongs to the first object the style is not done with yet.
    let owner = 0;
    for (const [time, x, y] of path.moves) {
      while (owner + 1 < members.length && path.leaves[owner]! < time) owner++;
      if (!travel && !(time >= path.presses[owner]!.time && time <= path.leaves[owner]!)) continue;
      output.move(first + owner, time, point(x, y));
    }
    for (const press of path.presses) {
      const index = first + press.object;
      const source = AUTO_SOURCES[press.key]!;
      output.add(index, { type: 'press', time: press.time, source });
      output.add(index, { type: 'release', time: press.release, source });
    }
    if (path.end) leftAt = { time: path.end.t, position: point(path.end.p[0], path.end.p[1]) };
    first = last + 1;
  }
}

/** Object `index` of the beatmap as `naturalPath` takes it. */
function naturalObject(
  object: HitObject,
  difficulty: { readonly preempt: number; readonly overallDifficulty: number },
): NaturalObject {
  const slider = object.kind === 'slider' ? object : null;
  return {
    kind: object.kind,
    index: object.index,
    t: object.time,
    end: object.endTime,
    x: object.stackedPosition.x,
    y: object.stackedPosition.y,
    ex: object.stackedEndPosition.x,
    ey: object.stackedEndPosition.y,
    last: slider ? sliderLastPoint(slider) : object.endTime,
    // A sample one millisecond after the last point as well: rules that judge
    // one point of a slider per frame (stable's) judge the tail at the frame
    // after a tick or repeat that is due with it.
    checks: slider
      ? [
          ...slider.events
            .filter((event) => event.time > slider.time && event.time <= sliderLastPoint(slider))
            .map((event) => event.time),
          sliderLastPoint(slider) + 1,
        ]
      : [],
    slides: slider ? slider.slides : 1,
    appear: object.time - difficulty.preempt,
    // Stable's 300 needs the requirement plus one half rotation.
    halfSpins:
      object.kind === 'spinner'
        ? spinnerHalfSpins(spinnerDuration(object), difficulty.overallDifficulty) + 1
        : 0,
  };
}
