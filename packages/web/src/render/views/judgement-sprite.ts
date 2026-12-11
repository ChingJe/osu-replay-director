/** The hit300 / hit100 / hit50 / hit0 sprite shown where an object was judged. */

import { Sprite, Texture } from 'pixi.js';
import type { Container } from 'pixi.js';
import { frameIndex } from '../animation.ts';
import type { RenderContext } from '../context.ts';
import type { AnimationName } from '../skin-textures.ts';
import type { BaseResult } from '@ord/core';
import { createJudgementState, judgement, shownJudgement } from '../anim/judgement.ts';
import type { ObjectPlayState } from '../types.ts';

const ELEMENT: Readonly<Record<BaseResult, AnimationName>> = {
  0: 'hit0',
  50: 'hit50',
  100: 'hit100',
  300: 'hit300',
};

const state = createJudgementState();

/** How much of a millisecond one object index is in a judgement's `zIndex`. */
const TIE_STEP = 1e-7;

export class JudgementSprite {
  private readonly context: RenderContext;
  private readonly sprite = new Sprite();
  private readonly layer: Container;
  private objectIndex = 0;

  constructor(context: RenderContext) {
    this.context = context;
    this.layer = context.layers.judgements;
    this.sprite.anchor.set(0.5);
    this.sprite.visible = false;
  }

  /**
   * Puts the sprite in the judgements layer. Where two judgements overlap, the one given later is
   * on top, as in lazer, which draws the latest judgement front-most (it depths them by their
   * absolute time); the object's index only settles judgements given at the same time. The
   * `zIndex` is set from the judgement itself in `update`, so it does not depend on the order the
   * views were given out in.
   */
  attach(objectIndex: number): void {
    this.objectIndex = objectIndex;
    this.layer.addChild(this.sprite);
  }

  detach(): void {
    this.sprite.removeFromParent();
    this.sprite.visible = false;
  }

  /**
   * @param played The object's judgement (none while `result` is null) and when it was given.
   * @param seed Stable per-object number that fixes the random tilt of a miss.
   */
  update(
    time: number,
    played: Readonly<Pick<ObjectPlayState, 'result' | 'judgedTime'>>,
    x: number,
    y: number,
    seed: number,
  ): void {
    const sprite = this.sprite;
    // Hiding 300s is an option of the renderer, not of the skin: the skin's
    // hit300 image stays as it is.
    const shown = shownJudgement(played.result, this.context.hideHit300);
    if (shown === null || played.judgedTime === null) {
      sprite.visible = false;
      return;
    }
    // Later judgements in front; the index (far below a millisecond in a thousand objects) breaks ties.
    sprite.zIndex = played.judgedTime + this.objectIndex * TIE_STEP;
    const frames = this.context.textures.animation(ELEMENT[shown]);
    const elapsed = time - played.judgedTime;
    judgement(state, elapsed, shown === 0, frames.length > 1, this.context.modernSkin, seed);
    if (state.alpha <= 0 || frames.length === 0) {
      sprite.visible = false;
      return;
    }
    const duration = this.context.textures.frameDuration(ELEMENT[shown]);
    sprite.texture = frames[frameIndex(elapsed, frames.length, duration, false)] ?? Texture.EMPTY;
    const scale = this.context.circleScale;
    sprite.visible = true;
    sprite.alpha = state.alpha;
    sprite.rotation = state.rotation;
    sprite.scale.set(scale * state.scale);
    sprite.position.set(x, y + state.offsetY * scale);
  }

  destroy(): void {
    this.sprite.destroy();
  }
}
