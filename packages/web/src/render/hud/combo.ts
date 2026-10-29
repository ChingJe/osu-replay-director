/**
 * The combo counter in the bottom left corner, with its feedback when the
 * combo grows: a fading enlarged copy and a small bump.
 */

import { Container } from 'pixi.js';
import { easeOutQuad } from '../anim/easing.ts';
import { SpriteText, spriteTextSize } from '../sprite-text.ts';
import type { Layout } from '../layout.ts';
import type { HudState } from '../types.ts';
import { skinFrameSize } from './element.ts';
import type { FrameLayout, HudElement, HudSkin, SkinBox } from './element.ts';

const COMBO_MARGIN = 10;
const COMBO_SCALE = 1.28;
const COMBO_POP_DURATION = 300;
const COMBO_POP_SCALE = 1.56;
const COMBO_POP_ALPHA = 0.6;
const COMBO_BUMP_DURATION = 100;
const COMBO_BUMP_SCALE = 1.1;
/** A combo change only pops when time moved forward by at most this much since the last frame (not after a seek). */
const COMBO_POP_MAX_STEP = 250;
/** The combo the box the layout places is measured by. */
const NATURAL_COMBO = '000x';

export class ComboCounter implements HudElement {
  readonly display = new Container();
  private readonly combo: SpriteText;
  private readonly pop: SpriteText;
  private shown = -1;
  /** Beatmap time of the last combo increase, for the pop animation. */
  private grewAt = Number.NEGATIVE_INFINITY;
  private lastTime = Number.NaN;
  /** The size of a combo of three digits, in skin pixels. */
  private readonly size: { readonly width: number; readonly height: number };

  constructor({ textures, ini }: HudSkin) {
    const options = {
      glyphs: textures.font('combo'),
      overlap: ini.fonts.comboOverlap,
      originX: 0,
      originY: 1,
    };
    const size = spriteTextSize(options, NATURAL_COMBO);
    this.size = { width: size.width * COMBO_SCALE, height: size.height * COMBO_SCALE };
    this.pop = new SpriteText(options);
    this.combo = new SpriteText(options);
    this.display.addChild(this.pop.container, this.combo.container);
  }

  layout({ frame }: FrameLayout): void {
    this.display.scale.set(frame.skinScale);
    this.combo.container.position.set(COMBO_MARGIN, skinFrameSize(frame).height - COMBO_MARGIN);
    this.pop.container.position.copyFrom(this.combo.container.position);
  }

  /** A combo of three digits in the bottom left corner, which stays put. */
  naturalBox(frame: Layout): SkinBox {
    const bottom = skinFrameSize(frame).height - COMBO_MARGIN;
    return {
      x: COMBO_MARGIN,
      y: bottom - this.size.height,
      ...this.size,
      alignX: 0,
      alignY: 1,
    };
  }

  update(state: Readonly<HudState>, time: number): void {
    const combo = Math.max(0, Math.round(state.combo));
    if (combo !== this.shown) {
      // Only a combo growing during continuous playback pops, not one changed by a seek.
      const step = time - this.lastTime;
      const continuous = step >= 0 && step <= COMBO_POP_MAX_STEP;
      this.grewAt = continuous && combo > this.shown ? time : Number.NEGATIVE_INFINITY;
      this.shown = combo;
      const text = `${combo}x`;
      this.combo.setText(text);
      this.pop.setText(text);
    }
    if (time < this.grewAt) this.grewAt = Number.NEGATIVE_INFINITY;
    this.lastTime = time;
    const sinceGrowth = time - this.grewAt;
    const pop = this.pop.container;
    pop.visible = sinceGrowth < COMBO_POP_DURATION;
    if (pop.visible) {
      const p = sinceGrowth / COMBO_POP_DURATION;
      pop.alpha = COMBO_POP_ALPHA * (1 - p);
      pop.scale.set(COMBO_SCALE * (COMBO_POP_SCALE - (COMBO_POP_SCALE - 1) * easeOutQuad(p)));
    }
    const bump =
      sinceGrowth < COMBO_BUMP_DURATION
        ? 1 + (COMBO_BUMP_SCALE - 1) * (1 - Math.abs(1 - (2 * sinceGrowth) / COMBO_BUMP_DURATION))
        : 1;
    this.combo.container.scale.set(COMBO_SCALE * bump);
  }

  setVisible(visible: boolean): void {
    this.display.visible = visible;
  }

  /** Forgets the pop of an earlier attempt. */
  reset(): void {
    this.grewAt = Number.NEGATIVE_INFINITY;
    this.lastTime = Number.NaN;
    this.shown = -1;
  }

  destroy(): void {
    this.display.destroy({ children: true });
  }
}
