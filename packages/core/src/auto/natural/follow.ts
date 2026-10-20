/**
 * How the natural cursor follows a slider ball.
 *
 * Measured on top players (real time): the cursor trails the ball by about
 * 24 ms on short sliders (100 to 250 ms), 12 ms on medium ones and is even
 * slightly ahead (-4 ms) on long ones (600 ms or more); on repeating
 * sliders it trails by about 64 ms and cuts the turns (its path is about
 * 0.64 of the ball's). It keeps 0.45 to 0.6 radii from the ball on average
 * (more on kick sliders). Short sliders come to the player: under 250 ms
 * the cursor covers 0.7 to 0.9 of the ball's way (here: a share of 0.5 to
 * 0.92 of the ball's way by duration, see `LAZY`), gets up to 1.1 to 1.4
 * radii from the ball, and is 1 to 1.4 radii from the end when the slider
 * ends, 20 to 27 % of the way on to the next object (on sliders of 400 ms
 * or more: 0.6 radii, 5 %); repeating ones under 400 ms are cut more. In
 * chains of short sliders the way from one head to the next is nearly
 * straight (0.89 to 0.96 of the path's length): players sweep through
 * rather than follow each ball and turn back. Here the short sliders keep
 * little offset of their own, carry little of the speed at the head into
 * the follow and lean late.
 *
 * Here the cursor trails the ball less than measured and leans only in the
 * last 40 ms before it leaves, no faster than it sets off for the next
 * object: players stay within 0.6 radii of the ball
 * until 37 ms before the end of a slider under 250 ms (median; 21 ms on
 * sliders of 250 to 500 ms, 4 ms on longer ones) and then leave towards
 * the next object (11 to 17 degrees off its direction, median), where
 * trailing and leaning early lost the ball sooner and looks like cutting
 * the slider at the wrong moment and angle.
 */

import { clamp, lerp } from '../../math.ts';
import { add, capLength, len, mul, sub, unit } from './geometry.ts';
import { smoothstep, table } from './interpolate.ts';
import { P_FOLLOW, naturalRandom } from './random.ts';
import type { Context, NaturalObject, Piece, Vec } from './types.ts';

const TAU = Math.PI * 2;

/** Lag behind the ball (real ms) by the slider's duration (real ms), one span. */
const LAG: readonly [number, number][] = [
  [60, 20],
  [100, 16],
  [250, 13],
  [425, 10],
  [600, 2],
  [1000, -4],
];
const REPEAT_LAG = 50;
/**
 * Offset from the ball (radii) by the slider's duration (real ms): kick
 * sliders are hardly followed; the longer the slider, the closer.
 */
const OFFSET: readonly [number, number][] = [
  [90, 0.2],
  [150, 0.2],
  [400, 0.33],
  [800, 0.3],
];
/**
 * How much of the ball's way from the head the cursor takes (share) by the
 * slider's duration (real ms): players let short sliders come to them and
 * cut towards the next object.
 */
const LAZY: readonly [number, number][] = [
  [80, 0.7],
  [150, 0.85],
  [250, 0.95],
  [400, 1],
];
/**
 * Short sliders (real ms) that the cursor leaves right after their last
 * scoring point, with one span and with repeats.
 */
const SHORT_SLIDER = 250;
const SHORT_REPEATS = 400;
/** On short repeating sliders the cursor takes less of the ball's way (blended out over 200 ms). */
const REPEAT_LAZY = 0.85;
/** Most the cursor leans towards the next object at the end (radii), by the duration (real ms). */
const LEAN: readonly [number, number][] = [
  [150, 1.4],
  [400, 0.8],
  [700, 0.6],
];
/**
 * How long (real ms) before it leaves the cursor leans, at most, and the
 * mean speed (px per real ms) of the lean at most.
 */
const LEAN_MS = 40;
const LEAN_SPEED = 0.8;
/** Share of the speed at the head carried into the follow. */
const HEAD_CARRY = 0.4;
/** The cursor is kept within this many radii of the ball (the game allows 2.4). */
const FOLLOW_LIMIT = 1.9;
/** Where the tracking starts (the slider's start, or a late press) the cursor is within this many radii. */
const START_LIMIT = 0.85;

