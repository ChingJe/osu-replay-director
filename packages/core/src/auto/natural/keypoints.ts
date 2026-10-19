/**
 * Step 2 of the natural cursor: the keypoints (time, position, velocity) of
 * a run: hits, dwells before them, the follow of a lagged and smoothed
 * slider ball, spinner points, and rests where the next object is not known
 * yet.
 */

import { clamp, lerp } from '../../math.ts';
import { aimSpots } from './aim.ts';
import type { Previous } from './aim.ts';
import { flowFactor } from './flow.ts';
import { P_DRIFT, naturalRandom } from './random.ts';
import { spinnerMotion } from './spinner.ts';
import type { BuildContext, Keypoint, NaturalObject, Vec } from './types.ts';

const TAU = Math.PI * 2;

/** Keys the randomness of a rest at the start of a run, before its first object. */
const REST_KEY_START = -2;

export interface Keypoints {
  /** In time order, more than half a millisecond apart. */
  readonly keypoints: Keypoint[];
  /** Per object: when the style is done with it. */
  readonly leaves: number[];
  /**
   * When the last object leaves the cursor, and the keypoint where (its
   * position is final once the rests are settled).
   */
  readonly end: { readonly t: number; readonly keypoint: Keypoint } | null;
}

/**
 * The keypoints of the run. `final` is false for the provisional passes
 * that decide each slider's follow, which may only use what is known when
 * its head is reached.
 */
