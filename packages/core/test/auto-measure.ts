import {
  AUTO_SOURCES,
  SLIDER_TRACKING_INTERVAL,
  sliderBallPositionAt,
  sliderLastPoint,
} from '../src/index.ts';
import type { GameInput, ProcessedBeatmap, Slider, Vec2 } from '../src/index.ts';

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
  const pressCursor = new Map<string, Vec2>();
  inputs.forEach((input) => {
    if (input.type === 'move') cursor = { x: input.x, y: input.y };
    if (input.type === 'press') pressCursor.set(`${input.time}|${input.source}`, cursor);
    after.push(cursor);
  });
  const times = inputs.map((input) => input.time);
  /** Index of the first input at or after `time` (`strict` false) or after it. */
  const firstFrom = (time: number, strict: boolean): number => {
    let lo = 0;
    let hi = times.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (strict ? times[mid]! <= time : times[mid]! < time) lo = mid + 1;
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
    const at = pressCursor.get(`${object.time}|${AUTO_SOURCES[index % 2]}`);
    if (!at) throw new Error(`no press for object ${index}`);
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
    follow = Math.max(
      follow,
      followDistance(object, inputs, after, firstFrom, object.endTime, false) / radius,
    );
    followToLast = Math.max(
      followToLast,
      followDistance(object, inputs, after, firstFrom, sliderLastPoint(object), true) / radius,
    );
  });
  return { click, follow, followToLast, clicks, sliders };
}

function followDistance(
  slider: Slider,
  inputs: readonly GameInput[],
  after: readonly Vec2[],
  firstFrom: (time: number, strict: boolean) => number,
  until: number,
  inclusive: boolean,
): number {
  const within = (time: number): boolean =>
    time < slider.endTime && (inclusive ? time <= until : time < until);
  let worst = 0;
  const check = (position: Vec2, time: number): void => {
    const ball = sliderBallPositionAt(slider, time);
    worst = Math.max(worst, Math.hypot(position.x - ball.x, position.y - ball.y));
  };
  // Scheduled checks: the cursor after every input before that time.
  const scheduled: number[] = [];
  for (
    let time = slider.time + SLIDER_TRACKING_INTERVAL;
    within(time);
    time += SLIDER_TRACKING_INTERVAL
  ) {
    scheduled.push(time);
  }
  for (const event of slider.events) {
    if (event.time > slider.time && (within(event.time) || event.time === until)) {
      scheduled.push(event.time);
    }
  }
  for (const time of scheduled) {
    const k = firstFrom(time, false) - 1;
    if (k >= 0) check(after[k]!, time);
  }
  // Every input from the head press on.
  let k = firstFrom(slider.time, false);
  let pressed = false;
  for (; k < inputs.length && within(inputs[k]!.time); k++) {
    const input = inputs[k]!;
    if (!pressed) {
      pressed = input.type === 'press' && input.time === slider.time;
      if (!pressed) continue;
    }
    check(after[k]!, input.time);
  }
  return worst;
}

/** Radius of the smallest disc containing `points` (brute force, for tests). */
export function smallestDiscRadius(points: readonly Vec2[]): number {
  const d = (a: Vec2, b: Vec2) => Math.hypot(a.x - b.x, a.y - b.y);
  const covers = (c: Vec2, r: number) => points.every((p) => d(p, c) <= r + 1e-9);
  let best = points.length <= 1 ? 0 : Number.POSITIVE_INFINITY;
  for (let i = 0; i < points.length; i++) {
    for (let j = i + 1; j < points.length; j++) {
      const a = points[i]!;
      const b = points[j]!;
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      if (d(a, b) / 2 < best && covers(mid, d(a, b) / 2)) best = d(a, b) / 2;
      for (let k = j + 1; k < points.length; k++) {
        const c = points[k]!;
        const den = 2 * (a.x * (b.y - c.y) + b.x * (c.y - a.y) + c.x * (a.y - b.y));
        if (Math.abs(den) < 1e-12) continue;
        const [a2, b2, c2] = [a, b, c].map((p) => p.x * p.x + p.y * p.y) as [
          number,
          number,
          number,
        ];
        const centre = {
          x: (a2 * (b.y - c.y) + b2 * (c.y - a.y) + c2 * (a.y - b.y)) / den,
          y: (a2 * (c.x - b.x) + b2 * (a.x - c.x) + c2 * (b.x - a.x)) / den,
        };
        const r = d(centre, a);
        if (r < best && covers(centre, r)) best = r;
      }
    }
  }
  return best;
}

