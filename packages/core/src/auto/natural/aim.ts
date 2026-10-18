/**
 * Where the natural cursor clicks circles and slider heads: the centre plus
 * a correlated Gaussian offset, small mean shifts, stacks sweeping slowly,
 * at most 0.8 radii from the centre.
 */

import { P_AIM, P_STACK, gauss2, naturalRandom } from './random.ts';
import type { NaturalOptions, NaturalRun, Vec } from './types.ts';

const TAU = Math.PI * 2;

/**
 * How the object before uses the next one: until when the way out of
 * it may use the next object (`exit`), and for a slider the time its
 * follow was decided with (`head`).
 */
export interface Previous {
  readonly exit: number;
  readonly head: number | null;
}

export interface AimSpots {
  /**
   * Per object: its spot before the shift towards the object after it
   * (null for spinners).
   */
  readonly aims: readonly (Vec | null)[];
  /**
   * Object `i`'s spot with the small shift towards the object after it
   * (no foresight): only when that object is known by the time this spot
   * is first used: the start of the move into it (`leftAt`), or earlier when
   * the way out of the object before (`previous`) already heads here.
   * Called once per circle or slider, in order.
   */
  readonly aimOf: (i: number, leftAt: number, previous: Previous | null) => Vec;
}

export function aimSpots(run: NaturalRun, o: NaturalOptions, seed: number): AimSpots {
  const R = run.radius;
  const objs = run.objects;
  const n = objs.length;
  const sigma = o.scatter * 0.4 * R;
  const rnd = naturalRandom;
  // Random streams are keyed by the object's index in the whole beatmap, so a part of a map computed alone
  // gives the same randomness as the whole map.
  const gid = (i: number): number => objs[i]!.index;

  /** Rough spot of an object for its neighbours: its position. */
  const refPoint = (i: number): Vec => [objs[i]!.x, objs[i]!.y];
  const refEnd = (i: number): Vec =>
    objs[i]!.kind === 'slider' ? [objs[i]!.ex, objs[i]!.ey] : [objs[i]!.x, objs[i]!.y];

  const aims: (Vec | null)[] = new Array<Vec | null>(n).fill(null);
  let prevNoise: Vec = [0, 0];
  let prevT = -1e9;
  for (let i = 0; i < n; i++) {
    const ob = objs[i]!;
    if (ob.kind === 'spinner') {
      prevT = -1e9;
      continue;
    }
    const gap = ob.t - prevT;
    const rho = Math.exp(-gap / 200);
    const g = gauss2(seed, gid(i), P_AIM);
    const k = Math.sqrt(1 - rho * rho);
    const noise: Vec = [rho * prevNoise[0] + k * g[0], rho * prevNoise[1] + k * g[1]];
    prevNoise = noise;
    prevT = ob.t;
    const prev = objs[i - 1] && objs[i - 1]!.kind !== 'spinner' ? i - 1 : -1;
    let ax = ob.x + noise[0] * sigma;
    let ay = ob.y + noise[1] * sigma;
    // Small mean shifts seen in the human data: a little short along the way in, a little towards the next object.
    const shift = o.scatter * 2 * R;
    if (prev >= 0) {
      const [px, py] = refEnd(prev);
      const d = Math.hypot(ob.x - px, ob.y - py);
      if (d > 1) {
        ax -= ((ob.x - px) / d) * 0.03 * shift;
        ay -= ((ob.y - py) / d) * 0.03 * shift;
      }
    }
    // The shift towards the next object is added by `aimOf`, once it
    // is known when this spot is first used (no foresight).
    aims[i] = [ax, ay];
  }
  // Stacks: notes on (almost) the same spot share one slowly sweeping offset
  // (the spots themselves are set by `aimOf`).
  const sweep = 0.04 * o.drift; // px/ms
  /** For a note of a stack after its first: the first note and the sweep's direction. */
  const stackOf: ({ first: number; angle: number } | null)[] = new Array(n).fill(null);
  /** For the first note of a stack: its offset from its centre, once its spot is set. */
  const stackBase: (Vec | null)[] = new Array(n).fill(null);
  for (let i = 0; i < n; i++) {
    if (objs[i]!.kind !== 'circle') continue;
    let j = i;
    while (
      j + 1 < n &&
      objs[j + 1]!.kind === 'circle' &&
      Math.hypot(objs[j + 1]!.x - objs[j]!.x, objs[j + 1]!.y - objs[j]!.y) < 0.3 * R &&
      objs[j + 1]!.t - objs[j]!.t <= 300
    ) {
      j++;
    }
    if (j === i) continue;
    const angle = rnd(seed, gid(i), P_STACK) * TAU;
    for (let k = i + 1; k <= j; k++) stackOf[k] = { first: i, angle };
    i = j;
  }

  const aimOf = (i: number, leftAt: number, previous: Previous | null): Vec => {
    const ob = objs[i]!;
    const next = objs[i + 1];
    const clampTo = (off: Vec, radius: number): Vec => {
      const l = Math.hypot(off[0], off[1]);
      return l > radius ? [(off[0] * radius) / l, (off[1] * radius) / l] : off;
    };
    let usedFrom = leftAt;
    if (previous && ob.notBefore <= previous.exit) usedFrom = Math.min(usedFrom, previous.exit);
    if (previous && previous.head !== null && ob.notBefore <= previous.head) {
      usedFrom = Math.min(usedFrom, previous.head);
    }
    const known = next !== undefined && next.notBefore <= usedFrom;
    const stack = stackOf[i];
    let off: Vec;
    if (stack) {
      // A later note of a stack: the first note's offset, swept along.
      const base = stackBase[stack.first]!;
      const dt = ob.t - objs[stack.first]!.t;
      off = clampTo(
        [
          base[0] + Math.cos(stack.angle) * sweep * dt,
          base[1] + Math.sin(stack.angle) * sweep * dt,
        ],
        0.6 * R,
      );
    } else {
      let [ax, ay] = aims[i]!;
      if (known && next.kind !== 'spinner') {
        const [qx, qy] = refPoint(i + 1);
        const d = Math.hypot(qx - ob.x, qy - ob.y);
        const shift = o.scatter * 2 * R;
        if (d > 1) {
          ax += ((qx - ob.x) / d) * 0.05 * shift;
          ay += ((qy - ob.y) / d) * 0.05 * shift;
        }
      }
      off = [ax - ob.x, ay - ob.y];
      // The first note of a stack: kept within 0.6 radii like the others
      // when the next note is known by then.
      if (stackOf[i + 1]?.first === i) {
        stackBase[i] = off;
        if (known) off = clampTo(off, 0.6 * R);
      }
    }
    off = clampTo(off, 0.8 * R);
    return [ob.x + off[0], ob.y + off[1]];
  };

  return { aims, aimOf };
}
