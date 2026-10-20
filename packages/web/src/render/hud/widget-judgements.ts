/**
 * The judgement counts: one row each for the 300s, 100s, 50s and misses,
 * with a dot of the judgement's colour, its name and the count so far.
 */

import { Graphics } from 'pixi.js';
import type { Text } from 'pixi.js';
import type { HitCounts } from '@ord/core';
import type { HudState } from '../types.ts';
import { JUDGEMENT_COLOURS, MUTED_TEXT_COLOUR, Widget, setText, widgetText } from './widget.ts';
import type { WidgetRect } from './widget.ts';

const ROWS: readonly { name: string; colour: number; count: keyof HitCounts }[] = [
  { name: '300', colour: JUDGEMENT_COLOURS[300], count: 'count300' },
  { name: '100', colour: JUDGEMENT_COLOURS[100], count: 'count100' },
  { name: '50', colour: JUDGEMENT_COLOURS[50], count: 'count50' },
  { name: 'Miss', colour: JUDGEMENT_COLOURS.miss, count: 'countMiss' },
];

/** The layout in pixels: rows and their columns. */
const LAYOUT = {
  width: 200,
  rowHeight: 32,
  rowGap: 4,
  dotRadius: 6,
  nameX: 18,
} as const;

export class JudgementCounts extends Widget {
  private readonly counts: readonly Text[];

  constructor(rect: WidgetRect) {
    super('judgements', rect);
    const dots = new Graphics();
    this.root.addChild(dots);
    this.counts = ROWS.map((row, index) => {
      const y = index * (LAYOUT.rowHeight + LAYOUT.rowGap) + LAYOUT.rowHeight / 2;
      dots.circle(LAYOUT.dotRadius, y, LAYOUT.dotRadius).fill(row.colour);
      const name = this.addText(
        widgetText({
          size: 18,
          weight: '600',
          fill: MUTED_TEXT_COLOUR,
          anchorX: 0,
          anchorY: 0.5,
        }),
      );
      name.text = row.name;
      name.position.set(LAYOUT.nameX, y);
      const count = this.addText(widgetText({ size: 22, weight: '600', anchorX: 1, anchorY: 0.5 }));
      count.position.set(LAYOUT.width, y);
      return count;
    });
  }

  update(state: Readonly<HudState>): void {
    ROWS.forEach((row, index) => {
      setText(this.counts[index]!, String(state.judgements[row.count]));
    });
  }
}
