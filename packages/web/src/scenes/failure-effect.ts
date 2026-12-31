/**
 * The failure effect over the gameplay at the fail, at `progress` 0–1 of the effect, as the game
 * does it: the play (objects, spinners, the cursor) sinks (down by 0–20 % of the frame's height,
 * ease-in) and fades, while the background stays where it is under the `failureShade`. The caller
 * draws the play at `slowedTime`, so that it slows to a stop.
 */

import { Container, Graphics } from 'pixi.js';
import { clampUnit } from '@ord/core';
import type { LookTarget } from '../render/types.ts';
import { failureShade } from './failure-shade.ts';

interface FrameSize {
  readonly width: number;
  readonly height: number;
}

export interface FailureEffect {
  readonly display: Container;
  /**
   * Applies the effect at `progress` to `play` (the renderer's play alone) and draws its overlay,
   * both at `opacity` (1 when absent, as for a composed frame, which fades the drawn layer).
   * `rests`: the effect stays on the picture after its end, as with two plays.
   */
  update(
    play: LookTarget,
    progress: number,
    frame: FrameSize,
    rests: boolean,
    opacity?: number,
  ): void;
  destroy(): void;
}

/** How far the effect sinks the playfield, of the frame's height. */
const SINK = 0.2;

class Sinking implements FailureEffect {
  readonly display = new Container({ label: 'failure' });
  private readonly dark = new Graphics();
  private readonly tint = new Graphics();
  /** The play the effect changes, and how it was before the first change, to put back. */
  private changed: { readonly play: LookTarget; y: number; alpha: number } | null = null;

  constructor() {
    this.display.addChild(this.dark, this.tint);
  }

  update(play: LookTarget, progress: number, frame: FrameSize, rests: boolean, opacity = 1): void {
    const before = this.before(play);
    const p = clampUnit(progress);
    const sink = p * p;
    // Only the play sinks and fades; the background stays and darkens under the tint.
    play.y = before.y + SINK * frame.height * sink;
    play.alpha = before.alpha * (1 - sink) * opacity;
    this.display.alpha = opacity;
    const shade = failureShade(p, rests);
    this.dark
      .clear()
      .rect(0, 0, frame.width, frame.height)
      .fill({ color: 0x000000, alpha: shade.dark });
    this.tint
      .clear()
      .rect(0, 0, frame.width, frame.height)
      .fill({ color: shade.redColour, alpha: shade.red });
  }

  /** How `play` was before the effect first touched it; another play changed before is put back. */
  private before(play: LookTarget): { y: number; alpha: number } {
    if (this.changed?.play !== play) {
      this.restore();
      this.changed = { play, y: play.y, alpha: play.alpha };
    }
    return this.changed;
  }

  private restore(): void {
    const { changed } = this;
    this.changed = null;
    if (changed === null || changed.play.destroyed) return;
    changed.play.y = changed.y;
    changed.play.alpha = changed.alpha;
  }

  destroy(): void {
    this.restore();
    this.display.destroy({ children: true });
  }
}

export function createFailureEffect(): FailureEffect {
  return new Sinking();
}
