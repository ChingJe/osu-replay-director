/**
 * The combo counter in the bottom left corner, as osu!lazer's legacy skin
 * draws it (`LegacyDefaultComboCounter`, Copyright (c) ppy Pty Ltd, MIT
 * Licence; see THIRD_PARTY_NOTICES.md): the number a few milliseconds
 * behind the combo, with an enlarged copy of the new number fading out
 * behind it. What each shows at a time comes from `comboViewAt`.
 */

import { Container } from 'pixi.js';
import { SpriteText, spriteTextSize } from '../sprite-text.ts';
import type { Layout } from '../layout.ts';
import type { ComboView } from '../anim/combo-view.ts';
import type { HudState } from '../types.ts';
import { skinFrameSize } from './element.ts';
import type { FrameLayout, HudElement, HudSkin, SkinBox } from './element.ts';

const COMBO_MARGIN = 10;
const COMBO_SCALE = 1.28;
/**
 * Both copies scale about a point of their own: `font_height_ratio` of their height down and
 * `vertical_offset` below that. The pop-out copy's is also 3 pixels in from the left edge ("in
 * stable, the bigger pop out scales a bit to the left").
 */
const PIVOT_HEIGHT_RATIO = 0.625;
const PIVOT_OFFSET = 9;
const POP_PIVOT_X = 3;
/** The combo the box the layout places is measured by. */
const NATURAL_COMBO = '000x';

export class ComboCounter implements HudElement {
  readonly display = new Container();
  private readonly combo: SpriteText;
  private readonly pop: SpriteText;
  private frameHeight = 0;
  /** The size of a combo of three digits, in skin pixels. */
  private readonly size: { readonly width: number; readonly height: number };

  constructor({ textures, ini }: HudSkin) {
    const options = {
      glyphs: textures.font('combo'),
      overlap: ini.fonts.comboOverlap,
      originX: 0,
      originY: 0,
    };
    const size = spriteTextSize(options, NATURAL_COMBO);
    this.size = { width: size.width * COMBO_SCALE, height: size.height * COMBO_SCALE };
    this.pop = new SpriteText(options);
    this.pop.container.blendMode = 'add';
    this.combo = new SpriteText(options);
    this.display.addChild(this.pop.container, this.combo.container);
  }

  layout({ frame }: FrameLayout): void {
    this.display.scale.set(frame.skinScale);
    this.frameHeight = skinFrameSize(frame).height;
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

  update(state: Readonly<HudState>): void {
    const view = state.counters?.combo ?? plainView(state.combo);
    this.drawCopy(this.combo, `${view.shown}x`, 0, view.alpha, view.bump);
    const pop = view.pop;
    this.pop.container.visible = pop !== null;
    if (pop !== null) this.drawCopy(this.pop, `${pop.value}x`, POP_PIVOT_X, pop.alpha, pop.scale);
  }

  /**
   * Sets one copy's text and puts it where it scales about its pivot: the pivot stays at the
   * margin whatever its size, so that the text's bottom edge is the frame's bottom minus the
   * margin only at scale 1.
   */
  private drawCopy(
    copy: SpriteText,
    text: string,
    pivotX: number,
    alpha: number,
    scale: number,
  ): void {
    copy.setText(text);
    const pivotY = PIVOT_HEIGHT_RATIO * copy.height + PIVOT_OFFSET;
    const container = copy.container;
    container.pivot.set(pivotX, pivotY);
    container.position.set(
      COMBO_MARGIN,
      this.frameHeight - COMBO_MARGIN - COMBO_SCALE * (copy.height - pivotY),
    );
    container.alpha = alpha;
    container.scale.set(COMBO_SCALE * scale);
  }

  setVisible(visible: boolean): void {
    this.display.visible = visible;
  }

  destroy(): void {
    this.display.destroy({ children: true });
  }
}

/** A combo shown as it is, with no history to lag or pop by. */
function plainView(combo: number): ComboView {
  return { shown: Math.max(0, Math.round(combo)), alpha: 1, bump: 1, pop: null };
}
