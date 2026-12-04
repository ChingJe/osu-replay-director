// The twelve months the plays-per-month grid of the Player section shows, and what each is called.
import { describe, expect, it } from 'vitest';
import { gridMonths, monthLabel } from '../src/studio/panel/month-grid.ts';

const entry = (month: string): { month: string; count: number } => ({ month, count: 1 });

describe('the months of the grid', () => {
  it('are the newest twelve of a longer list', () => {
    const list = Array.from({ length: 30 }, (_, i) =>
      entry(`${2022 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`),
    );
    const months = gridMonths(list, null);
    expect(months).toHaveLength(12);
    expect(months[0]).toBe('2023-07');
    expect(months[11]).toBe('2024-06');
  });

  it('are filled with the calendar months before a shorter list, across a year', () => {
    expect(gridMonths([entry('2024-02'), entry('2024-03')], null)).toEqual([
      '2023-04',
      '2023-05',
      '2023-06',
      '2023-07',
      '2023-08',
      '2023-09',
      '2023-10',
      '2023-11',
      '2023-12',
      '2024-01',
      '2024-02',
      '2024-03',
    ]);
  });

  it('are the twelve ending with the month of the play for a player with none', () => {
    const played = new Date(2024, 0, 15, 12).getTime();
    const months = gridMonths([], played);
    expect(months[0]).toBe('2023-02');
    expect(months[11]).toBe('2024-01');
    expect(new Set(months).size).toBe(12);
  });

  it('are named by month and year', () => {
    expect(monthLabel('2024-03')).toBe('Mar 24');
    expect(monthLabel('1999-12')).toBe('Dec 99');
  });
});
