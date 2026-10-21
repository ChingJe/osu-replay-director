/**
 * How the natural cursor follows a slider ball: only as much as the game's
 * checks need.
 *
 * The game keeps a slider tracked while the cursor stays within 2.4 radii
 * of the ball (once tracking has started within a radius), and scores its
 * ticks, repeats and end by whether it is still tracked then. Players use
 * that room: on a small slider whose ball never gets far from the head the
 * cursor moves only a little (a third of a radius, median), and on a long
 * one it trails the ball at about half a radius (0.41 to 0.64 by player,
 * 10th to 90th percentile) and cuts its turns. Here the cursor is dragged
 * along like a leash of a player's own slack (see `NaturalStyle.slack`):
 * it goes a little of the way the ball goes (`DRAG`), and further only
 * when the ball (a little ahead of where it is, as players see where it
 * goes) would get further than the slack; the leash's path is smoothed
 * both ways in time, so it starts moving a little before it has to and
 * never jerks. Where that would stray too far from the ball anywhere the
 * game may check it, the slack and the smoothing shrink until it holds.
 *
 * At the end players set off for the next object: within 0.6 radii of the
 * ball until about 37 ms before the end of a slider under 250 ms (21 ms
 * on sliders of 250 to 500 ms, 4 ms on longer ones), then towards the next
 * object. They are 1 to 1.4 radii from the end when a short slider ends,
 * 20 to 27 % of the way on (0.6 radii and 5 % on sliders of 400 ms or
 * more). Here the cursor leans that way in the last 40 ms (by default,
 * `NaturalTuning.leanTime`) before it leaves (see `leaveTime`), easing in,
 * so that it leaves already moving towards the next object.
 */

import { clamp, lerp } from '../../math.ts';
import { add, capLength, len, mul, sub, unit } from './geometry.ts';
import { table } from './interpolate.ts';
import type { Context, NaturalObject, Piece, Vec } from './types.ts';

/** The cursor is kept within this many radii of the ball (the game allows 2.4). */
const FOLLOW_LIMIT = 1.9;
/** Where the tracking starts (the slider's start, or a late press) the cursor is within this many radii. */
const START_LIMIT = 0.85;
/** Most the cursor leans towards the next object at the end (radii), by the duration (real ms). */
const LEAN: readonly [number, number][] = [
  [150, 1.4],
  [400, 0.8],
  [700, 0.6],
];
/** The mean speed (px per real ms) of the lean at most. */
const LEAN_SPEED = 0.8;
/** The share of each step of the ball the leash goes along with, however slack. */
const DRAG = 0.15;
/** Real ms between the steps of the leash. */
const STEP = 2;
/**
 * Real ms over which the press's offset and velocity hand over to the
 * leash (the hand settles onto its own course after the click).
 */
const HANDOVER = 50;
/** How far (share of the slack) the velocity at the press carries the cursor off the leash at most. */
const KICK_MOST = 0.5;
/**
 * The tries, loosest first: the shares kept of the style's slack, of its
 * look-ahead and of its smoothing, of the velocity the press arrives with
 * carried into the follow, and of the time the press hands over in.
 */
const TRIES: readonly (readonly [
  slack: number,
  ahead: number,
  smooth: number,
  carry: number,
  handover: number,
])[] = [
  [1, 1, 1, 1, 1],
  [0.7, 0.5, 0.7, 0.5, 0.7],
  [0.45, 0.25, 0.5, 0.25, 0.5],
  [0.25, 0, 0.3, 0.1, 0.3],
  [0.1, 0, 0.2, 0, 0.15],
  [0, 0, 0, 0, 0.08],
];
/** Short sliders (real ms) that the cursor leaves right after their last scoring point, with one span and with repeats. */
const SHORT_SLIDER = 250;
const SHORT_REPEATS = 400;

/** Where and when the object after a slider is pressed. */
export interface NextPress {
  readonly aim: Vec;
  readonly t: number;
}

/**
 * The follow of slider `k` (index into the run) from its press at `press`
 * on `aim`, arriving with velocity `vHead`, until `leave`, setting off for
 * `next` at the end.
 */
