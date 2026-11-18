/**
 * The application's own score and accuracy counters (the skin's are `score.ts` and
 * `accuracy.ts`): plain numbers in Inter, the score under a small label in the theme's accent.
 * Not shown by default.
 */

import type { Text } from 'pixi.js';
import { formatAccuracy } from '@ord/core';
import type { RulesClient } from '@ord/core';
import type { HudState } from '../types.ts';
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