/**
 * Cursor motion sampled at 60 fps: positions interpolated linearly between
 * moves, every 1000/60 ms from 100 ms before the first
 * object to the end of the last one, leaving out breaks (with 200 ms around
 * them) and spinners (with 100 ms around them), and the `exclude` intervals
 * (e.g. `naturalWaits`: where the natural style rests on purpose). Speeds
 * in px/ms between
 * consecutive frames:
 *
 * - `still`: fraction of speeds below 0.02;
 * - `starts`: a speed below 0.03 followed by one above 0.3;
 * - `stops`: a speed above 0.3 followed by one below 0.03.
 */
export function motionStats(
  beatmap: ProcessedBeatmap,
  inputs: readonly GameInput[],
  exclude: readonly (readonly [number, number])[] = [],
): { frames: number; still: number; starts: number; stops: number } {
  const moves = inputs.filter((input) => input.type === 'move') as {
    time: number;
    x: number;
    y: number;
  }[];
  const objects = beatmap.hitObjects;
  const from = objects[0]!.time - 100;
  let to = from;
  for (const object of objects) to = Math.max(to, object.endTime);
  const excluded: [number, number][] = [
    ...beatmap.breaks.map((period): [number, number] => [
      period.startTime - 200,
      period.endTime + 200,
    ]),
    ...objects
      .filter((object) => object.kind === 'spinner')
      .map((object): [number, number] => [object.time - 100, object.endTime + 100]),
  ];
  excluded.push(...exclude.map(([low, high]): [number, number] => [low, high]));
  let j = 0;
  const at = (time: number): Vec2 => {
    while (j + 1 < moves.length && moves[j + 1]!.time <= time) j++;
    const a = moves[j]!;
    const b = moves[j + 1];
    if (!b || time <= a.time) return { x: a.x, y: a.y };
    const u = (time - a.time) / (b.time - a.time);
    return { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u };
  };
  const step = 1000 / 60;
  /** Each frame's position, null for a frame left out. */
  const positions: (Vec2 | null)[] = [];
  for (let k = 0; from + k * step <= to; k++) {
    const time = from + k * step;
    const out = excluded.some(([low, high]) => time > low && time < high);
    positions.push(out ? null : at(time));
  }
  /** Speed from each frame to the next, null when either is left out. */
  const speeds = positions.slice(0, -1).map((a, k) => {
    const b = positions[k + 1];
    return a && b ? Math.hypot(b.x - a.x, b.y - a.y) / step : null;
  });
  let frames = 0;
  let still = 0;
  let starts = 0;
  let stops = 0;
  speeds.forEach((speed, k) => {
    if (speed === null) return;
    frames++;
    if (speed < 0.02) still++;
    const next = speeds[k + 1];
    if (next === null || next === undefined) return;
    if (speed < 0.03 && next > 0.3) starts++;
    if (speed > 0.3 && next < 0.03) stops++;
  });
  return { frames, still: frames > 0 ? still / frames : 0, starts, stops };
}

/**
 * How far the cursor strays in the gaps between objects, for the natural
 * style with the given follow: from where the style leaves the object before
 * (a slider's last scoring point, later with a follow above 0.5; the end
 * otherwise) to the next press, the largest distance from the straight line
 * between those two positions as a multiple of max(1 radius, 0.25 of its
 * length), and how far any move is outside the playfield, in osu! pixels.
 */
export function gapExcursion(
  beatmap: ProcessedBeatmap,
  inputs: readonly GameInput[],
  follow = 0.5,
): { offChord: number; offChordAt: number; outside: number } {
  const radius = beatmap.difficulty.radius;
  const objects = beatmap.hitObjects;
  const moves = inputs.filter((input) => input.type === 'move') as {
    time: number;
    x: number;
    y: number;
  }[];
  let outside = 0;
  for (const move of moves) {
    outside = Math.max(outside, -move.x, move.x - 512, -move.y, move.y - 384);
  }
  const times = moves.map((move) => move.time);
  /** Index of the last move at or before `time`. */
  const lastAt = (time: number): number => {
    let lo = 0;
    let hi = times.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (times[mid]! <= time) lo = mid + 1;
      else hi = mid;
    }
    return lo - 1;
  };
  let offChord = 0;
  let offChordAt = -1;
  for (let i = 1; i < objects.length; i++) {
    const before = objects[i - 1]!;
    const object = objects[i]!;
    let from = before.endTime;
    if (before.kind === 'slider') {
      const last = sliderLastPoint(before);
      from = Math.min(
        last + (before.endTime - last) * Math.max(0, (follow - 0.5) * 2),
        Math.max(last, object.time - 8),
      );
    }
    if (object.time <= from) continue;
    const first = lastAt(from);
    const end = lastAt(object.time);
    if (first < 0 || end <= first) continue;
    const a = moves[first]!;
    const b = moves[end]!;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const l2 = dx * dx + dy * dy;
    const allowed = Math.max(radius, 0.25 * Math.sqrt(l2));
    for (let k = first; k <= end; k++) {
      const m = moves[k]!;
      const u = l2 > 0 ? Math.max(0, Math.min(1, ((m.x - a.x) * dx + (m.y - a.y) * dy) / l2)) : 0;
      const off = Math.hypot(m.x - a.x - u * dx, m.y - a.y - u * dy) / allowed;
      if (off > offChord) {
        offChord = off;
        offChordAt = i;
      }
    }
  }
  return { offChord, offChordAt, outside };
}

