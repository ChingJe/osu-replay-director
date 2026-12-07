/**
 * Two renderers' picture as one {@link StageLook}. While the player shows a failure effect over a
 * play drawn by a renderer of another skin, the effect has to change both pictures alike: the
 * host's (the background, what is behind the playfield) and the other's (the play). It is given
 * this pair as the picture; whatever it sets goes to both, and what it reads is the host's.
 */

import type { Filter } from 'pixi.js';
import type { LookTarget, StageLook } from './types.ts';

/** `a` and `b` as one target: read from `a`, written to both (to `b` while it is not destroyed). */
function pairOf(a: LookTarget, b: LookTarget): LookTarget {
  return {
    get y() {
      return a.y;
    },
    set y(pixels: number) {
      a.y = pixels;
      if (!b.destroyed) b.y = pixels;
    },
    get alpha() {
      return a.alpha;
    },
    set alpha(value: number) {
      a.alpha = value;
      if (!b.destroyed) b.alpha = value;
    },
    get destroyed() {
      return a.destroyed;
    },
  };
}

/** The picture of `host` and of `other` as one. */
export function lookPair(host: StageLook, other: StageLook): StageLook {
  const a = host.stage;
  const b = other.stage;
  const stage = Object.assign(pairOf(a, b), {
    get filters(): readonly Filter[] {
      return a.filters;
    },
    set filters(value: Filter[] | null) {
      a.filters = value;
      if (!b.destroyed) b.filters = value;
    },
  });
  return { stage, play: pairOf(host.play, other.play) };
}
