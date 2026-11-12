/**
 * The leaderboard's row styles, on the theme's plate:
 *
 * - `leaderboard.compact`: thin rows of rank, name and pp (or score); the live row tinted with
 *   the `highlight` colour and marked by a bar on its left.
 * - `leaderboard.avatar`: taller rows of rank, the player's profile picture (option `avatar`; a
 *   stand-in with their initial while there is none, see `avatar-picture.ts`), the name and grade, (option `stats`) the combo and mods, the pp
 *   (or score) and the accuracy; the live row lighter and framed by corner marks; (option
 *   `footer`) what the board is sorted by underneath.
 *
 * Both show `rows` rows (the live row always among them; see `visibleRows`) and nothing without
 * a leaderboard (no osu! API, offline, an unranked beatmap). Rows take their places at once on
 * every frame, from the frame's values alone.
 */

import { Container, Graphics } from 'pixi.js';
import type { Text } from 'pixi.js';
import { formatAccuracy, gradeLetter } from '@ord/core';
import type { RulesClient } from '@ord/core';
import type { ComponentTheme, LeaderboardOrder, LeaderboardRow, WidgetFrame } from '@ord/core';
import type { AssetMedia } from '../media/asset-media.ts';
import type { HudState } from '../types.ts';
import { gradeColour } from '../grade-colors.ts';
import { AvatarPictures, AvatarSprite } from './avatar-picture.ts';
import { showBoardValue } from './board-value.ts';
import { groupDigits } from './info-format.ts';
import {
  drawCorners,
  drawPlate,
  labelCase,
  labelText,
  mixColour,
  numberText,
  panelLook,
  placeholderTone,
} from './panel.ts';
import type { PanelLook } from './panel.ts';
import { setText } from './widget.ts';
import { initialOf } from './widget-player.ts';
import type { WidgetSize } from './widget.ts';
import { InfoWidget } from './widget-info.ts';
import { shortName, visibleRows } from './widget-leaderboard.ts';

/** The rows the board shows for the frame, and its order; null without a leaderboard. */
function boardRows(
  values: WidgetFrame,
  state: Readonly<HudState>,
  count: number,
): { rows: LeaderboardRow[]; order: LeaderboardOrder } | null {
  if (values.leaderboard === null) return null;
  const order = state.widgetSources?.leaderboard?.order ?? 'pp';
  return { rows: visibleRows(values.leaderboard.rows, count), order };
}

/** The plate's inner margin above and below the rows, pixels. */
const INSET = 4;

/** A board whose plate fits the rows shown. */
abstract class RowBoard extends InfoWidget {
  protected readonly look: PanelLook;
  protected readonly width: number;
  private readonly plate = new Graphics();
  private plateRows = -1;

  constructor(theme: Readonly<ComponentTheme>, size: WidgetSize) {
    const look = panelLook(theme);
    super(look.colours);
    this.look = look;
    this.width = size.width;
    this.root.addChild(this.plate);
  }

  /** Redraws the plate for `count` rows when that changed. */
  protected fitPlate(count: number, height: number): void {
    if (count === this.plateRows) return;
    this.plateRows = count;
    this.plate.clear();
    drawPlate(this.plate, { x: 0, y: 0, width: this.width, height }, this.look);
  }
}

interface CompactRow {
  readonly box: Container;
  readonly highlight: Graphics;
  readonly rank: Text;
  readonly name: Text;
  readonly value: Text;
  readonly unit: Text;
}

const COMPACT = { height: 30, padding: 10, nameX: 34, unitGap: 4 } as const;

export class CompactBoard extends RowBoard {
  private readonly views: CompactRow[] = [];
  private readonly rowHeight: number;

