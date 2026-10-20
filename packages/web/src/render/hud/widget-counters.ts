/**
 * The application's own score, accuracy and combo counters (the skin's are
 * `score.ts`, `accuracy.ts` and `combo.ts`): plain numbers in Inter, the
 * score and the combo under a small label in the theme colour. Not shown by
 * default.
 */

import type { Text } from 'pixi.js';
import type { HudState } from '../types.ts';
import { HUD_FONT_METRICS } from './font.ts';
import { THEME_COLOUR, Widget, setText, widgetText } from './widget.ts';
import type { WidgetRect } from './widget.ts';

/** The score with eight digits, zeros in front (lazer's standardised score fits too). */
export function formatWidgetScore(score: number): string {
  return String(Math.max(0, Math.round(score))).padStart(8, '0');
}

/**
 * The accuracy as a percentage with two decimals, rounded down as lazer
 * shows it (99.999 % is not 100.00 %).
 */
export function formatWidgetAccuracy(accuracy: number): string {
  // The small allowance keeps a value like 0.29 (28.999... after scaling) at 29.00.
  const hundredths = Math.floor(Math.max(0, Math.min(1, accuracy)) * 10_000 + 1e-7);
  return `${(hundredths / 100).toFixed(2)}%`;
}

/** The small uppercase label above a value. */
function label(text: string, anchorX: 0 | 1): Text {
  const label = widgetText({
    size: 13,
    weight: '700',
    fill: THEME_COLOUR,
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

  constructor(rect: WidgetRect) {
    super('score', rect);
    this.addText(label('SCORE', 1)).position.set(rect.width, 9);
    this.value = this.addText(
      widgetText({ size: 48, weight: '600', letterSpacing: 48 * 0.04, anchorX: 1, anchorY: 0.5 }),
    );
    this.value.position.set(rect.width, 43);
  }

  update(state: Readonly<HudState>): void {
    setText(this.value, formatWidgetScore(state.score));
  }
}

/** The accuracy, right-aligned. */
export class WidgetAccuracy extends Widget {
  private readonly value: Text;

  constructor(rect: WidgetRect) {
    super('accuracy', rect);
    this.value = this.addText(widgetText({ size: 34, weight: '600', anchorX: 1, anchorY: 0.5 }));
    this.value.position.set(rect.width, rect.height / 2);
  }

  update(state: Readonly<HudState>): void {
    setText(this.value, formatWidgetAccuracy(state.accuracy));
  }
}

/** The font sizes of the combo's number and its `x`. */
const COMBO_SIZES = { value: 64, suffix: 36 } as const;

/** The combo: a label, the number and a smaller `x` on its baseline. */
export class WidgetCombo extends Widget {
  private readonly value: Text;
  private readonly suffix: Text;

  constructor(rect: WidgetRect) {
    super('combo', rect);
    this.addText(label('COMBO', 0)).position.set(0, 9);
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