/**
 * The follow of slider `k` (index into the run) from its press at `press`
 * on `aim` with velocity `vHead` until `leave`, leaning towards `nextAim`
 * (pressed at `nextPress`) at the end. Loosened as measured, tightened
 * where that would stray more than `FOLLOW_LIMIT` radii from the ball
 * where the game checks it.
 */
export function followSlider(
  context: Context,
  k: number,
  press: number,
  aim: Vec,
  vHead: Vec,
  leave: number,
  nextAim: Vec | null,
  nextPress: number | null,
): Piece {
  for (const scale of [1, 0.5, 0.25, 0.1, 0]) {
    const piece = followPiece(context, k, press, aim, vHead, leave, nextAim, nextPress, scale);
    if (scale === 0 || followHolds(context, k, press, piece)) return piece;
  }
  throw new Error('unreachable');
}

function followPiece(
  context: Context,
  k: number,
  press: number,
  aim: Vec,
  vHead: Vec,
  leave: number,
  nextAim: Vec | null,
  nextPress: number | null,
  scale: number,
): Piece {
  const { run, seed, rate } = context;
  const R = run.radius;
  const ob = run.objects[k]!;
  const ballAt = (time: number): Vec => run.ballAt(k, clamp(time, ob.t, ob.end));
  const durReal = (ob.end - ob.t) / rate;
  const spanReal = durReal / Math.max(1, ob.slides);
  const lag = (ob.slides > 1 ? REPEAT_LAG : table(LAG, durReal)) * rate * scale;
  const window = (ob.slides > 1 ? 0.8 * spanReal : 30) * rate * scale;
  const head: Vec = [ob.x, ob.y];
  const repeatLazy =
    ob.slides > 1 ? lerp(REPEAT_LAZY, 1, clamp((durReal - SHORT_REPEATS) / 200, 0, 1)) : 1;
  const lazy = 1 - (1 - table(LAZY, durReal) * repeatLazy) * scale;
  const follow = (time: number): Vec => {
    if (window < 1) return ballAt(time - lag);
    let x = 0;
    let y = 0;
    for (let j = 0; j <= 6; j++) {
      const b = ballAt(time - lag + window * (j / 6 - 0.5));
      x += b[0];
      y += b[1];
    }
    return [x / 7, y / 7];
  };
  const target = (time: number): Vec => add(head, mul(sub(follow(time), head), lazy));
  // A slowly turning offset from the ball.
  const r = (j: number): number => naturalRandom(seed, ob.index, P_FOLLOW, j);
  const baseAngle = r(0) * TAU;
  const base = (table(OFFSET, durReal) + 0.15 * (r(1) - 0.5)) * R * scale;
  const wobble = 0.12 * R * scale;
  const f1 = (0.6 + 0.8 * r(2)) / rate;
  const f2 = (0.6 + 0.8 * r(3)) / rate;
  // It grows from the slider's start (or a late press): a head pressed early
  // has to be within a radius of the ball when the slider starts.
  const from = Math.max(press, ob.t);
  const offset = (time: number): Vec => {
    const s = (time - press) / 1000;
    const grow = smoothstep((time - from) / (40 * rate));
    return [
      grow * (base * Math.cos(baseAngle + 0.8 * s) + wobble * Math.sin(TAU * f1 * s + r(4) * TAU)),
      grow * (base * Math.sin(baseAngle + 0.8 * s) + wobble * Math.sin(TAU * f2 * s + r(5) * TAU)),
    ];
  };
  // From the press: the head's offset and the incoming velocity fade into the follow.
  const tau = Math.max(4 * rate, clamp(0.5 * durReal, 25, 90) * rate * Math.max(scale, 0.1));
  const e = 0.5;
  const t1 = target(press + e);
  const t0 = target(press - e);
  const o1 = offset(press + e);
  const o0 = offset(press - e);
  const start = sub(aim, add(target(press), offset(press)));
  const drift = mul(add(sub(t1, t0), sub(o1, o0)), 1 / (2 * e));
  const kick = capLength(
    add(sub(mul(vHead, Math.max(scale, 0.2) * HEAD_CARRY), drift), mul(start, 1 / tau)),
    ((scale > 0 ? 1 : 0.2) * R) / tau,
  );
  // At the end: leaning towards the next object, more on short sliders.
  // The last `LEAN_MS`, or less of a short slider (it leans late).
  const leanTime = Math.min(LEAN_MS * rate, 0.25 * (ob.end - ob.t), leave - press);
  let lean: Vec = [0, 0];
  if (nextAim && leanTime > 0) {
    const toward = sub(nextAim, target(leave));
    // A repeating slider by its span: the last span is what is left to lean from.
    const most = table(LEAN, ob.slides > 1 ? spanReal : durReal) * R;
    // At a mean speed of at most `LEAN_SPEED`, and half that of the move on
    // to the next object (easing in, it leaves at twice its mean speed): a
    // quicker lean reads as a flick off the slider, and before a slow move
    // as a flick and a wait.
    const onward =
      nextPress !== null && nextPress > leave ? len(toward) / (nextPress - leave) : Infinity;
    const speed = Math.min(LEAN_SPEED / rate, onward / 2);
    const far = Math.min(0.4 * len(toward), most, speed * leanTime);
    lean = mul(unit(toward), far * scale);
  }
  const at = (time: number): Vec => {
    const dt = Math.max(0, time - press);
    const fade = Math.exp(-dt / tau);
    // Easing in only: it leaves already moving towards the next object.
    const u = leanTime > 0 ? clamp((time - (leave - leanTime)) / leanTime, 0, 1) : 0;
    const s = u * u;
    const p = add(target(time), offset(time));
    return [
      p[0] + (start[0] + kick[0] * dt) * fade + lean[0] * s,
      p[1] + (start[1] + kick[1] * dt) * fade + lean[1] * s,
    ];
  };
  return { t0: press, t1: leave, at };
}

