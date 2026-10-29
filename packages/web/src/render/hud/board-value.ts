/**
 * The value column of the leaderboard styles: a row's pp with a `PP` unit after it, or its score
 * alone, by the board's order.
 */

import type { Text } from 'pixi.js';
import type { LeaderboardOrder, LeaderboardRow } from '@ord/core';
import { formatPp, groupDigits } from './info-format.ts';
import { setText } from './widget.ts';

/** A row's value: its pp, or its score in the board's order. */
export function boardValue(row: LeaderboardRow, order: LeaderboardOrder): string {
  return order === 'pp' ? formatPp(row.pp) : groupDigits(row.score);
}

/**
 * Shows `row`'s value in `value` (right-aligned), left of `unit` (right-aligned at the column's
 * right edge, shown only for pp) with `gap` pixels between them, or at that edge without it.
 */
export function showBoardValue(
  value: Text,
  unit: Text,
  row: LeaderboardRow,
  order: LeaderboardOrder,
  gap: number,
): void {
  setText(value, boardValue(row, order));
  unit.visible = order === 'pp';
  value.x = unit.visible ? unit.x - unit.width - gap : unit.x;
}
