import { clamp } from '../src/math.ts';
import { sliderLastPoint } from '../src/game/playback.ts';
import type { GameInput, PressInput } from '../src/game/types.ts';
import { sliderBallPositionAt } from '../src/objects/slider.ts';
import type { ProcessedBeatmap, Slider } from '../src/objects/types.ts';
import type { Vec2 } from '../src/types.ts';

/** The cursor is also checked on a grid this fine (ms) from each slider's start. */
const CHECK_INTERVAL = 8;

/** A press with the cursor as the game has it when the press is applied. */
export interface PressAt {
  readonly input: PressInput;
  readonly cursor: Vec2;
}

/**
 * Auto's presses in order, with the cursor at each. Auto presses every
 * object once, in the order of the objects, so press `k` is object `k`'s.
 */
export function pressesOf(inputs: readonly GameInput[]): PressAt[] {
  let cursor: Vec2 = { x: 256, y: 192 };
  const result: PressAt[] = [];
  for (const input of inputs) {
    if (input.type === 'move') cursor = { x: input.x, y: input.y };
    if (input.type === 'press') result.push({ input, cursor });
  }
  return result;
}

/**
 * How close Auto's cursor stays to what it plays, in radii, for the circles
 * and sliders:
 *
 * - `click`: the largest distance from the circle or slider head centre at a
 *   press, with the cursor as the game has it when the press is applied.
 * - `follow`: the largest distance from the ball during a slider, from its
 *   head press until it ends, wherever the game evaluates tracking: on its
 *   tracking grid and at its scoring points (with the cursor of the inputs
 *   before that time, as the game checks before applying inputs made at the
 *   same moment) and after every input. Sliders during which another object
 *   starts are left out (a documented limit of Auto).
 * - `followToLast`: the same, but only up to and including the slider's last
 *   scoring point (the later of the tail judgement and every tick and
 *   repeat), after which the cursor may leave.
 */
export function measureAuto(
  beatmap: ProcessedBeatmap,
  inputs: readonly GameInput[],
): { click: number; follow: number; followToLast: number; clicks: number; sliders: number } {
  const radius = beatmap.difficulty.radius;
  const objects = beatmap.hitObjects;
  // Cursor after each input.
  const after: Vec2[] = [];
  let cursor: Vec2 = { x: 256, y: 192 };
  inputs.forEach((input) => {
    if (input.type === 'move') cursor = { x: input.x, y: input.y };
    after.push(cursor);
  });
  const presses = pressesOf(inputs);
  if (presses.length !== objects.length) {
    throw new Error(`${presses.length} presses for ${objects.length} objects`);
  }
  const times = inputs.map((input) => input.time);
  /** Index of the first input at or after `time`. */
  const firstFrom = (time: number): number => {
    let lo = 0;
    let hi = times.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (times[mid]! < time) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };

  let click = 0;
  let follow = 0;
  let followToLast = 0;
  let clicks = 0;
  let sliders = 0;
  objects.forEach((object, index) => {
    if (object.kind === 'spinner') return;
    const press = presses[index]!;
    const at = press.cursor;
    click = Math.max(
      click,
      Math.hypot(at.x - object.stackedPosition.x, at.y - object.stackedPosition.y) / radius,
    );
    clicks++;
    if (object.kind !== 'slider') return;
    const overlapped = objects.some(
      (other) => other.index !== index && other.time > object.time && other.time < object.endTime,
    );
    if (overlapped) return;
    sliders++;
    const context = { slider: object, pressTime: press.input.time, inputs, after, firstFrom };
    follow = Math.max(follow, followDistance(context, object.endTime, false) / radius);
    followToLast = Math.max(
      followToLast,
      followDistance(context, sliderLastPoint(object), true) / radius,
    );
  });
  return { click, follow, followToLast, clicks, sliders };
}

interface FollowContext {
  readonly slider: Slider;
  readonly pressTime: number;
  readonly inputs: readonly GameInput[];
  readonly after: readonly Vec2[];
  readonly firstFrom: (time: number) => number;
}

function followDistance(context: FollowContext, until: number, inclusive: boolean): number {
  const { slider, pressTime, inputs, after, firstFrom } = context;
  const within = (time: number): boolean =>
    time < slider.endTime && (inclusive ? time <= until : time < until);
  let worst = 0;
  const check = (position: Vec2, time: number): void => {
    const ball = sliderBallPositionAt(slider, time);
    worst = Math.max(worst, Math.hypot(position.x - ball.x, position.y - ball.y));
  };
  // Scheduled checks after the press: the cursor after every input before that time.
  const scheduled: number[] = [];
  for (let time = slider.time + CHECK_INTERVAL; within(time); time += CHECK_INTERVAL) {
    scheduled.push(time);
  }
  for (const event of slider.events) {
    if (event.time > slider.time && (within(event.time) || event.time === until)) {
      scheduled.push(event.time);
    }
  }
  for (const time of scheduled) {
    if (time <= pressTime) continue;
    const k = firstFrom(time) - 1;
    if (k >= 0) check(after[k]!, time);
  }
  // Every input from the head press on.
  for (let k = firstFrom(pressTime); k < inputs.length && within(inputs[k]!.time); k++) {
    check(after[k]!, inputs[k]!.time);
  }
  return worst;
}

/**
 * How far any move is outside the playfield, in osu! pixels (0 when none
 * is), leaving out sliders and 200 ms after them (a slider may leave the
 * playfield, and the cursor with it).
 */
