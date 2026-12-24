// The year the plays-per-month grid of the Player section shows, the years it can be turned to, and
// what its months are called.
import { describe, expect, it, vi } from 'vitest';
import { ShownYear, gridYears, monthName, monthsOfYear } from '../src/studio/panel/month-grid.ts';

const entry = (month: string): { month: string; count: number } => ({ month, count: 1 });
const NOW = new Date(2026, 5, 15, 12).getTime();

describe('the years of the grid', () => {
  it('start on that of the newest month, and go from 2007 to this year', () => {
    const played = new Date(2020, 2, 1, 12).getTime();
    expect(gridYears([entry('2019-02'), entry('2024-03')], played, NOW)).toEqual({
      first: 2007,
      last: 2026,
      start: 2024,
    });
  });

  it('start on the year of the play for a player with no month, or on this one', () => {
    const played = new Date(2021, 0, 15, 12).getTime();
    expect(gridYears([], played, NOW).start).toBe(2021);
    expect(gridYears([], null, NOW).start).toBe(2026);
  });

  it('reach every month there is, also one before 2007 or after this year', () => {
    expect(gridYears([entry('2001-01'), entry('2031-01')], null, NOW)).toEqual({
      first: 2001,
      last: 2031,
      start: 2031,
    });
  });

  it('start on one of them when the clock of the play was wrong', () => {
    expect(gridYears([], new Date(1980, 5, 1).getTime(), NOW).start).toBe(2007);
    expect(gridYears([], new Date(2090, 5, 1).getTime(), NOW).start).toBe(2026);
  });
});

describe('the months of a year', () => {
  it('are its twelve, January first, by their short names', () => {
    const months = monthsOfYear(2024);
    expect(months).toHaveLength(12);
    expect([months[0], months[8], months[11]]).toEqual(['2024-01', '2024-09', '2024-12']);
    expect(months.map(monthName).join(' ')).toBe('Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec');
  });
});

describe('the year the grid was turned to', () => {
  it('is kept while the same clips are selected, and forgotten with them', () => {
    const changed = vi.fn();
    const shown = new ShownYear(changed);
    expect(shown.yearFor(['a'])).toBeNull();
    shown.show(2019);
    expect(changed).toHaveBeenCalledTimes(1);
    expect(shown.yearFor(['a'])).toBe(2019);
    expect(shown.yearFor(['a', 'b'])).toBeNull();
    expect(shown.yearFor(['a'])).toBeNull();
  });
});
