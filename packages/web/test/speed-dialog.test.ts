import { describe, expect, it } from 'vitest';
import { formatPrecise, parsePrecise } from '../src/studio/timeline/speed-dialog.ts';
import { formatPercent } from '../src/studio/timeline/speed-badge.ts';
import { timelineShortcuts } from '../src/keys/timeline-keys.ts';

describe("the Speed/Duration dialog's numbers", () => {
  it('writes and reads a length to the millisecond', () => {
    expect(formatPrecise(12_500)).toBe('0:12.500');
    expect(formatPrecise(65_250)).toBe('1:05.250');
    expect(parsePrecise('1:05.250')).toBe(65_250);
    expect(parsePrecise('65.25')).toBe(65_250);
    expect(parsePrecise('1:02:03')).toBe(3_723_000);
    expect(Number.isNaN(parsePrecise('soon'))).toBe(true);
    expect(parsePrecise(formatPrecise(123_456))).toBe(123_456);
  });

  it('writes a speed as a percent without trailing noise', () => {
    expect(formatPercent(1.5)).toBe('150%');
    expect(formatPercent(1 / 3)).toBe('33.33%');
    expect(formatPercent(0.75)).toBe('75%');
  });
});

describe('the Speed/Duration key', () => {
  it('is Ctrl+R in both presets and no other row has that key', () => {
    for (const preset of ['premiere', 'resolve'] as const) {
      const rows = timelineShortcuts(preset).rows;
      const own = rows.filter((row) => row.id === 'studio.speed');
      expect(own).toHaveLength(1);
      const chord = own[0]!.bindings[0]!.chord;
      expect(chord).toMatchObject({ code: 'KeyR', ctrl: true });
      const same = rows.filter((row) =>
        row.bindings.some(
          (b) =>
            b.chord.code === 'KeyR' &&
            b.chord.ctrl === true &&
            b.chord.alt !== true &&
            b.chord.shift !== true,
        ),
      );
      expect(same.map((row) => row.id)).toEqual(['studio.speed']);
    }
  });
});