/**
 * Whether the follow stays within `FOLLOW_LIMIT` radii of the ball wherever
 * the game may check it: on the tracking grid and at the scoring points,
 * with the cursor then or 8 ms before (the sample before a check); and
 * within `START_LIMIT` radii where the tracking starts.
 */
function followHolds(context: Context, k: number, press: number, piece: Piece): boolean {
  const { run } = context;
  const ob = run.objects[k]!;
  const limit = FOLLOW_LIMIT * run.radius;
  // The tracking starts only within a radius of the ball.
  const start = Math.max(press, ob.t);
  for (const t of [start, Math.min(start + 8, piece.t1)]) {
    const p = piece.at(t);
    const b = run.ballAt(k, Math.min(t, ob.end));
    if (Math.hypot(p[0] - b[0], p[1] - b[1]) > START_LIMIT * run.radius) return false;
  }
  const times: number[] = [];
  for (let t = ob.t + 8; t <= ob.last + 1; t += 8) times.push(t);
  times.push(...ob.checks);
  for (const t of times) {
    const b = run.ballAt(k, Math.min(t, ob.end));
    // The game may check with the cursor of a sample up to 8 ms before.
    for (const at of [t, t - 8]) {
      if (at < press || at > piece.t1) continue;
      const p = piece.at(at);
      if (Math.hypot(p[0] - b[0], p[1] - b[1]) > limit) return false;
    }
  }
  return true;
}

/**
 * When the style leaves slider `k` (`rate` beatmap ms per real ms): right
 * after its last scoring point when it is short (under 250 real ms, or with
 * repeats under 400), as players cut towards the next object; otherwise at
 * its end, or earlier (not before that point) when the next press comes
 * soon after.
 */
export function leaveTime(ob: NaturalObject, nextPress: number | null, rate: number): number {
  const earliest = ob.last + 1;
  if (nextPress === null) return Math.max(earliest, ob.end);
  const durReal = (ob.end - ob.t) / rate;
  // From leaving right after the last point to the usual leaving, over the
  // next 150 ms of duration.
  const short = ob.slides > 1 ? SHORT_REPEATS : SHORT_SLIDER;
  const late = clamp((durReal - short) / 150, 0, 1);
  const usual = Math.max(earliest, Math.min(ob.end, lerp(ob.last, nextPress, 0.5)));
  return lerp(earliest, usual, late);
}
