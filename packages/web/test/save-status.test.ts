/** What the studio header says of the project's save state, and how long ago. */
import { describe, expect, it } from 'vitest';
import { saveStateOf } from '../src/studio/versions/save-status.ts';
import { ago } from '../src/time-ago.ts';

const IDLE = { unwritten: false, edited: false, savedAt: null, failed: false } as const;

describe('saveStateOf', () => {
  it('is a draft while the play has no file and nothing is written', () => {
    expect(saveStateOf(IDLE, null)).toEqual({ kind: 'draft' });
  });

  it('is saving while a change waits to be written, even for a draft (its first change makes the file)', () => {
    expect(saveStateOf({ ...IDLE, unwritten: true }, null)).toEqual({ kind: 'saving' });
    expect(saveStateOf({ ...IDLE, unwritten: true }, 500)).toEqual({ kind: 'saving' });
  });

  it('is saved at the last write of the session, else at the file the play had', () => {
    expect(saveStateOf({ ...IDLE, savedAt: 900 }, 500)).toEqual({ kind: 'saved', at: 900 });
    expect(saveStateOf(IDLE, 500)).toEqual({ kind: 'saved', at: 500 });
  });

  it('is failed first, whatever else is known', () => {
    expect(saveStateOf({ unwritten: true, edited: true, savedAt: 900, failed: true }, 500)).toEqual(
      {
        kind: 'failed',
      },
    );
  });
});

describe('ago', () => {
  it('says just now for a short while, then minutes, hours and days', () => {
    const now = 10_000_000;
    expect(ago(now, now)).toBe('just now');
    expect(ago(now - 30_000, now)).toBe('just now');
    expect(ago(now - 60_000, now)).toBe('1 min ago');
    expect(ago(now - 2 * 60_000 - 10_000, now)).toBe('2 min ago');
    expect(ago(now - 59 * 60_000, now)).toBe('59 min ago');
    expect(ago(now - 3 * 3_600_000, now)).toBe('3 h ago');
    expect(ago(now - 72 * 3_600_000, now)).toBe('3 days ago');
    // A clock that went back is not a time in the future.
    expect(ago(now + 5000, now)).toBe('just now');
  });
});
