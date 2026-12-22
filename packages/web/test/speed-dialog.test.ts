import { describe, expect, it } from 'vitest';
import {
  AskedSpeed,
  formatPrecise,
  parsePrecise,
  parseSpeed,
} from '../src/studio/timeline/speed-dialog.ts';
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

describe('the speed the dialog asks for', () => {
  it('gives the clip the very length that was typed', () => {
    // 1:40 of a file in 5:00 is a third of the speed, which the field shows as 33.33.
    const asked = new AskedSpeed(100_000, 1);
    expect(asked.typeLength('5:00.000')).toBe('33.33');
    expect(100_000 / asked.ratio!).toBeCloseTo(300_000, 6);
  });

  it('is the clip’s own until one of the fields is typed in', () => {
    expect(new AskedSpeed(100_000, 1 / 3).ratio).toBe(1 / 3);
  });

  // Lengths on the frame grid of 60 fps, which are no whole ms.
  it.each([
    [751, 1, '0:12.517'],
    [200, 1, '0:03.333'],
    [751, 1.5, '0:12.517'],
    [200, 1 / 3, '0:03.333'],
  ])('is the clip’s own again for %i frames at %f typed back as shown', (frames, speed, shown) => {
    const length = (frames * 1000) / 60;
    const asked = new AskedSpeed(length * speed, speed);
    expect(formatPrecise(length)).toBe(shown);
    asked.typeSpeed('50');
    asked.typeLength(shown);
    expect(asked.ratio).toBe(speed);
    // The same time written another way.
    asked.typeSpeed('50');
    asked.typeLength(shown.replace('0:', ''));
    expect(asked.ratio).toBe(speed);
  });

  it('is 100 % for the length the field shows at 100 %, whatever the clip’s own', () => {
    // 751 frames of a file, shown in twice the time.
    const asked = new AskedSpeed((751 * 1000) / 60, 0.5);
    expect(asked.typeSpeed('100')).toBe('0:12.517');
    asked.typeSpeed('50');
    expect(asked.typeLength('0:12.517')).toBe('100');
    expect(asked.ratio).toBe(1);
    // One ms beside it is another length.
    asked.typeLength('0:12.518');
    expect(asked.ratio).not.toBe(1);
  });

  it('is read the same with and without a percent sign, for the clip and for Duration', () => {
    for (const text of ['150', '150%', ' 150 % ', '150,0']) {
      const asked = new AskedSpeed(90_000, 1);
      expect(asked.typeSpeed(text), text).toBe('1:00.000');
      expect(asked.ratio, text).toBe(1.5);
    }
    expect(parseSpeed('fast')).toBeNaN();
    expect(parseSpeed('')).toBeNaN();
  });

  it('is within the limits, also for the length the dialog itself shows at one', () => {
    const asked = new AskedSpeed(33_333.36, 1);
    const shown = asked.typeSpeed('10')!;
    expect(asked.ratio).toBe(0.1);
    asked.typeLength(shown);
    expect(asked.ratio).not.toBeNull();
    expect(asked.ratio!).toBeGreaterThanOrEqual(0.1);
    asked.typeSpeed('5');
    expect(asked.ratio).toBeNull();
    asked.typeSpeed('');
    expect(asked.ratio).toBeNull();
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
