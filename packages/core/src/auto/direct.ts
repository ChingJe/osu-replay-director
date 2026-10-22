/**
 * Auto's direct styles, `'lazer'` and `'dancer'`: every object clicked at
 * its stacked position, sliders followed exactly, spinners spun faster than
 * stable's speed cap; the styles differ only in the travel between objects.
 * The natural style plays objects that overlap in time this way too.
 *
 * The `'lazer'` style's travel (the `Easing.Out` curve), the spin radius and the 50 ms a key
 * stays down on a circle follow osu!lazer's `OsuAutoGenerator`, `OsuAutoGeneratorBase` and
 * `AutoGenerator` (Copyright (c) ppy Pty Ltd <contact@ppy.sh>, MIT Licence); the rest (key
 * use, spinning speed and start, sampling) is this project's own.
 */

import { AUTO_SOURCES } from '../game/types.ts';
import type { GameInput } from '../game/types.ts';
import { add, cubicBezier, distance, lerpPoint, normalize, scale, sub } from '../math.ts';
import type { Point } from '../math.ts';
import { sliderBallPositionAt } from '../objects/slider.ts';
import type { HitObject, Slider } from '../objects/types.ts';
import { SPINNER_MAX_SPEED } from '../rules/stable/spinner-model.ts';
import type { Vec2 } from '../types.ts';
import { spinnerFrameInterval } from './frame-fixups.ts';
import type { StyleContext } from './style-context.ts';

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

/** One object as a direct style plays it. */
interface Played {
  inputs: GameInput[];
  start: Point;
  end: Point;
  /** When the key goes up (also among `inputs`). */
  releaseTime: number;
}

/**
 * A straight line at constant speed from where the cursor was left, sampled
 * every `interval` before `arrival`. Nothing when the cursor was left at or
 * after `arrival`.
 */
export function straightTravel(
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
export function playObject(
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

/** Where the cursor clicks object `index` with a direct style. */
function clickPoint(context: StyleContext, index: number): Point | null {
  const object = context.beatmap.hitObjects[index];
  if (!object) return null;
  return startPosition(object);
}

/** Styles `'lazer'` and `'dancer'`: the click and the slider as always, a different travel. */
export function playDirect(context: StyleContext, style: 'lazer' | 'dancer'): void {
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
