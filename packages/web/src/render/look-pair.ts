/**
 * Two renderers' picture as one {@link StageLook}. While the player shows a failure effect over a
 * play drawn by a renderer of another skin, the effect has to change both pictures alike: the
 * host's (the background, what is behind the playfield) and the other's (the play). It is given
 * this pair as the picture; whatever it sets goes to both, and what it reads is the host's.
 */

import type { Filter } from 'pixi.js';
import type { LookTarget, StageLook } from './types.ts';

/** `a` and `b` as one target: read from `a`, written to both (to `b` while it is not destroyed). */
class Pair<T extends LookTarget> implements LookTarget {
  protected readonly a: T;
  protected readonly b: T;

  constructor(a: T, b: T) {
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

class StagePair extends Pair<StageLook['stage']> {
  get filters(): readonly Filter[] {
    return this.a.filters;
  }

  set filters(value: Filter[] | null) {
    this.a.filters = value;
    if (!this.b.destroyed) this.b.filters = value;
  }
}

/** The picture of `host` and of `other` as one. */
export function lookPair(host: StageLook, other: StageLook): StageLook {
  return {
    stage: new StagePair(host.stage, other.stage),
    play: new Pair(host.play, other.play),
  };
}