export function buildKeypoints(context: BuildContext, final: boolean): Keypoints {
  const { run, options: o, followScale, seed } = context;
  const R = run.radius;
  const objs = run.objects;
  const ballAt = run.ballAt;
  const n = objs.length;
  const rnd = naturalRandom;
  const gid = (i: number): number => objs[i]!.index;
  const leaves: number[] = objs.map((ob) => ob.t);
  const { aims, aimOf } = aimSpots(run, o, seed);

  // Keypoints: {t, p, v (explicit or null), chain, hit (object index or -1), hold}
  const K: Keypoint[] = [];
  const push = (kp: Keypoint): void => {
    const last = K[K.length - 1];
    if (last && kp.t <= last.t + 0.5) {
      // Within half a millisecond: a hit or a follow point takes the place of
      // the keypoint before, but never of a hit (the head of a slider shorter
      // than that keeps its click, its leave is dropped).
      if ((kp.hit >= 0 || kp.chain !== null) && !(last.hit >= 0 && kp.hit < 0))
        K[K.length - 1] = kp;
      return;
    }
    K.push(kp);
  };
  const tight = o.follow;
  const lagBase = lerp(24, 0, tight); // ms behind the ball
  const winBase = lerp(240, 0, tight); // moving-average window (cuts corners and repeats)
  const tauBase = lerp(120, 10, tight); // how slowly the head offset decays (capped by the slider's length)
  const driftSpeed = 0.046 * o.drift; // px/ms while holding still
  const driftCap = 4 * o.drift; // px

  /** A drift velocity for a dwell of `dur` ms before object `i`. */
  const driftVelocity = (i: number, dur: number): Vec => {
    const a = rnd(seed, gid(i), P_DRIFT) * TAU;
    const sp = dur > 0 ? Math.min(driftSpeed, driftCap / dur) : 0;
    return [Math.cos(a) * sp, Math.sin(a) * sp];
  };

  /**
   * After the keypoint just pushed (at `tA`), rest until `tDepart` (no
   * foresight): the departure keypoint takes the
   * rest's position and velocity at that time. `key` keys the randomness:
   * the object the cursor rests after, so that the rest does not depend on
   * what comes next.
   */
  const restUntil = (key: number, tA: number, tDepart: number): void => {
    if (!(tDepart > tA + 0.5)) return;
    push({
      t: tDepart,
      p: K[K.length - 1]!.p,
      v: null,
      chain: null,
      hit: -1,
      hold: false,
      rest: { key },
    });
  };
  const holdBetween = (i: number, tA: number, pA: Vec, tB: number, pB: Vec): void => {
    // Hold keypoints in long gaps: leave a little after the previous hit, arrive a little before the next,
    // or (arrival > 0) arrive early and wait.
    const g = tB - tA;
    if (g <= 170) return;
    const D = Math.hypot(pB[0] - pA[0], pB[1] - pA[1]);
    const dep = clamp((g - 250) * 0.1, 0, 30);
    let dwell = clamp((g - 400) * 0.02, 0, 10);
    let move = g - dep - dwell;
    const need = clamp(70 + 0.6 * D, 60, 320);
    if (o.arrival > 0 && need < move) {
      const m2 = lerp(move, need, o.arrival);
      dwell += move - m2;
      move = m2;
    }
    const dv = driftVelocity(i, dwell);
    if (dwell >= 15) {
      push({
        t: tB - dwell,
        p: [pB[0] - dv[0] * dwell, pB[1] - dv[1] * dwell],
        v: dv,
        chain: null,
        hit: -1,
        hold: true,
      });
    }
  };

  /** Where the previous object left the cursor. */
  let cur: { t: number; p: Vec } | null = null;
  if (run.start) {
    // The cursor comes from an object the style does not play.
    cur = { t: run.start.t, p: run.start.p };
    push({ t: cur.t, p: cur.p, v: [0, 0], chain: null, hit: -1, hold: true });
  }
  /**
   * The cursor slows down to rest where it is until it may set off
   * towards object `i` (`notBefore`: it has appeared, plus a reaction time).
   */
  const waitFor = (i: number): void => {
    const ob = objs[i]!;
    if (!cur) return;
    const t = Math.min(ob.notBefore, ob.t);
    if (!(t > cur.t + 0.5)) {
      // Known only after the move into the keypoint before began: that
      // keypoint's velocity was set for coming to rest (`velocityAt`); the
      // move on starts slower (`lateNext`). (As the final path decides it:
      // the provisional passes of a slider's follow see the same.)
      const last = K[K.length - 1];
      const knownBy = K[K.length - 2]?.t ?? Number.NEGATIVE_INFINITY;
      if (last && last.t === cur.t && last.v === null && ob.notBefore > knownBy)
        last.lateNext = true;
      return;
    }
    // Departing at once when the object becomes known right after: the rest
    // has barely begun, so the path does not change abruptly with the time.
    restUntil(i > 0 ? gid(i - 1) : REST_KEY_START, cur.t, t);
    cur = { t, p: cur.p };
  };

  function target(i: number, ob: NaturalObject, t: number, L: number, W: number): Vec {
    // Mean of the ball over [t-L-W/2, t-L+W/2], clamped to the slider's time.
    if (W < 1) return ballAt(i, clamp(t - L, ob.t, ob.end));
    let x = 0;
    let y = 0;
    const m = 6;
    for (let j = 0; j <= m; j++) {
      const tt = clamp(t - L + W * (j / m - 0.5), ob.t, ob.end);
      const b = ballAt(i, tt);
      x += b[0];
      y += b[1];
    }
    return [x / (m + 1), y / (m + 1)];
  }

  function addSpinner(i: number, ob: NaturalObject): void {
    const dur = ob.end - ob.t;
    const pos = spinnerMotion(ob, seed, run.od, cur ? cur.p : null, context.rate);
    const start = pos(0);
    if (cur) holdBetween(i, cur.t, cur.p, ob.t, start);
    else push({ t: ob.t - 1000, p: start, v: [0, 0], chain: null, hit: -1, hold: true });
    for (let t = 0; t <= dur; t += 8) {
      const p = pos(t);
      const p1 = pos(Math.max(0, t - 2));
      const p2 = pos(t + 2);
      const dt = t === 0 ? 2 : 4;
      push({
        t: ob.t + t,
        p,
        v: [(p2[0] - p1[0]) / dt, (p2[1] - p1[1]) / dt],
        chain: `s${i}`,
        hit: t === 0 ? i : -1,
        hold: false,
        fixedV: t > 0 && t + 8 <= dur,
      });
    }
    const pe = pos(dur);
    if (ob.end > K[K.length - 1]!.t) {
      push({ t: ob.end, p: pe, v: null, chain: `s${i}`, hit: -1, hold: false });
    }
    cur = { t: ob.end, p: pe };
    leaves[i] = ob.end;
  }

  let previous: Previous | null = null;

  for (let i = 0; i < n; i++) {
    const ob = objs[i]!;
    const leftAt = cur ? cur.t : Number.NEGATIVE_INFINITY;
    waitFor(i);
    if (ob.kind === 'spinner') {
      addSpinner(i, ob);
      previous = { exit: K[K.length - 2]?.t ?? Number.NEGATIVE_INFINITY, head: null };
      continue;
    }
    const aim = aimOf(i, leftAt, previous);
    if (!cur) push({ t: ob.t - 1000, p: aim, v: [0, 0], chain: null, hit: -1, hold: true });
    else holdBetween(i, cur.t, cur.p, ob.t, aim);
    push({
      t: ob.t,
      p: aim,
      v: null,
      chain: ob.kind === 'slider' ? i : null,
      hit: i,
      hold: false,
    });
    if (ob.kind === 'circle') {
      cur = { t: ob.t, p: aim };
      leaves[i] = ob.t;
      previous = { exit: K[K.length - 2]?.t ?? Number.NEGATIVE_INFINITY, head: null };
      continue;
    }
    // Slider: follow a lagged, smoothed ball; leave after the last scoring point.
    const sc = followScale[i]!;
    const nextT = i + 1 < n ? objs[i + 1]!.t : run.nextTime;
    let leave = tight <= 0.5 ? ob.last : lerp(ob.last, ob.end, (tight - 0.5) * 2);
    if (nextT !== null && nextT < leave + 8) leave = Math.max(ob.t, Math.min(leave, nextT - 8));
    // Never before the last scoring point (still before the next click).
    if (leave < ob.last)
      leave = nextT !== null ? Math.min(ob.last, Math.max(ob.t, nextT - 1)) : ob.last;
    const L = lagBase * sc;
    const W = winBase * sc;
    const tau = Math.max(1, Math.min(tauBase, 0.4 * (leave - ob.t)) * sc);
    const b0 = target(i, ob, ob.t, L, W);
    const off0: Vec = [aim[0] - b0[0], aim[1] - b0[1]];
    // Keep the incoming motion at the head and blend into the follow (critically damped).
    const headKp = K[K.length - 1]!;
    const before = K[K.length - 2];
    // What the slider may know about the object after it: whatever is
    // known when the move into its head began (the self-check makes the whole
    // follow depend on the lean and the way out).
    const knownBy = before ? before.t : Number.NEGATIVE_INFINITY;
    let vin: Vec = [0, 0];
    if (before && headKp.t > before.t) {
      const h = headKp.t - before.t;
      const c = Math.min(1.2, flowFactor(h) * 2 * o.flow) * sc;
      vin = [((aim[0] - before.p[0]) / h) * c, ((aim[1] - before.p[1]) / h) * c];
    }
    const tb0 = target(i, ob, ob.t, L, W);
    const tb1 = target(i, ob, ob.t + 4, L, W);
    const keep = 0.5; // how much of the incoming velocity carries into the follow
    const dv0: Vec = [
      keep * vin[0] - (tb1[0] - tb0[0]) / 4 + off0[0] / tau,
      keep * vin[1] - (tb1[1] - tb0[1]) / 4 + off0[1] / tau,
    ];
    // Anticipation: in the last part of the follow, lean towards the next object.
    const nx = objs[i + 1];
    const nAim: Vec | null = nx ? (aims[i + 1] ?? [nx.x, nx.y]) : null;
    const bl = target(i, ob, leave, L, W);
    let ant: Vec = [0, 0];
    const Ta = Math.min(60, leave - ob.t);
    if (nAim && Ta > 0 && nx!.notBefore <= knownBy) {
      const dx = nAim[0] - bl[0];
      const dy = nAim[1] - bl[1];
      const l = Math.hypot(dx, dy);
      const A = Math.min(0.5 * l, 0.9 * R) * Math.max(0, 1 - tight) * 2 * sc;
      if (l > 1) ant = [(dx / l) * A, (dy / l) * A];
    }
    const fpos = (t: number): Vec => {
      const b = target(i, ob, t, L, W);
      const dt = t - ob.t;
      const e = Math.exp(-dt / tau);
      const u = Ta > 0 ? clamp((t - (leave - Ta)) / Ta, 0, 1) : 0;
      const sm = u * u * (3 - 2 * u);
      return [
        b[0] + (off0[0] + dv0[0] * dt) * e + ant[0] * sm,
        b[1] + (off0[1] + dv0[1] * dt) * e + ant[1] * sm,
      ];
    };
    const short = leave - ob.t < 70 && sc === 1;
    {
      const b1 = ballAt(i, Math.min(ob.end, ob.t + 20));
      const dx = b1[0] - ob.x;
      const dy = b1[1] - ob.y;
      const l = Math.hypot(dx, dy);
      if (l > 0.5) headKp.side = [dx / l, dy / l];
    }
    // A kick slider is part of the flow: no follow points, the head keeps its flow tangent (set later).
    if (!short) {
      const p1 = fpos(ob.t);
      const p2 = fpos(ob.t + 2);
      headKp.v = [(p2[0] - p1[0]) / 2, (p2[1] - p1[1]) / 2];
    }
    const step = sc === 0 ? 8 : 16;
    for (let t = ob.t + step; !short && t < leave - 4; t += step) {
      const p = fpos(t);
      const p1 = fpos(t - 2);
      const p2 = fpos(t + 2);
      push({
        t,
        p,
        v: [(p2[0] - p1[0]) / 4, (p2[1] - p1[1]) / 4],
        chain: i,
        hit: -1,
        hold: false,
        fixedV: true,
      });
    }
    const pl = fpos(leave);
    push({
      t: leave,
      p: pl,
      v: null,
      chain: i,
      hit: -1,
      hold: false,
      leave: true,
      ...(final ? {} : { knownBy }),
    });
    cur = { t: leave, p: pl };
    leaves[i] = leave;
    previous = {
      exit: final ? (K[K.length - 2]?.t ?? Number.NEGATIVE_INFINITY) : knownBy,
      head: knownBy,
    };
  }
  // Before an object the style does not play, rest until it may be set off towards.
  if (cur && !run.endHold && run.nextKnown !== null && run.nextKnown > cur.t + 0.5) {
    restUntil(n > 0 ? gid(n - 1) : REST_KEY_START, cur.t, run.nextKnown);
    cur = { t: run.nextKnown, p: cur.p };
  }
  const endKp = K[K.length - 1];
  // At the end of the map: rest for a second (as before any object that
  // has not appeared yet, so the last objects do not know they are last).
  if (cur && run.endHold) restUntil(n > 0 ? gid(n - 1) : REST_KEY_START, cur.t, cur.t + 1000);

  const end = cur && endKp ? { t: cur.t, keypoint: endKp } : null;
  return { keypoints: K, leaves, end };
}
