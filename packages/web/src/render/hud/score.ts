/** The score counter, in the top right corner of the frame. */

import { Container } from 'pixi.js';
import { formatScore } from '../font-layout.ts';
import { SpriteText } from '../sprite-text.ts';
import type { HudState } from '../types.ts';
import { skinFrameSize } from './element.ts';
import type { FrameLayout, HudElement, HudSkin } from './element.ts';
import { SCORE_MARGIN, SCORE_SCALE, shownScore } from './score-layout.ts';

export class ScoreCounter implements HudElement {
  readonly id = 'skinScore';
  readonly display = new Container();
  private readonly text: SpriteText;
  private shown = -1;

  constructor({ textures, ini }: HudSkin) {
    this.text = new SpriteText({
      glyphs: textures.font('score'),
      overlap: ini.fonts.scoreOverlap,
      originX: 1,
      originY: 0,
      fixedWidthDigits: true,
    });
    this.text.container.scale.set(SCORE_SCALE);
    this.display.addChild(this.text.container);
  }

  layout({ frame }: FrameLayout): void {
    this.display.scale.set(frame.skinScale);
    this.text.container.position.set(skinFrameSize(frame).width - SCORE_MARGIN, 0);
  }

  update(state: Readonly<HudState>): void {
    const score = shownScore(state.score);
    if (score === this.shown) return;
    this.shown = score;
    this.text.setText(formatScore(score));
  }

  setVisible(visible: boolean): void {
    this.display.visible = visible;
  }

  destroy(): void {
    this.display.destroy({ children: true });
  }
}
