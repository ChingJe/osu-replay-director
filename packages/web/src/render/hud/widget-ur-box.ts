/**
 * The `hitError.ur` style: a box with the unstable rate large in the middle, (option `counts`)
 * the misses and the 100s either side of it in their judgement colours, and a thin hit error
 * bar along the bottom: the 50, 100 and 300 windows as bands, a centre tick and a tick for every
 * recent hit at its timing error, fading with age.
 */

import { Graphics } from 'pixi.js';
import type { Text } from 'pixi.js';
import type { ComponentTheme, HitWindows } from '@ord/core';
import type { HudState } from '../types.ts';
import { boxOf, drawPlate, labelText, numberText, panelLook } from './panel.ts';
import { Widget, setText } from './widget.ts';
import type { WidgetSize } from './widget.ts';
import { MAX_HIT_ERROR_MARKS, placeMarks, windowBands } from './hit-error-scale.ts';
import type { ErrorScale } from './hit-error-scale.ts';

/** The layout in pixels: the cells' spacing and texts, and the bar from the bottom edge. */
const CELLS = { spacing: 92, labelY: 18, valueY: 44, label: 11, ur: 30, count: 24 } as const;
const BAR = { halfWidth: 120, bottom: 14, height: 4, tick: 16, mark: 12, markWidth: 2 } as const;

/** The unstable rate as the box shows it: two decimals, `—` before the first hit. */
export function formatUrValue(rate: number | null): string {
  return rate === null ? '—' : rate.toFixed(2);
}

export class UrBox extends Widget {
  private readonly ur: Text;
  private readonly misses: Text | null;
  private readonly hundreds: Text | null;
  private readonly marks: Graphics[] = [];
  private readonly middle: number;
  private readonly scale: ErrorScale;
  private readonly halfWindow: number;

  constructor(
    theme: Readonly<ComponentTheme>,
    size: WidgetSize,
    windows: Readonly<HitWindows>,
    counts: boolean,
  ) {
    const look = panelLook(theme);
    super(look.colours);
    this.middle = size.width / 2;
    this.scale = { left: this.middle - BAR.halfWidth, halfWidth: BAR.halfWidth };
    this.halfWindow = windows.hit50;
    this.root.addChild(drawPlate(new Graphics(), boxOf(size), look));
    const cell = (label: string, x: number, valueSize: number, fill: number): Text => {
      const name = labelText(look, label, { size: CELLS.label, anchorX: 0.5 });
      this.addText(name).position.set(x, CELLS.labelY);
      const value = this.addText(numberText(look, { size: valueSize, anchorX: 0.5, fill }));
      value.position.set(x, CELLS.valueY);
      return value;
    };
    this.misses = counts
      ? cell('Miss', this.middle - CELLS.spacing, CELLS.count, look.colours.judgement.miss)
      : null;
    this.ur = cell('UR', this.middle, CELLS.ur, look.text);
    this.hundreds = counts
      ? cell('100', this.middle + CELLS.spacing, CELLS.count, look.colours.judgement[100])
      : null;

    const barY = size.height - BAR.bottom - BAR.height;
    const bands = new Graphics();
    windowBands(windows, this.scale, (x, width, window) => {
      bands.rect(x, barY, width, BAR.height).fill(look.colours.judgement[window]);
    });
    bands.rect(this.middle - 1, barY + BAR.height / 2 - BAR.tick / 2, 2, BAR.tick).fill(look.muted);
    this.root.addChild(bands);
    for (let index = 0; index < MAX_HIT_ERROR_MARKS; index++) {
      const mark = new Graphics()
        .rect(-BAR.markWidth / 2, barY + BAR.height / 2 - BAR.mark / 2, BAR.markWidth, BAR.mark)
        .fill(0xffffff);
      mark.visible = false;
      this.marks.push(mark);
      this.root.addChild(mark);
    }
  }

  update(state: Readonly<HudState>): void {
    const { unstableRate, marks } = state.hitError;
    setText(this.ur, formatUrValue(unstableRate));
    if (this.misses !== null) setText(this.misses, String(state.judgements.countMiss));
    if (this.hundreds !== null) setText(this.hundreds, String(state.judgements.count100));
    placeMarks(this.marks, marks, this.halfWindow, this.scale, (view, mark) => {
      view.alpha = 1 - mark.fade;
    });
  }
}