  constructor(theme: Readonly<ComponentTheme>, size: WidgetSize, rows: number, highlight: number) {
    super(theme, size);
    this.rowHeight = Math.min(COMPACT.height, (size.height - 2 * INSET) / rows);
    const text = Math.min(18, Math.round(this.rowHeight * 0.6));
    const middle = this.rowHeight / 2;
    for (let index = 0; index < rows; index++) {
      const box = new Container();
      box.y = INSET + index * this.rowHeight;
      const tint = new Graphics()
        .rect(0, 0, size.width, this.rowHeight)
        .fill({ color: highlight, alpha: 0.14 })
        .rect(0, 0, 3, this.rowHeight)
        .fill(highlight);
      box.addChild(tint);
      this.root.addChild(box);
      const add = (made: Text) => this.addText(made, box);
      const rank = add(labelText(this.look, '', { size: 11 }));
      rank.position.set(COMPACT.padding, middle);
      const name = add(numberText(this.look, { size: text, fill: 0xffffff }));
      name.position.set(COMPACT.nameX, middle);
      const unit = add(labelText(this.look, 'pp', { size: 11, anchorX: 1 }));
      unit.position.set(size.width - COMPACT.padding, middle + (text - 11) * 0.22);
      const value = add(numberText(this.look, { size: text, anchorX: 1 }));
      value.y = middle;
      this.views.push({ box, highlight: tint, rank, name, value, unit });
    }
  }

  protected show(values: WidgetFrame, state: Readonly<HudState>): boolean {
    const board = boardRows(values, state, this.views.length);
    if (board === null) return false;
    this.fitPlate(board.rows.length, board.rows.length * this.rowHeight + 2 * INSET);
    this.views.forEach((view, index) => {
      const row = board.rows[index];
      view.box.visible = row !== undefined;
      if (row === undefined) return;
      view.highlight.visible = row.live;
      view.name.tint = row.live ? this.look.text : this.look.text2;
      setText(view.rank, String(row.rank));
      setText(view.name, shortName(row.username));
      showBoardValue(view.value, view.unit, row, board.order, COMPACT.unitGap);
    });
    return true;
  }
}

export interface AvatarBoardOptions {
  readonly rows: number;
  readonly avatar: boolean;
  readonly stats: boolean;
  readonly footer: boolean;
}

interface AvatarRow {
  readonly box: Container;
  readonly live: Graphics;
  /** The player's picture, and the stand-in with their initial; null without pictures. */
  readonly picture: AvatarSprite | null;
  readonly avatar: Graphics | null;
  readonly initial: Text | null;
  readonly rank: Text;
  readonly name: Text;
  readonly grade: Text;
  readonly stats: Text | null;
  readonly value: Text;
  readonly unit: Text;
  readonly accuracy: Text;
}

const AVATAR = { height: 56, footer: 30, padding: 8, gap: 10, rankWidth: 20 } as const;

export class AvatarBoard extends RowBoard {
  private readonly views: AvatarRow[] = [];
  private readonly rowHeight: number;
  private readonly footer: Text | null;
  private readonly options: AvatarBoardOptions;
  private readonly pictures: AvatarPictures;

  constructor(
    theme: Readonly<ComponentTheme>,
    size: WidgetSize,
    options: AvatarBoardOptions,
    media: AssetMedia,
  ) {
    super(theme, size);
    this.options = options;
    this.pictures = new AvatarPictures(media);
    const footerHeight = options.footer ? AVATAR.footer : 0;
    this.rowHeight = Math.min(
      AVATAR.height,
      (size.height - 2 * INSET - footerHeight) / options.rows,
    );
    for (let index = 0; index < options.rows; index++) this.views.push(this.row(index, size));
    this.footer = options.footer
      ? this.addText(labelText(this.look, '', { size: 11, anchorX: 0.5 }))
      : null;
    this.footer?.position.set(size.width / 2, 0);
  }

