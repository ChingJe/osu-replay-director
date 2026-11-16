/** The score counter, in the top right corner of the frame. */

import { Container } from 'pixi.js';
import { SCORE_DIGITS, formatScore, scoreDigits } from '../font-layout.ts';
import { SpriteText, spriteTextSize } from '../sprite-text.ts';
import type { SpriteTextOptions } from '../sprite-text.ts';
import type { Layout } from '../layout.ts';
import type { HudState } from '../types.ts';
import { skinFrameSize } from './element.ts';
import type { FrameLayout, HudElement, HudSkin, SkinBox } from './element.ts';
import { SCORE_MARGIN, SCORE_SCALE, shownScore } from './score-layout.ts';

export class ScoreCounter implements HudElement {
  readonly display = new Container();
  private readonly text: SpriteText;
  /** The size of a score of eight digits, in skin pixels. */
  private readonly size: { readonly width: number; readonly height: number };
  private shown = '';

  constructor({ textures, ini }: HudSkin) {
    const options: SpriteTextOptions = {
      glyphs: textures.font('score'),
      overlap: ini.fonts.scoreOverlap,
      originX: 1,
      originY: 0,
      fixedWidthDigits: true,
    };
    this.text = new SpriteText(options);
    const size = spriteTextSize(options, formatScore(0, SCORE_DIGITS));
    this.size = { width: size.width * SCORE_SCALE, height: size.height * SCORE_SCALE };
    this.text.container.scale.set(SCORE_SCALE);
    this.display.addChild(this.text.container);
  }

  layout({ frame }: FrameLayout): void {
    this.display.scale.set(frame.skinScale);
    this.text.container.position.set(skinFrameSize(frame).width - SCORE_MARGIN, 0);
  }

  /** Eight digits in the top right corner, which stays put. */
  naturalBox(frame: Layout): SkinBox {
    const right = skinFrameSize(frame).width - SCORE_MARGIN;
    return { x: right - this.size.width, y: 0, ...this.size, alignX: 1, alignY: 0 };
  }

  update(state: Readonly<HudState>): void {
    const text = formatScore(shownScore(state), scoreDigits(state.client));
    if (text === this.shown) return;
    this.shown = text;
    this.text.setText(text);
  }

  setVisible(visible: boolean): void {
    this.display.visible = visible;
  }

  destroy(): void {
    this.display.destroy({ children: true });
  }
}
