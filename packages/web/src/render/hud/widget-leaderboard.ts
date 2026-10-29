/**
 * The beatmap's live leaderboard: a few rows of the website's scores with the play being shown
 * among them, highlighted. Each row has the rank, the name and the pp (or the score, by the
 * leaderboard's order). A row that changes place slides there over 300 ms.
 */

import { Container, Graphics } from 'pixi.js';
import type { Text } from 'pixi.js';
import type { LeaderboardOrder, LeaderboardRow, WidgetFrame } from '@ord/core';
import type { HudState } from '../types.ts';
import { groupDigits, formatPp } from './info-format.ts';
import { MUTED_TEXT_COLOUR, setText, widgetText } from './widget.ts';
import type { WidgetColours, WidgetSize } from './widget.ts';
import { InfoWidget } from './widget-info.ts';

/** Rows shown by default, and the most and fewest. */
export const LEADERBOARD_ROWS = { default: 5, min: 3, max: 10 } as const;

const ROW = { height: 40, gap: 4, radius: 8, padding: 10, rankWidth: 34, columnGap: 8 } as const;

/** How long a row takes to slide to its new place, in ms of the play. */
export const ROW_SLIDE_MS = 300;

/**
 * The largest step forward between two drawn frames (ms of the beatmap) that still counts as
 * playing on; a larger one is a seek, and the rows are placed without sliding.
 */
const MAX_SLIDE_STEP_MS = 250;

/** Names longer than this many characters are cut short with an ellipsis. */
const NAME_LENGTH = 14;

/**
 * The background of the live row: the classic accent (Sky) mixed into the rows' dark grey. A
 * fixed colour: the live row's border follows the theme's accent, its fill not yet.
 */
const LIVE_ROW = { color: 0x2e455a, alpha: 0.8 } as const;

/**
 * Which rows show when `count` fit: the first `count`, or, when the live row is below them,
 * the first `count - 1` and the live row.
 */
export function visibleRows(rows: readonly LeaderboardRow[], count: number): LeaderboardRow[] {
  const top = rows.slice(0, count);
  if (top.some((row) => row.live)) return top;
  const live = rows.find((row) => row.live);
  return live === undefined ? top : [...rows.slice(0, Math.max(0, count - 1)), live];
}

/** A row's name, cut to fit its column. */
export function shortName(name: string): string {
  const characters = [...name];
  return characters.length <= NAME_LENGTH
    ? name
    : `${characters.slice(0, NAME_LENGTH - 1).join('')}…`;
}

/** What a row shows in its last column. */
function rowValue(row: LeaderboardRow, order: LeaderboardOrder): string {
  return order === 'pp' ? `${formatPp(row.pp)}pp` : groupDigits(row.score);
}

/** Who a row is, across frames: the live row, or a website score by its player. */
function rowKey(row: LeaderboardRow): string {
  return row.live ? 'live' : `${row.userId ?? ''}:${row.username}`;
}

interface RowView {
  readonly box: Container;
  readonly plain: Graphics;
  readonly live: Graphics;
  readonly rank: Text;
  readonly name: Text;
  readonly value: Text;
}

/** A slide of one row from `from` to `to` (y in pixels) starting at `start` (beatmap ms). */
interface Slide {
  readonly from: number;
  readonly to: number;
  readonly start: number;
}

/** Where a slide is at `time`: eased out, at `to` once it is over. */
function slideY(slide: Slide, time: number): number {
  const t = Math.min(1, Math.max(0, (time - slide.start) / ROW_SLIDE_MS));
  const eased = 1 - (1 - t) ** 3;
  return slide.from + (slide.to - slide.from) * eased;
}

export class LeaderboardWidget extends InfoWidget {
  private readonly views: readonly RowView[];
  /** Each shown row's slide by its key; rows not shown are forgotten. */
  private slides = new Map<string, Slide>();
  private lastTime = Number.NaN;

  constructor(size: WidgetSize, colours: WidgetColours, rows: number | undefined) {
    super(colours);
    const count = Math.round(
      Math.min(
        LEADERBOARD_ROWS.max,
        Math.max(LEADERBOARD_ROWS.min, rows ?? LEADERBOARD_ROWS.default),
      ),
    );
    this.views = Array.from({ length: count }, () => this.rowView(size.width));
  }

  private rowView(width: number): RowView {
    const box = new Container();
    const shape = (graphics: Graphics) => graphics.roundRect(0, 0, width, ROW.height, ROW.radius);
    const plain = shape(new Graphics()).fill({ color: 0x0c0e14, alpha: 0.55 });
    const live = shape(new Graphics())
      .fill(LIVE_ROW)
      .roundRect(1, 1, width - 2, ROW.height - 2, ROW.radius - 1)
      .stroke({ color: this.colours.accent, width: 2 });
    box.addChild(plain, live);
    this.root.addChild(box);
    const text = (size: number, weight: '400' | '600' | '700', anchorX: 0 | 1) => {
      return this.addText(widgetText({ size, weight, shadow: false, anchorX, anchorY: 0.5 }), box);
    };
    const rank = text(17, '700', 0);
    rank.position.set(ROW.padding, ROW.height / 2);
    const name = text(17, '600', 0);
    name.position.set(ROW.padding + ROW.rankWidth + ROW.columnGap, ROW.height / 2);
    const value = text(15, '600', 1);
    value.position.set(width - ROW.padding, ROW.height / 2);
    return { box, plain, live, rank, name, value };
  }

  protected show(values: WidgetFrame, state: Readonly<HudState>, time: number): boolean {
    const board = values.leaderboard;
    if (board === null) return false;
    const order = state.widgetSources?.leaderboard?.order ?? 'pp';
    const rows = visibleRows(board.rows, this.views.length);
    const step = time - this.lastTime;
    const moved = step >= 0 && step <= MAX_SLIDE_STEP_MS;
    this.lastTime = time;
    const slides = new Map<string, Slide>();
    this.views.forEach((view, index) => {
      const row = rows[index];
      view.box.visible = row !== undefined;
      if (row === undefined) return;
      const key = rowKey(row);
      const to = index * (ROW.height + ROW.gap);
      const before = this.slides.get(key);
      // Playing on slides a row from where it is shown; a seek places it.
      const slide =
        before === undefined || !moved
          ? { from: to, to, start: time }
          : before.to === to
            ? before
            : { from: slideY(before, time), to, start: time };
      slides.set(key, slide);
      view.box.y = slideY(slide, time);
      view.plain.visible = !row.live;
      view.live.visible = row.live;
      const tint = row.live ? 0xffffff : MUTED_TEXT_COLOUR;
      view.rank.tint = tint;
      view.value.tint = tint;
      setText(view.rank, `#${row.rank}`);
      setText(view.name, shortName(row.username));
      setText(view.value, rowValue(row, order));
    });
    this.slides = slides;
    return true;
  }

  reset(): void {
    this.slides.clear();
    this.lastTime = Number.NaN;
  }
}