export function outsidePlayfield(beatmap: ProcessedBeatmap, inputs: readonly GameInput[]): number {
  const sliders = beatmap.hitObjects.filter((object) => object.kind === 'slider');
  let outside = 0;
  for (const input of inputs) {
    if (input.type !== 'move') continue;
    const off = Math.max(-input.x, input.x - 512, -input.y, input.y - 384);
    if (off <= outside) continue;
    if (sliders.some((s) => input.time >= s.time && input.time <= s.endTime + 200)) continue;
    outside = off;
  }
  return outside;
}

/**
 * How Auto's cursor anticipates objects before they appear (start to fade
 * in, `time - preempt`). For each object that appears more than 50 ms after
 * the object before is done with (a circle's press, a slider's or
 * spinner's end), with `start` the cursor's distance from its centre then
 * (radii):
 *
 * - `progress`: for far objects (see `maxProgress`), how far the cursor has
 *   got towards it when it appears (a share of the way, by the distance
 *   left, as players' is measured);
 * - `maxProgress`: the most of the way it gets before it appears, measured
 *   as the natural cursor caps it: along the line from where the cursor
 *   left the object before (pulled into the playfield, for a slider ending
 *   off it) towards the object, for objects far: `minStart` radii or more
 *   both from that point and from it pulled into the playfield. A slider
 *   may be left anywhere from right after its last scoring point to its
 *   end, so for a slider each point the cursor was at over that time is
 *   tried as where it left: the object is far only from all of them, and
 *   the progress counts from the one it is least from;
 * - `angles`: where it got at least a tenth of the way, how far off (degrees)
 *   the direction of that motion is;
 * - `away`: for near objects (not far), the most the cursor's
 *   distance from the object grows before it appears (radii).
 */
export function beforeAppearing(
  beatmap: ProcessedBeatmap,
  inputs: readonly GameInput[],
  minStart = 2,
): { progress: number[]; maxProgress: number; angles: number[]; away: number[] } {
  const R = beatmap.difficulty.radius;
  const objects = beatmap.hitObjects;
  const presses = pressesOf(inputs);
  const moves = inputs.filter((input) => input.type === 'move');
  let cursor = 0;
  const at = (time: number): Vec2 => {
    while (cursor > 0 && moves[cursor]!.time > time) cursor--;
    while (cursor + 1 < moves.length && moves[cursor + 1]!.time <= time) cursor++;
    const move = moves[cursor];
    return move ? { x: move.x, y: move.y } : { x: 256, y: 192 };
  };
  let maxProgress = Number.NEGATIVE_INFINITY;
  const progress: number[] = [];
  const angles: number[] = [];
  const away: number[] = [];
  for (let k = 1; k < objects.length; k++) {
    const before = objects[k - 1]!;
    const object = objects[k]!;
    const done = before.kind === 'circle' ? presses[k - 1]!.input.time : before.endTime;
    const appear = object.time - beatmap.difficulty.preempt;
    if (!(appear > done + 50)) continue;
    const centre = object.stackedPosition;
    const start = at(done);
    const d0 = Math.hypot(centre.x - start.x, centre.y - start.y);
    // Where the cursor may have left the object before (see `maxProgress`).
    const leftAt: Vec2[] = [start];
    if (before.kind === 'slider') {
      for (let t = sliderLastPoint(before) + 1; t < done; t += 4) leftAt.push(at(t));
    }
    const ways = leftAt.map((point) => {
      const origin = { x: clamp(point.x, 0, 512), y: clamp(point.y, 0, 384) };
      const way = { x: centre.x - origin.x, y: centre.y - origin.y };
      const d = Math.hypot(centre.x - point.x, centre.y - point.y);
      return { origin, way, length: Math.hypot(way.x, way.y), d };
    });
    const isFar = ways.every(({ d, length }) => Math.min(d, length) >= minStart * R && length > 0);
    let farthest = d0;
    for (const move of moves) {
      if (move.time < done) continue;
      if (move.time > appear) break;
      const d = Math.hypot(move.x - centre.x, move.y - centre.y);
      farthest = Math.max(farthest, d);
      // Capped only for objects near neither where the cursor was left nor
      // that point pulled into the playfield, as the natural cursor caps
      // it; measured from the point pulled into the playfield.
      if (isFar) {
        let least = Number.POSITIVE_INFINITY;
        for (const { origin, way, length } of ways) {
          const along = (move.x - origin.x) * way.x + (move.y - origin.y) * way.y;
          least = Math.min(least, along / (length * length));
        }
        maxProgress = Math.max(maxProgress, least);
      }
    }
    // (Right on the object, even with `minStart` 0: there is no way to go.)
    if (!isFar || !(d0 > 0)) {
      away.push((farthest - d0) / R);
      continue;
    }
    const end = at(appear);
    const da = Math.hypot(centre.x - end.x, centre.y - end.y);
    progress.push((d0 - da) / d0);
    const mx = end.x - start.x;
    const my = end.y - start.y;
    const ml = Math.hypot(mx, my);
    if (ml >= 0.1 * d0) {
      const cos = (mx * (centre.x - start.x) + my * (centre.y - start.y)) / (ml * d0);
      angles.push((Math.acos(Math.max(-1, Math.min(1, cos))) * 180) / Math.PI);
    }
  }
  return { progress, maxProgress, angles, away };
}