export function followSlider(
  context: Context,
  k: number,
  press: number,
  aim: Vec,
  vHead: Vec,
  leave: number,
  next: NextPress | null,
): Piece {
  for (const [slack, ahead, smooth, carry, handover] of TRIES) {
    const held = { press, aim, vHead: mul(vHead, carry), leave, handover, next };
    const piece = followPiece(context, k, held, slack, ahead, smooth);
    if (slack === 0 || followHolds(context, k, press, piece)) return piece;
  }
  throw new Error('unreachable');
}

interface Held {
  readonly press: number;
  readonly aim: Vec;
  readonly vHead: Vec;
  readonly leave: number;
  /** Share of `HANDOVER` the press hands over in. */
  readonly handover: number;
  readonly next: NextPress | null;
}

function followPiece(
  context: Context,
  k: number,
  held: Held,
  slackShare: number,
  aheadShare: number,
  smoothShare: number,
): Piece {
  const { run, rate, style } = context;
  const { press, aim, vHead, leave } = held;
  const ob = run.objects[k]!;
  const ballAt = (time: number): Vec => run.ballAt(k, clamp(time, ob.t, ob.end));
  const slack = style.slack * slackShare * run.radius;
  const ahead = style.followAhead * aheadShare * rate;
  const step = STEP * rate;
  const count = Math.max(1, Math.ceil((leave - press) / step));
  const samples = (style.followSmooth * smoothShare) / STEP;
  // The leash: going `DRAG` of the ball's way, and dragged further only as
  // far as keeps the ball (ahead) within the slack. Worked out on past the leaving (as long as the smoothing reaches,
  // the ball where it was then) so that it eases off the slider rather than
  // stopping on it.
  const raw: Vec[] = [];
  let c: Vec = aim;
  let before = ballAt(press + ahead);
  for (let j = 0; j <= count + Math.ceil(3 * samples); j++) {
    const b = ballAt(Math.min(leave, press + j * step) + ahead);
    c = add(c, mul(sub(b, before), DRAG * slackShare));
    before = b;
    const d = len(sub(c, b));
    if (d > slack) c = d > 1e-9 ? add(b, mul(sub(c, b), slack / d)) : b;
    raw.push(c);
  }
  // Smoothed forwards and backwards (no lag either way).
  const path = smoothBothWays(raw, samples);
  const offset = sub(aim, path[0]!);
  const tau = HANDOVER * held.handover * rate;
  // The velocity the press arrives with, against the leash's own: carried
  // on at most `KICK_MOST` of the slack's radius (the most `kick * dt *
  // fade` reaches is `kick * tau / e`), so that on a slider over within a
  // few ms the cursor still goes with the ball. The drag along with the
  // ball (its mean over the handover) is not cancelled: the hand goes with
  // the ball from the click on.
  const dragging = mul(
    sub(ballAt(press + ahead + tau), ballAt(press + ahead)),
    (DRAG * slackShare * step) / tau,
  );
  const kick = capLength(
    sub(vHead, mul(sub(sub(path[1]!, path[0]!), dragging), 1 / step)),
    (KICK_MOST * Math.E * Math.max(slack, 0.1 * run.radius)) / tau,
  );
  const lean = leanOf(context, k, held, path[count]!, slackShare);
  // With no slack at all, the ball itself (the steps of the leash are too
  // coarse for a slider over within a few ms), the press's offset fading.
  const exact = slackShare === 0;
  const start = exact ? sub(aim, ballAt(press)) : offset;
  const at = (time: number): Vec => {
    const x = clamp((time - press) / step, 0, count);
    const j = Math.min(count - 1, Math.floor(x));
    const a = exact ? ballAt(Math.min(time, leave)) : path[j]!;
    const b = exact ? a : path[j + 1]!;
    const dt = Math.max(0, time - press);
    const fade = Math.exp(-dt / tau);
    // Easing in only: it leaves already moving towards the next object.
    const u = lean.time > 0 ? clamp((time - (leave - lean.time)) / lean.time, 0, 1) : 0;
    const s = u * u;
    return [
      lerp(a[0], b[0], x - j) + (start[0] + (exact ? 0 : kick[0]) * dt) * fade + lean.way[0] * s,
      lerp(a[1], b[1], x - j) + (start[1] + (exact ? 0 : kick[1]) * dt) * fade + lean.way[1] * s,
    ];
  };
  return { t0: press, t1: leave, at };
}

