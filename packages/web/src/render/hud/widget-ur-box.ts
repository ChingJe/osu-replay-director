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
import { MAX_HIT_ERROR_MARKS } from './widget-hit-error.ts';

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
    const band = (window: number, colour: number) => {
      const half = BAR.halfWidth * Math.min(1, window / windows.hit50);
      bands.rect(this.middle - half, barY, half * 2, BAR.height).fill(colour);
    };
    band(windows.hit50, look.colours.judgement[50]);
    band(windows.hit100, look.colours.judgement[100]);
    band(windows.hit300, look.colours.judgement[300]);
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
    // The oldest first, under the newer ones.
    const shown = Math.min(marks.length, this.marks.length);
    for (let index = 0; index < this.marks.length; index++) {
      const view = this.marks[index]!;
      const mark = index < shown ? marks[shown - 1 - index]! : undefined;
      view.visible = mark !== undefined;
      if (mark === undefined) continue;
      const position = Math.max(-1, Math.min(1, mark.offset / this.halfWindow));
      view.x = this.middle + BAR.halfWidth * position;
      view.alpha = 1 - mark.fade;
    }
  }
}
