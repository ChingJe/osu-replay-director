/**
 * The `leaderboard.card` style: the leaderboard as a stack of cards, each with the grade in a
 * square, the name, the rank and accuracy, and the pp (or score). The live card is larger, in the
 * `fill` colour, outlined and framed in the accent; the others step in from the left by
 * `stagger` pixels for every card between them and it, so the stack points at the play.
 *
 * Like the row styles it shows `rows` cards with the live one among them, and nothing without a
 * leaderboard.
 */

import { Container, Graphics } from 'pixi.js';
import type { Text } from 'pixi.js';
import { formatAccuracyFloor, gradeLetter } from '@ord/core';
import type { ComponentTheme, LeaderboardRow, WidgetFrame } from '@ord/core';
import type { HudState } from '../types.ts';
import { gradeColour } from '../grade-colors.ts';
import { PLATE_RADIUS, drawCorners, labelCase, labelText, numberText, panelLook } from './panel.ts';
import type { PanelLook } from './panel.ts';
import { setText } from './widget.ts';
import type { WidgetSize } from './widget.ts';
import { boardValue } from './widget-board-rows.ts';
import { InfoWidget } from './widget-info.ts';
import { shortName, visibleRows } from './widget-leaderboard.ts';

export interface CardBoardOptions {
  readonly rows: number;
  readonly stagger: number;
  /** The live card's fill. */
  readonly fill: number;
}

/** The cards' heights (the live one is taller by `liveExtra`), the gap, the margins, pixels. */
const CARD = { height: 58, liveExtra: 14, gap: 8, padding: 16, inset: 6 } as const;

/** How far each card steps in: `stagger` for every card between it and the live one. */
export function cardOffsets(rows: readonly LeaderboardRow[], stagger: number): number[] {
  const live = rows.findIndex((row) => row.live);
  return rows.map((_, index) => (live < 0 ? 0 : Math.abs(index - live) * stagger));
}

interface CardView {
  readonly box: Container;
  readonly plate: Graphics;
  readonly gradeBox: Graphics;
  readonly grade: Text;
  readonly name: Text;
  readonly detail: Text;
  readonly value: Text;
  readonly unit: Text;
  /** What the card was last drawn as (live or not, its width), to redraw only on a change. */
  shape: string;
}

export class CardBoard extends InfoWidget {
  private readonly look: PanelLook;
  private readonly width: number;
  private readonly options: CardBoardOptions;
  private readonly views: CardView[] = [];
  private readonly height: number;

  constructor(theme: Readonly<ComponentTheme>, size: WidgetSize, options: CardBoardOptions) {
    const look = panelLook(theme);
    super(look.colours);
    this.look = look;
    this.width = size.width;
    this.options = options;
    // Fit the cards to the box: n cards, one of them taller, n - 1 gaps.
    const n = options.rows;
    this.height = Math.min(CARD.height, (size.height - CARD.liveExtra - (n - 1) * CARD.gap) / n);
    for (let index = 0; index < n; index++) this.views.push(this.card());
  }

  private card(): CardView {
    const box = new Container();
    const plate = new Graphics();
    const gradeBox = new Graphics();
    box.addChild(plate, gradeBox);
    this.root.addChild(box);
    const add = (made: Text) => this.addText(made, box);
    const look = this.look;
    return {
      box,
      plate,
      gradeBox,
      grade: add(numberText(look, { size: 26, anchorX: 0.5, fill: 0xffffff })),
      name: add(numberText(look, { size: 19 })),
      detail: add(labelText(look, '', { size: 12 })),
      value: add(numberText(look, { size: 20, anchorX: 1 })),
      unit: add(labelText(look, 'PP', { size: 11, anchorX: 1 })),
      shape: '',
    };
  }

  protected show(values: WidgetFrame, state: Readonly<HudState>): boolean {
    if (values.leaderboard === null) return false;
    const order = state.widgetSources?.leaderboard?.order ?? 'pp';
    const rows = visibleRows(values.leaderboard.rows, this.views.length);
    const offsets = cardOffsets(rows, this.options.stagger);
    let y = 0;
    this.views.forEach((view, index) => {
      const row = rows[index];
      view.box.visible = row !== undefined;
      if (row === undefined) return;
      const height = this.height + (row.live ? CARD.liveExtra : 0);
      view.box.position.set(offsets[index]!, y);
      y += height + CARD.gap;
      this.layoutCard(view, row.live, this.width - offsets[index]!, height);
      setText(view.grade, gradeLetter(row.grade));
      view.grade.tint = gradeColour(row.grade);
      setText(view.name, shortName(row.username));
      setText(
        view.detail,
        labelCase(this.look, `#${row.rank} · ${formatAccuracyFloor(row.accuracy)}%`),
      );
      setText(view.value, boardValue(row, order));
      view.unit.visible = order === 'pp';
      view.value.x = view.unit.visible ? view.unit.x - view.unit.width - 3 : view.unit.x;
    });
    return true;
  }

  /** Draws a card's plate and places its texts for its kind and width. */
  private layoutCard(view: CardView, live: boolean, width: number, height: number): void {
    const shape = `${live}:${width}`;
    if (shape === view.shape) return;
    view.shape = shape;
    const look = this.look;
    const box = { x: 0, y: 0, width, height };
    view.plate
      .clear()
      .roundRect(0.5, 0.5, width - 1, height - 1, PLATE_RADIUS)
      .fill({ color: live ? this.options.fill : look.surface, alpha: look.surfaceAlpha })
      .stroke({ color: live ? look.accent : look.border, alpha: live ? 1 : look.borderAlpha });
    if (live) drawCorners(view.plate, box, 16, 3, look.accent);
    const side = height - 2 * (live ? 7 : CARD.inset);
    const top = (height - side) / 2;
    view.gradeBox
      .clear()
      .roundRect(CARD.inset + 0.5, top + 0.5, side - 1, side - 1, 2)
      .fill(look.surface)
      .stroke({ color: look.border, alpha: look.borderAlpha });
    view.grade.style.fontSize = live ? 34 : 26;
    view.grade.position.set(CARD.inset + side / 2, height / 2);
    const textX = CARD.inset + side + 14;
    view.name.style.fontSize = live ? 24 : 19;
    view.name.position.set(textX, height / 2 - 9);
    view.detail.position.set(textX, height / 2 + 13);
    view.value.style.fontSize = live ? 28 : 20;
    view.value.y = height / 2;
    view.unit.position.set(width - CARD.padding, height / 2 + 3);
  }
}
