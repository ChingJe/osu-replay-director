import { Sprite, Texture } from 'pixi.js';
import type { HitObject } from '@ord/core';
import { frameIndex } from '../animation.ts';
import type { RenderContext } from '../context.ts';
import {
  followPoint,
  followPointCount,
  followPointFadeOutTime,
  followPointFraction,
  followPointPreempt,
} from '../anim/follow-points.ts';

const pointState = { alpha: 0, scale: 1, lag: 0 };

/** The trail of follow points between two consecutive objects of a combo. Pooled like object views. */
export class FollowPointsView {
  private readonly context: RenderContext;
  private readonly sprites: Sprite[] = [];
  private count = 0;
  private startX = 0;
  private startY = 0;
  private deltaX = 0;
  private deltaY = 0;
  private distance = 0;
  private previousEnd = 0;
  private nextStart = 0;

  constructor(context: RenderContext) {
    this.context = context;
  }

  /**
   * Shows the follow points between `previous` and `next`, the pair at `index` in the beatmap.
   * The index puts the pair's sprites in their own place in the layer, so that where two pairs'
   * points overlap the one with the higher index is on top whatever order the views were given out in.
   */
  attach(previous: HitObject, next: HitObject, index: number): void {
    const from = previous.stackedEndPosition;
    const to = next.stackedPosition;
    this.startX = from.x;
    this.startY = from.y;
    this.deltaX = to.x - from.x;
    this.deltaY = to.y - from.y;
    this.distance = Math.hypot(this.deltaX, this.deltaY);
    this.previousEnd = previous.endTime;
    this.nextStart = next.time;
    this.count = followPointCount(this.distance);

    const rotation = Math.atan2(this.deltaY, this.deltaX);
    const layer = this.context.layers.followPoints;
    while (this.sprites.length < this.count) {
      const sprite = new Sprite();
      sprite.anchor.set(0.5);
      this.sprites.push(sprite);
    }
    for (let k = 0; k < this.sprites.length; k++) {
      const sprite = this.sprites[k]!;
      if (k < this.count) {
        sprite.rotation = rotation;
        sprite.zIndex = index;
        sprite.visible = false;
        layer.addChild(sprite);
      } else {
        sprite.removeFromParent();
      }
    }
  }

  update(time: number): void {
    const context = this.context;
    const frames = context.textures.animation('followpoint');
    if (frames.length === 0) return;
    const animated = frames.length > 1;
    const duration = context.textures.frameDuration('followpoint');
    const preempt = followPointPreempt(context.preempt);

    for (let k = 0; k < this.count; k++) {
      const sprite = this.sprites[k]!;
      const fraction = followPointFraction(k, this.distance);
      const fadeOutTime = followPointFadeOutTime(fraction, this.previousEnd, this.nextStart);
      const fadeInTime = fadeOutTime - preempt;
      followPoint(pointState, time, fadeInTime, fadeOutTime, context.fadeIn, !animated);
      sprite.visible = pointState.alpha > 0;
      if (!sprite.visible) continue;
      sprite.alpha = pointState.alpha;
      sprite.scale.set(context.circleScale * pointState.scale);
      const at = fraction - pointState.lag;
      sprite.position.set(this.startX + this.deltaX * at, this.startY + this.deltaY * at);
      sprite.texture =
        frames[frameIndex(time - fadeInTime, frames.length, duration, false)] ?? Texture.EMPTY;
    }
  }

  detach(): void {
    for (const sprite of this.sprites) sprite.removeFromParent();
    this.count = 0;
  }

  destroy(): void {
    for (const sprite of this.sprites) sprite.destroy();
    this.sprites.length = 0;
  }
}
