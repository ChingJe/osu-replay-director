/**
 * The hit error bar: the 50, 100 and 300 windows as bands across the full
 * width (the 50 window on either side), a centre line, a mark for every
 * recent hit at its timing error, coloured by its result and fading with
 * age, and (option `ur`) the unstable rate above it.
 */

import { Graphics } from 'pixi.js';
import type { Text } from 'pixi.js';
import type { HitWindows } from '@ord/core';
import type { HudState } from '../types.ts';
import { JUDGEMENT_COLOURS, THEME_COLOUR, Widget, setText, widgetText } from './widget.ts';
import type { WidgetRect } from './widget.ts';

export interface HitErrorBarOptions {
  /** Whether the unstable rate shows above the bar. */
  readonly ur: boolean;
}

/** The most marks shown at once. */
export const MAX_HIT_ERROR_MARKS = 20;

/** How long a mark takes to fade out, in real ms. */
export const HIT_ERROR_FADE_MS = 8000;

/** The layout in pixels: the text line above the bar, the bar, the bands and the marks in it. */
const BAR = {
  width: 400,
  textY: 12,
  top: 22,
  height: 20,
  bandTop: 7,
  bandHeight: 6,
  lineWidth: 3,
  markInset: 1,
} as const;
/** The marks' opacity when new. */
const MARK_ALPHA = 0.95;

/** The unstable rate as shown: two decimals, 0.00 before the first hit. */
export function formatUnstableRate(rate: number | null): string {
  return `UR ${(rate ?? 0).toFixed(2)}`;
}

export class HitErrorBar extends Widget {
  private readonly text: Text | null;
  private readonly marks: Graphics[] = [];
  /** The timing error at either end of the bar: the 50 window. */
  private readonly halfWindow: number;

  constructor(rect: WidgetRect, windows: Readonly<HitWindows>, options: HitErrorBarOptions) {
    super('hitError', rect);
    this.halfWindow = windows.hit50;
    this.text = options.ur
      ? this.addText(widgetText({ size: 17, weight: '600', anchorX: 0.5, anchorY: 0.5 }))
      : null;
    this.text?.position.set(BAR.width / 2, BAR.textY);

    const bands = new Graphics();
    const band = (window: number, color: number, alpha: number) => {
      const width = BAR.width * Math.min(1, window / windows.hit50);
      bands
        .roundRect(
          (BAR.width - width) / 2,
          BAR.top + BAR.bandTop,
          width,
          BAR.bandHeight,
          BAR.bandHeight / 2,
        )
        .fill({ color, alpha });
    };
    band(windows.hit50, JUDGEMENT_COLOURS[50], 0.55);
    band(windows.hit100, JUDGEMENT_COLOURS[100], 0.65);
    band(windows.hit300, THEME_COLOUR, 0.9);
    bands.rect((BAR.width - BAR.lineWidth) / 2, BAR.top, BAR.lineWidth, BAR.height).fill(0xffffff);
    this.root.addChild(bands);

    for (let index = 0; index < MAX_HIT_ERROR_MARKS; index++) {
      // White, tinted with the result's colour.
      const mark = new Graphics()
        .roundRect(
          -BAR.lineWidth / 2,
          BAR.top + BAR.markInset,
          BAR.lineWidth,
          BAR.height - 2 * BAR.markInset,
          1,
        )
        .fill(0xffffff);
      mark.visible = false;
      this.marks.push(mark);
      this.root.addChild(mark);
    }
  }

  update(state: Readonly<HudState>): void {
    const { unstableRate, marks } = state.hitError;
    if (this.text !== null) setText(this.text, formatUnstableRate(unstableRate));
    // The oldest are drawn first, under the newer ones.
    const shown = Math.min(marks.length, this.marks.length);
    for (let index = 0; index < this.marks.length; index++) {
      const view = this.marks[index]!;
      const mark = index < shown ? marks[shown - 1 - index]! : undefined;
      view.visible = mark !== undefined;
      if (mark === undefined) continue;
      const position = Math.max(-1, Math.min(1, mark.offset / this.halfWindow));
      view.x = (BAR.width / 2) * (1 + position);
      view.tint = JUDGEMENT_COLOURS[mark.result];
      view.alpha = (1 - mark.fade) * MARK_ALPHA;
    }
  }
}
