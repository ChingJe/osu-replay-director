/**
 * The marks of a slider's missed points, as osu!lazer shows them for its own
 * rules: a missed tail gets the skin's `sliderendmiss` image and a missed
 * tick, repeat or head its `slidertickmiss` image, each at the point
 * (Copyright (c) ppy Pty Ltd, MIT Licence; see THIRD_PARTY_NOTICES.md).
 */

import { Sprite, Texture } from 'pixi.js';
import type { Slider } from '@ord/core';
import { frameIndex } from '../animation.ts';
import type { RenderContext } from '../context.ts';
import {
  MISS_MARK_MAX_DURATION,
  createMissMarkState,
  legacyMissMark,
} from '../anim/slider-miss-mark.ts';
import { MISS_MARK_ELEMENT } from '../slider-miss-look.ts';
import type { SliderMissMark } from '../types.ts';

const state = createMissMarkState();

export class SliderMissMarks {
  private readonly context: RenderContext;
  private readonly slots: Sprite[] = [];
  private shown = 0;

  constructor(context: RenderContext) {
    this.context = context;
  }

  attach(): void {
    for (const slot of this.slots) this.layer.addChild(slot);
  }

  detach(): void {
    for (const slot of this.slots) slot.removeFromParent();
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
    for (let i = first; i < this.slots.length; i++) this.slots[i]!.visible = false;
  }

  private slot(index: number): Sprite {
    let slot = this.slots[index];
    if (!slot) {
      slot = new Sprite(Texture.EMPTY);
      slot.anchor.set(0.5);
      this.slots.push(slot);
      this.layer.addChild(slot);
    }
    return slot;
  }

  /** Whether the mark showed anything. */
  private draw(index: number, mark: SliderMissMark, slider: Slider, elapsed: number): boolean {
    const { circleScale, missMarkLooks, textures } = this.context;
    if (missMarkLooks[mark.kind] === 'none') return false;
    const position = slider.events[mark.eventIndex]!.stackedPosition;
    const element = MISS_MARK_ELEMENT[mark.kind];
    const frames = textures.animation(element);
    if (frames.length === 0) return false;
    legacyMissMark(state, elapsed, frames.length > 1);
    // `GetAnimation("sliderendmiss", true, false)`: an animation that does not loop.
    if (state.alpha <= 0) return false;
    const sprite = this.slot(index);
    sprite.visible = true;
    sprite.texture =
      frames[frameIndex(elapsed, frames.length, textures.frameDuration(element), false)] ??
      Texture.EMPTY;
    sprite.alpha = state.alpha;
    sprite.scale.set(circleScale * state.scale);
    sprite.position.set(position.x, position.y);
    // The latest mark is in front (lazer draws the latest judgement front-most); the slider's index settles equal times.
    sprite.zIndex = mark.time + slider.index * 1e-7;
    return true;
  }

  destroy(): void {
    for (const slot of this.slots) slot.destroy();
    this.slots.length = 0;
  }
}
