// While a failure effect shows over a play that a renderer of another skin draws, the effect has to
// change both plays alike: it writes to both and reads the host's.

import type { LookTarget } from './types.ts';

class Pair implements LookTarget {
  private readonly a: LookTarget;
  private readonly b: LookTarget;

  constructor(a: LookTarget, b: LookTarget) {
    this.a = a;
    this.b = b;
  }

  get y(): number {
    return this.a.y;
  }

  set y(pixels: number) {
    this.a.y = pixels;
    if (!this.b.destroyed) this.b.y = pixels;
  }

  get alpha(): number {
    return this.a.alpha;
  }

  set alpha(value: number) {
    this.a.alpha = value;
    if (!this.b.destroyed) this.b.alpha = value;
  }

  get destroyed(): boolean {
    return this.a.destroyed;
  }
}

/** The play of `host` and of `other` as one. */
export function lookPair(host: LookTarget, other: LookTarget): LookTarget {
  return new Pair(host, other);
}