/**
 * Whether the cursor moves towards objects before it may know about them
 * (no foresight). For each object, from `leftAt`
 * (when the cursor is done with the object before; the first move for the
 * first object) to `knownAt` (when it has appeared plus the reaction time),
 * the movement is projected onto the direction from where the cursor was at
 * `leftAt` to where it presses the object:
 *
 * - `coast`: the largest projection over the whole interval, in px (slowing
 *   down to rest after the hit may happen to point that way);
 * - `rest`: the largest projection from `settle` ms after `leftAt` on,
 *   measured from the position then, in px (only drift is left).
 */
export function anticipation(
  beatmap: ProcessedBeatmap,
  inputs: readonly GameInput[],
  knownAt: (index: number) => number,
  leftAt: (index: number) => number,
  settle = 250,
): { coast: number; coastAt: number; rest: number; restAt: number; checked: number } {
  const moves = inputs.filter((input) => input.type === 'move') as {
    time: number;
    x: number;
    y: number;
  }[];
  const presses = new Map<string, Vec2>();
  let cursor: Vec2 = { x: 256, y: 192 };
  for (const input of inputs) {
    if (input.type === 'move') cursor = { x: input.x, y: input.y };
    if (input.type === 'press') presses.set(`${input.time}|${input.source}`, cursor);
  }
  const times = moves.map((move) => move.time);
  const lastAt = (time: number): number => {
    let lo = 0;
    let hi = times.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (times[mid]! <= time) lo = mid + 1;
      else hi = mid;
    }
    return lo - 1;
  };
  let coast = 0;
  let coastAt = -1;
  let rest = 0;
  let restAt = -1;
  let checked = 0;
  beatmap.hitObjects.forEach((object, index) => {
    const target = presses.get(`${object.time}|${AUTO_SOURCES[index % 2]}`);
    if (!target) return;
    const from = index === 0 ? (times[0] ?? object.time) : leftAt(index - 1);
    const until = Math.min(knownAt(index), object.time);
    if (!(until > from)) return;
    const k0 = Math.max(0, lastAt(from));
    const origin = moves[k0];
    if (!origin) return;
    const dx = target.x - origin.x;
    const dy = target.y - origin.y;
    const length = Math.hypot(dx, dy);
    if (length < 1) return;
    const ux = dx / length;
    const uy = dy / length;
    checked++;
    const settleAt = from + settle;
    const k1 = lastAt(settleAt);
    const settled = k1 >= k0 ? moves[k1]! : origin;
    for (let k = k0; k < moves.length && moves[k]!.time <= until; k++) {
      const m = moves[k]!;
      const along = (m.x - origin.x) * ux + (m.y - origin.y) * uy;
      if (along > coast) {
        coast = along;
        coastAt = index;
      }
      if (m.time >= settleAt) {
        const later = (m.x - settled.x) * ux + (m.y - settled.y) * uy;
        if (later > rest) {
          rest = later;
          restAt = index;
        }
      }
    }
  });
  return { coast, coastAt, rest, restAt, checked };
}

/**
 * Where the natural style waits for an object to appear (no foresight):
 * from when it is done with the object before (a
 * slider's last scoring point, later with a follow above 0.5) to when the
 * object has appeared plus the reaction time (`reaction`, in beatmap
 * milliseconds), and `after` more for setting off again.
 */
export function naturalWaits(
  beatmap: ProcessedBeatmap,
  follow = 0.5,
  reaction = 120,
  after = 100,
): [number, number][] {
  const objects = beatmap.hitObjects;
  const waits: [number, number][] = [];
  for (let i = 1; i < objects.length; i++) {
    const before = objects[i - 1]!;
    const object = objects[i]!;
    let left = before.endTime;
    if (before.kind === 'slider') {
      const last = sliderLastPoint(before);
      left = last + (before.endTime - last) * Math.max(0, (follow - 0.5) * 2);
    }
    const known = Math.min(object.time, object.time - beatmap.difficulty.preempt + reaction);
    if (known > left) waits.push([left, Math.min(object.time, known + after)]);
  }
  return waits;
}