  private row(index: number, size: WidgetSize): AvatarRow {
    const look = this.look;
    const height = this.rowHeight;
    const middle = height / 2;
    const box = new Container();
    box.position.set(INSET, INSET + index * height);
    const inner = size.width - 2 * INSET;
    const live = new Graphics()
      .roundRect(0, 1, inner, height - 2, 2)
      .fill(mixColour(look.surface, look.text, 0.08));
    drawCorners(live, { x: 0, y: 1, width: inner, height: height - 2 }, 12, 2, look.accent);
    box.addChild(live);
    this.root.addChild(box);
    const add = (made: Text) => this.addText(made, box);
    const rank = add(labelText(look, '', { size: 12 }));
    rank.position.set(AVATAR.padding, middle);
    const side = this.options.avatar ? Math.max(0, height - 12) : 0;
    const avatarX = AVATAR.padding + AVATAR.rankWidth + AVATAR.gap;
    let avatar: Graphics | null = null;
    let initial: Text | null = null;
    let picture: AvatarSprite | null = null;
    if (this.options.avatar) {
      avatar = new Graphics().roundRect(0, 0, side, side, 2).fill(0xffffff);
      avatar.position.set(avatarX, middle - side / 2);
      box.addChild(avatar);
      initial = add(numberText(look, { size: Math.round(side * 0.4), anchorX: 0.5 }));
      initial.position.set(avatarX + side / 2, middle);
      initial.alpha = 0.8;
      picture = new AvatarSprite(side, { radius: 2 });
      picture.display.position.set(avatarX, middle - side / 2);
      box.addChild(picture.display);
    }
    const nameX = avatarX + (this.options.avatar ? side + AVATAR.gap : 0);
    const stats = this.options.stats;
    const top = stats ? middle - 8 : middle;
    const name = add(numberText(look, { size: 19, fill: 0xffffff }));
    name.position.set(nameX, top);
    const grade = add(numberText(look, { size: 16, fill: 0xffffff }));
    grade.y = top + 1;
    const statsText = stats ? add(labelText(look, '', { size: 12 })) : null;
    statsText?.position.set(nameX, middle + 12);
    const right = inner - AVATAR.padding;
    const unit = add(labelText(look, 'PP', { size: 11, anchorX: 1 }));
    unit.position.set(right, top + 2);
    const value = add(numberText(look, { size: 20, anchorX: 1 }));
    value.y = top;
    const accuracy = add(labelText(look, '', { size: 12, anchorX: 1 }));
    accuracy.position.set(right, middle + 12);
    accuracy.visible = stats;
    return {
      box,
      live,
      picture,
      avatar,
      initial,
      rank,
      name,
      grade,
      stats: statsText,
      value,
      unit,
      accuracy,
    };
  }

  protected show(values: WidgetFrame, state: Readonly<HudState>, time: number): boolean {
    const board = boardRows(values, state, this.views.length);
    if (board === null) {
      // No leaderboard to draw (another play without one): its pictures are not held.
      this.pictures.release();
      return false;
    }
    const rowsHeight = board.rows.length * this.rowHeight;
    const footerHeight = this.footer === null ? 0 : AVATAR.footer;
    this.fitPlate(board.rows.length, rowsHeight + footerHeight + 2 * INSET);
    if (this.footer !== null) {
      setText(this.footer, labelCase(this.look, `Sorted by ${board.order}`));
      this.footer.y = INSET + rowsHeight + AVATAR.footer / 2;
    }
    this.views.forEach((view, index) => {
      const row = board.rows[index];
      view.box.visible = row !== undefined;
      if (row === undefined) return;
      this.showRow(view, row, board.order, state.client);
      // The picture in place of the stand-in, when the player has one.
      const shown = view.picture?.show(this.pictures.textureOf(state, row.userId, time)) ?? false;
      if (view.avatar !== null) view.avatar.visible = !shown;
      if (view.initial !== null) view.initial.visible = !shown;
    });
    return true;
  }

  override destroy(): void {
    this.pictures.release();
    super.destroy();
  }

  private showRow(
    view: AvatarRow,
    row: LeaderboardRow,
    order: LeaderboardOrder,
    client: RulesClient,
  ): void {
    view.live.visible = row.live;
    setText(view.rank, String(row.rank).padStart(2, '0'));
    if (view.avatar !== null) view.avatar.tint = placeholderTone(row.username);
    if (view.initial !== null) setText(view.initial, initialOf(row.username));
    view.name.tint = row.live ? 0xffffff : this.look.text;
    setText(view.name, shortName(row.username));
    setText(view.grade, gradeLetter(row.grade));
    view.grade.tint = gradeColour(row.grade);
    view.grade.x = view.name.x + view.name.width + 8;
    if (view.stats !== null) {
      const mods = row.mods.filter((mod) => mod !== 'CL').join('');
      setText(
        view.stats,
        labelCase(this.look, `${groupDigits(row.maxCombo)}x${mods === '' ? '' : ` · ${mods}`}`),
      );
    }
    showBoardValue(view.value, view.unit, row, order, 3);
    setText(view.accuracy, `${formatAccuracy(row.accuracy, client)}%`);
  }
}
