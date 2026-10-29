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
import { MAX_HIT_ERROR_MARKS, placeMarks, windowBands } from './hit-error-scale.ts';
import { Widget, setText, widgetText } from './widget.ts';
import type { WidgetColours } from './widget.ts';

export interface HitErrorBarOptions {
  /** Whether the unstable rate shows above the bar. */
  readonly ur: boolean;
}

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
/** The scale of timing errors: the bar's width. */
const SCALE = { left: 0, halfWidth: BAR.width / 2 } as const;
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

  constructor(colours: WidgetColours, windows: Readonly<HitWindows>, options: HitErrorBarOptions) {
    super(colours);
    this.halfWindow = windows.hit50;
    this.text = options.ur
      ? this.addText(widgetText({ size: 17, weight: '600', anchorX: 0.5, anchorY: 0.5 }))
      : null;
    this.text?.position.set(BAR.width / 2, BAR.textY);

    const bands = new Graphics();
    const fills = {
      50: { color: colours.judgement[50], alpha: 0.55 },
      100: { color: colours.judgement[100], alpha: 0.65 },
      300: { color: colours.accent, alpha: 0.9 },
    } as const;
    windowBands(windows, SCALE, (x, width, window) => {
      bands
        .roundRect(x, BAR.top + BAR.bandTop, width, BAR.bandHeight, BAR.bandHeight / 2)
        .fill(fills[window]);
    });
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
    placeMarks(this.marks, marks, this.halfWindow, SCALE, (view, mark) => {
      view.tint = this.colours.judgement[mark.result];
      view.alpha = (1 - mark.fade) * MARK_ALPHA;
    });
  }
}
