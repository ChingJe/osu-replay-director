/**
 * The small text styles of the score, the accuracy and the combo: one number in the theme's
 * numbers font at the size the `size` option gives, with a small label beside it, and no plate,
 * so that they keep out of the way of the play.
 *
 * - `score.small`: the score with thousands separators, right-aligned.
 * - `accuracy.small`: `ACC` and the accuracy in the secondary text colour, right-aligned.
 * - `combo.small`: the combo with its `x`, then `COMBO`, from the left.
 */

import type { Text } from 'pixi.js';
import type { ComponentTheme } from '@ord/core';
import type { HudState } from '../types.ts';
import { groupDigits } from './info-format.ts';
import { labelText, numberText, panelLook } from './panel.ts';
import type { PanelLook } from './panel.ts';
import { Widget, setText } from './widget.ts';
import type { WidgetSize } from './widget.ts';
import { formatWidgetAccuracy } from './widget-counters.ts';

/** The gap between a number and its label, and the labels' size, in pixels. */
const LABEL = { gap: 8, size: 13 } as const;

/**
 * Where a label sits next to a number of `size` so that the two share a baseline (both centred on
 * the box's middle, the smaller one lower by the difference of their descents).
 */
function labelY(middle: number, size: number): number {
  return middle + (size - LABEL.size) * 0.22;
}

abstract class SmallText extends Widget {
  protected readonly look: PanelLook;
  protected readonly value: Text;
  protected readonly label: Text;
  private shown = '';

  constructor(
    theme: Readonly<ComponentTheme>,
    size: WidgetSize,
    textSize: number,
    label: string,
    right: boolean,
    fill?: number,
  ) {
    const look = panelLook(theme);
    super(look.colours);
    this.look = look;
    const anchorX = right ? 1 : 0;
    this.value = this.addText(
      numberText(look, { size: textSize, anchorX, free: true, fill: fill ?? look.text }),
    );
    this.value.position.set(right ? size.width : 0, size.height / 2);
    this.label = this.addText(labelText(look, label, { size: LABEL.size, anchorX, free: true }));
    this.label.y = labelY(size.height / 2, textSize);
  }

  protected abstract content(state: Readonly<HudState>): string;

  update(state: Readonly<HudState>): void {
    const content = this.content(state);
    if (content === this.shown) return;
    this.shown = content;
    setText(this.value, content);
    const offset = this.value.width + LABEL.gap;
    this.label.x = this.value.anchor.x === 1 ? this.value.x - offset : this.value.x + offset;
  }
}

export class ScoreSmall extends SmallText {
  constructor(theme: Readonly<ComponentTheme>, size: WidgetSize, textSize: number) {
    super(theme, size, textSize, '', true);
    this.label.visible = false;
  }

  protected content(state: Readonly<HudState>): string {
    return groupDigits(Math.max(0, state.score));
  }
}

export class AccuracySmall extends SmallText {
  constructor(theme: Readonly<ComponentTheme>, size: WidgetSize, textSize: number) {
    super(theme, size, textSize, 'Acc', true, panelLook(theme).text2);
  }

  protected content(state: Readonly<HudState>): string {
    return formatWidgetAccuracy(state.accuracy, state.client);
  }
}

export class ComboSmall extends SmallText {
  constructor(theme: Readonly<ComponentTheme>, size: WidgetSize, textSize: number) {
    super(theme, size, textSize, 'Combo', false);
  }

  protected content(state: Readonly<HudState>): string {
    return `${state.combo}x`;
  }
}
