/** The year the plays-per-month grid of the Player section shows, and its twelve months. */

import type { MonthCount } from '@ord/core';

/** The first year osu! has plays of. */
const FIRST_YEAR = 2007;

const yearOf = (month: string): number => Number(month.slice(0, 4));

/** The months of `year`, `YYYY-MM`, January first. */
export function monthsOfYear(year: number): string[] {
  return Array.from(
    { length: 12 },
    (_, index) => `${String(year).padStart(4, '0')}-${String(index + 1).padStart(2, '0')}`,
  );
}

/**
 * The years the grid can show, and the one it starts on: that of the newest month `shown` (oldest
 * first) has, or of the play (`playedAt`, null: not known) when it has none. Every month of `shown`
 * is within them. `now`: ms since 1970.
 */
export function gridYears(
  shown: readonly MonthCount[],
  playedAt: number | null,
  now: number,
): { first: number; last: number; start: number } {
  const today = new Date(now).getFullYear();
  const [oldest, newest] = [shown[0], shown.at(-1)];
  const first = Math.min(FIRST_YEAR, oldest === undefined ? FIRST_YEAR : yearOf(oldest.month));
  const last = Math.max(today, newest === undefined ? today : yearOf(newest.month));
  const wanted =
    newest === undefined ? new Date(playedAt ?? now).getFullYear() : yearOf(newest.month);
  return { first, last, start: Math.min(last, Math.max(first, wanted)) };
}

const MONTH_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

/** `Mar` for `2024-03`. */
export function monthName(month: string): string {
  return MONTH_NAMES[Number(month.slice(5)) - 1] ?? '';
}

/** The year the grid was turned to, for as long as the same clips stay selected. */
export class ShownYear {
  private clips = '';
  private year: number | null = null;
  private readonly changed: () => void;

  constructor(changed: () => void) {
    this.changed = changed;
  }

  /** The year for the selection `clips`; null: the one the grid starts on. Another selection forgets it. */
  yearFor(clips: readonly string[]): number | null {
    const key = clips.join(',');
    if (key !== this.clips) {
      this.clips = key;
      this.year = null;
    }
    return this.year;
  }

  /** Stays on `year`, whatever the newest month becomes. */
  keep(year: number): void {
    this.year = year;
  }

  /** Turns the grid to `year`. */
  show(year: number): void {
    this.year = year;
    this.changed();
  }
}