/**
 * The lean towards the next object at the end of a follow that leaves from
 * `last`: how long (beatmap ms) and how far. Over the last
 * `NaturalTuning.leanTime` real ms, or
 * less of a short slider (it leans late); at most `LEAN` radii by the
 * slider's duration (a repeating slider by its span: the last span is
 * what is left to lean from) and at a mean speed of at most `LEAN_SPEED`
 * and half that of the move on to the next object (easing in, it leaves at
 * twice its mean speed): a quicker lean reads as a flick off the slider,
 * and before a slow move as a flick and a wait.
 */
function leanOf(
  context: Context,
  k: number,
  held: Held,
  last: Vec,
  share: number,
): { time: number; way: Vec } {
  const { run, rate } = context;
  const ob = run.objects[k]!;
  const { press, leave, next } = held;
  const time = Math.min(context.tuning.leanTime * rate, 0.25 * (ob.end - ob.t), leave - press);
  if (!next || !(time > 0)) return { time: 0, way: [0, 0] };
  const durReal = (ob.end - ob.t) / rate;
  const toward = sub(next.aim, last);
  const most = table(LEAN, ob.slides > 1 ? durReal / ob.slides : durReal) * run.radius;
  const onward = next.t > leave ? len(toward) / (next.t - leave) : Number.POSITIVE_INFINITY;
  const speed = Math.min(LEAN_SPEED / rate, onward / 2);
  const far = Math.min(0.4 * len(toward), most, speed * time);
  return { time, way: mul(unit(toward), far * share) };
}

/** `points` smoothed by a first-order filter of `samples` time constant, run forwards then backwards. */
function smoothBothWays(points: readonly Vec[], samples: number): Vec[] {
  if (!(samples > 0.5)) return [...points];
  const a = Math.exp(-1 / samples);
  const forward: Vec[] = [];
  let s = points[0]!;
  for (const p of points) {
    s = [a * s[0] + (1 - a) * p[0], a * s[1] + (1 - a) * p[1]];
    forward.push(s);
  }
  const out: Vec[] = [];
  s = forward[forward.length - 1]!;
  for (let j = forward.length - 1; j >= 0; j--) {
    s = [a * s[0] + (1 - a) * forward[j]![0], a * s[1] + (1 - a) * forward[j]![1]];
    out.push(s);
  }
  return out.reverse();
}

/**
 * Whether the follow stays within `FOLLOW_LIMIT` radii of the ball wherever
 * the game may check it: on the tracking grid and at the scoring points,
 * with the cursor then or 8 ms before (the sample before a check); and
 * within `START_LIMIT` radii where the tracking starts. The ball is every
 * place the game may take it to be (see `NaturalRun.checkedBallsAt`): on a
 * slider over within a few ms, stable's ball is already well along the way
 * at the start while the exact one is still on the head, and a cursor
 * carried off the head by the press (a fast arrival on a loose leash) can
 * be near the one and out of reach of the other.
 */
function followHolds(context: Context, k: number, press: number, piece: Piece): boolean {
  const { run } = context;
  const ob = run.objects[k]!;
  const within = (t: number, at: number, reach: number): boolean => {
    const p = piece.at(at);
    return run
      .checkedBallsAt(k, Math.min(t, ob.end))
      .every((b) => Math.hypot(p[0] - b[0], p[1] - b[1]) <= reach);
  };
  // The tracking starts only within a radius of the ball.
  const start = Math.max(press, ob.t);
  for (const t of [start, Math.min(start + 8, piece.t1)]) {
    if (!within(t, t, START_LIMIT * run.radius)) return false;
  }
  const limit = FOLLOW_LIMIT * run.radius;
  const times: number[] = [];
  for (let t = ob.t + 8; t <= ob.last + 1; t += 8) times.push(t);
  times.push(...ob.checks);
  for (const t of times) {
    // The game may check with the cursor of a sample up to 8 ms before.
    for (const at of [t, t - 8]) {
      if (at < press || at > piece.t1) continue;
      if (!within(t, at, limit)) return false;
    }
  }
  return true;
}

/**
 * When the style leaves slider `ob` (`rate` beatmap ms per real ms): right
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
