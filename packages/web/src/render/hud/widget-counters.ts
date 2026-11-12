/**
 * The application's own score, accuracy and combo counters (the skin's are
 * `score.ts`, `accuracy.ts` and `combo.ts`): plain numbers in Inter, the
 * score and the combo under a small label in the theme's accent. Not shown by
 * default.
 */

import type { Text } from 'pixi.js';
import { formatAccuracy } from '@ord/core';
import type { RulesClient } from '@ord/core';
import type { HudState } from '../types.ts';
import { HUD_FONT_METRICS } from './font.ts';
import { Widget, setText, widgetText } from './widget.ts';
import type { WidgetColours, WidgetSize } from './widget.ts';

/** The score with eight digits, zeros in front (lazer's standardised score fits too). */
export function formatWidgetScore(score: number): string {
  return String(Math.max(0, Math.round(score))).padStart(8, '0');
}

/**
 * The accuracy as a percentage with two decimals, written as the play's client writes it: lazer
 * rounds down (99.999 % is not 100.00 %), stable to the nearest hundredth.
 */
export function formatWidgetAccuracy(accuracy: number, client: RulesClient): string {
  return `${formatAccuracy(accuracy, client)}%`;
}

/** The small uppercase label above a value. */
function label(text: string, anchorX: 0 | 1, colour: number): Text {
  const label = widgetText({
    size: 13,
    weight: '700',
    fill: colour,
    letterSpacing: 13 * 0.14,
    anchorX,
    anchorY: 0.5,
  });
  label.text = text;
  return label;
}

/** The score: a label and eight digits, right-aligned. */
export class WidgetScore extends Widget {
  private readonly value: Text;

  constructor(size: WidgetSize, colours: WidgetColours) {
    super(colours);
    this.addText(label('SCORE', 1, colours.accent)).position.set(size.width, 9);
    this.value = this.addText(
      widgetText({ size: 48, weight: '600', letterSpacing: 48 * 0.04, anchorX: 1, anchorY: 0.5 }),
    );
    this.value.position.set(size.width, 43);
  }

  update(state: Readonly<HudState>): void {
    setText(this.value, formatWidgetScore(state.score));
  }
}

/** The accuracy, right-aligned. */
export class WidgetAccuracy extends Widget {
  private readonly value: Text;

  constructor(size: WidgetSize, colours: WidgetColours) {
    super(colours);
    this.value = this.addText(widgetText({ size: 34, weight: '600', anchorX: 1, anchorY: 0.5 }));
    this.value.position.set(size.width, size.height / 2);
  }

  update(state: Readonly<HudState>): void {
    setText(this.value, formatWidgetAccuracy(state.accuracy, state.client));
  }
}

/** The font sizes of the combo's number and its `x`. */
const COMBO_SIZES = { value: 64, suffix: 36 } as const;

/** The combo: a label, the number and a smaller `x` on its baseline. */
export class WidgetCombo extends Widget {
  private readonly value: Text;
  private readonly suffix: Text;

  constructor(colours: WidgetColours) {
    super(colours);
    this.addText(label('COMBO', 0, colours.accent)).position.set(0, 9);
    const valueSize = COMBO_SIZES.value;
    const suffixSize = COMBO_SIZES.suffix;
    const baseline = 52 + valueSize * ((HUD_FONT_METRICS.ascent - HUD_FONT_METRICS.descent) / 2);
    this.value = this.addText(
      widgetText({ size: valueSize, weight: '700', anchorX: 0, anchorY: 0 }),
    );
    this.value.position.set(0, baseline - valueSize * HUD_FONT_METRICS.ascent);
    this.suffix = this.addText(
      widgetText({ size: suffixSize, weight: '700', anchorX: 0, anchorY: 0 }),
    );
    this.suffix.text = 'x';
    this.suffix.alpha = 0.9;
    this.suffix.y = baseline - suffixSize * HUD_FONT_METRICS.ascent;
  }

  update(state: Readonly<HudState>): void {
    const combo = String(state.combo);
    setText(this.value, combo);
    // After the number: its digits are all as wide.
    this.suffix.x = combo.length * HUD_FONT_METRICS.digitAdvance * COMBO_SIZES.value;
  }
}
