/**
 * The marks of a slider's missed points, as osu!lazer shows them for its own
 * rules: a missed tail gets a grey mark and a missed tick, repeat or head a
 * red one, each at the point (Copyright (c) ppy Pty Ltd, MIT Licence; see
 * THIRD_PARTY_NOTICES.md). A skin's `sliderendmiss` and `slidertickmiss`
 * images are drawn when it has them, lazer's own circle otherwise.
 */

import { Graphics, Sprite, Texture } from 'pixi.js';
import type { Slider } from '@ord/core';
import { frameIndex } from '../animation.ts';
import type { RenderContext } from '../context.ts';
import {
  DEFAULT_MISS_MARK_SIZE,
  MISS_MARK_COLOUR,
  MISS_MARK_MAX_DURATION,
  createMissMarkState,
  defaultMissMark,
  legacyMissMark,
} from '../anim/slider-miss-mark.ts';
import { MISS_MARK_ELEMENT } from '../slider-miss-look.ts';
import type { SliderMissMark } from '../types.ts';

const state = createMissMarkState();

/** One mark on screen: the skin's image or the default circle. */
interface Slot {
  readonly sprite: Sprite;
  readonly circle: Graphics;
}

export class SliderMissMarks {
  private readonly context: RenderContext;
  private readonly slots: Slot[] = [];
  private shown = 0;

  constructor(context: RenderContext) {
    this.context = context;
  }

  attach(): void {
    for (const slot of this.slots) this.layer.addChild(slot.sprite, slot.circle);
  }

  detach(): void {
    for (const slot of this.slots) {
      slot.sprite.removeFromParent();
      slot.circle.removeFromParent();
    }
    this.hideFrom(0);
  }

  /** Draws the marks of `marks` that are on screen at `time`; each one at its point of `slider`. */
  update(time: number, slider: Slider, marks: readonly SliderMissMark[] | null): void {
    this.shown = 0;
    if (marks !== null) {
      for (const mark of marks) {
        const elapsed = time - mark.time;
        if (elapsed < 0 || elapsed >= MISS_MARK_MAX_DURATION) continue;
        if (this.draw(this.shown, mark, slider, elapsed)) this.shown++;
      }
    }
    this.hideFrom(this.shown);
  }

  private get layer() {
    return this.context.layers.missMarks;
  }

  private hideFrom(first: number): void {
    for (let i = first; i < this.slots.length; i++) {
      this.slots[i]!.sprite.visible = false;
      this.slots[i]!.circle.visible = false;
    }
  }

  private slot(index: number): Slot {
    let slot = this.slots[index];
    if (!slot) {
      const sprite = new Sprite(Texture.EMPTY);
      sprite.anchor.set(0.5);
      const circle = new Graphics().circle(0, 0, DEFAULT_MISS_MARK_SIZE / 2).fill(0xffffff);
      circle.blendMode = 'add';
      slot = { sprite, circle };
      this.slots.push(slot);
      this.layer.addChild(sprite, circle);
    }
    return slot;
  }

  /** Whether the mark showed anything. */
  private draw(index: number, mark: SliderMissMark, slider: Slider, elapsed: number): boolean {
    const { circleScale, missMarkLooks, textures } = this.context;
    const look = missMarkLooks[mark.kind];
    if (look === 'none') return false;
    const position = slider.events[mark.eventIndex]!.stackedPosition;
    const scale = circleScale;

    if (look === 'default') {
      defaultMissMark(state, elapsed);
      if (state.alpha <= 0) return false;
      const { circle, sprite } = this.slot(index);
      sprite.visible = false;
      circle.visible = true;
      circle.tint = MISS_MARK_COLOUR[mark.kind];
      circle.alpha = state.alpha;
      circle.scale.set(scale * state.scale);
      circle.position.set(position.x, position.y);
      circle.zIndex = -mark.time;
      return true;
    }

    const element = MISS_MARK_ELEMENT[mark.kind];
    const frames = textures.animation(element);
    if (frames.length === 0) return false;
    legacyMissMark(state, elapsed, frames.length > 1);
    // `GetAnimation("sliderendmiss", true, false)`: an animation that does not loop.
    if (state.alpha <= 0) return false;
    const { circle, sprite } = this.slot(index);
    circle.visible = false;
    sprite.visible = true;
    sprite.texture =
      frames[frameIndex(elapsed, frames.length, textures.frameDuration(element), false)] ??
      Texture.EMPTY;
    sprite.alpha = state.alpha;
    sprite.scale.set(scale * state.scale);
    sprite.position.set(position.x, position.y);
    sprite.zIndex = -mark.time;
    return true;
  }

  destroy(): void {
    for (const slot of this.slots) {
      slot.sprite.destroy();
      slot.circle.destroy();
    }
    this.slots.length = 0;
  }
}
