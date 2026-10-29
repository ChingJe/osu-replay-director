/** The accuracy, below the score. */

import { Container } from 'pixi.js';
import { clamp01 } from '../anim/easing.ts';
import { formatAccuracy } from '../font-layout.ts';
import type { GlyphMap } from '../skin-textures.ts';
import { SpriteText, spriteTextSize } from '../sprite-text.ts';
import type { SpriteTextOptions } from '../sprite-text.ts';
import type { Layout } from '../layout.ts';
import type { HudState } from '../types.ts';
import { skinFrameSize } from './element.ts';
import type { FrameLayout, HudElement, HudSkin, SkinBox } from './element.ts';
import { ACCURACY_MARGIN_X, ACCURACY_SCALE, accuracyTop, shownScore } from './score-layout.ts';

export class AccuracyCounter implements HudElement {
  readonly display = new Container();
  private readonly text: SpriteText;
  private readonly scoreFont: GlyphMap;
  /** Accuracy in hundredths of a percent, as last shown. */
  private shown = -1;
  /** The score the accuracy was placed below. */
  private placedFor = -1;
  private frameWidth = 0;

  /** The size of `100.00%`, in skin pixels. */
  private readonly size: { readonly width: number; readonly height: number };

  constructor({ textures, ini }: HudSkin) {
    this.scoreFont = textures.font('score');
    const options: SpriteTextOptions = {
      glyphs: this.scoreFont,
      overlap: ini.fonts.scoreOverlap,
      originX: 1,
      originY: 0,
      fixedWidthDigits: true,
    };
    this.text = new SpriteText(options);
    const size = spriteTextSize(options, formatAccuracy(1));
    this.size = { width: size.width * ACCURACY_SCALE, height: size.height * ACCURACY_SCALE };
    this.text.container.scale.set(ACCURACY_SCALE);
    this.display.addChild(this.text.container);
  }

  layout({ frame }: FrameLayout): void {
    this.display.scale.set(frame.skinScale);
    this.frameWidth = skinFrameSize(frame).width;
    this.place(Math.max(0, this.placedFor));
  }

  /** `100.00%` below a score of 0, its top right corner staying put. */
  naturalBox(frame: Layout): SkinBox {
    const right = skinFrameSize(frame).width - ACCURACY_MARGIN_X;
    const top = accuracyTop(this.scoreFont, 0);
    return { x: right - this.size.width, y: top, ...this.size, alignX: 1, alignY: 0 };
  }

  update(state: Readonly<HudState>): void {
    const score = shownScore(state.score);
    if (score !== this.placedFor) this.place(score);
    const accuracy = Math.round(clamp01(state.accuracy) * 10000);
    if (accuracy === this.shown) return;
    this.shown = accuracy;
    this.text.setText(formatAccuracy(state.accuracy));
  }

  /** Below the score: how far down depends on the digits the score shows. */
  private place(score: number): void {
    this.placedFor = score;
    this.text.container.position.set(
      this.frameWidth - ACCURACY_MARGIN_X,
      accuracyTop(this.scoreFont, score),
    );
  }

  setVisible(visible: boolean): void {
    this.display.visible = visible;
  }

  destroy(): void {
    this.display.destroy({ children: true });
  }
}
