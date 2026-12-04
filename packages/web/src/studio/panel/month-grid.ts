/**
 * The months the Player section's plays-per-month grid shows, and what each is called: pure
 * arithmetic on `YYYY-MM`, so that a player the website has few months for (or none) still gets a
 * grid of twelve to type into.
 */

import type { MonthCount } from '@ord/core';

/** The number of the month `YYYY-MM` counted from year 0: months are whole numbers to step by. */
function monthIndex(month: string): number {
  const [year, number] = month.split('-').map(Number);
  return year! * 12 + (number! - 1);
}

/** `YYYY-MM` of the month number `index` (see `monthIndex`). */
function monthOfIndex(index: number): string {
  return `${String(Math.floor(index / 12)).padStart(4, '0')}-${String((index % 12) + 1).padStart(2, '0')}`;
}

/**
 * The twelve months the grid shows: the newest of the list, with earlier calendar months before
 * them when it is shorter (a player the website has no months for gets the twelve ending with the
 * month of the play).
 */
export function gridMonths(shown: readonly MonthCount[], playedAt: number | null): string[] {
  const months = shown.slice(-12).map((entry) => entry.month);
  const played = new Date(playedAt ?? Date.now());
  let first =
    months.length > 0 ? monthIndex(months[0]!) : played.getFullYear() * 12 + played.getMonth() + 1;
  while (months.length < 12) {
    first -= 1;
    months.unshift(monthOfIndex(first));
  }
  return months;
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

/** `Mar 24` for `2024-03`. */
export function monthLabel(month: string): string {
  const [year, number] = month.split('-');
  return `${MONTH_NAMES[Number(number) - 1] ?? ''} ${year!.slice(2)}`;
}
