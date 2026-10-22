/**
 * Auto's `'natural'` style on a beatmap: splits the objects into runs the
 * natural cursor (`naturalPath`) plays, hands it each run as plain data,
 * and writes the path and presses it returns as inputs. Objects that
 * overlap in time are played the direct way.
 */

import { sliderLastPoint } from '../game/playback.ts';
import { AUTO_SOURCES } from '../game/types.ts';
import { point } from '../math.ts';
import type { Point } from '../math.ts';
import { sliderBallPositionAt } from '../objects/slider.ts';
import type { HitObject, Slider } from '../objects/types.ts';
import { stableBallPosition } from '../rules/stable/ball.ts';
import { hitWindows } from '../rules/stable/judgement.ts';
import { spinnerDuration, spinnerHalfSpins } from '../rules/stable/spinner.ts';
import type { NormalizedAutoCursor } from './auto-cursor.ts';
import { playObject, straightTravel } from './direct.ts';
import { AUTO_SPINNER_FRAME_INTERVAL } from './frame-fixups.ts';
import { naturalPath } from './natural/cursor.ts';
import type { NaturalObject, NaturalRun } from './natural/cursor.ts';
import type { StyleContext } from './style-context.ts';

/**
 * Style `'natural'`; the path and presses come from `naturalPath`
 * (`natural/cursor.ts`).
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
export function playNatural(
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
