import { describe, expect, it } from 'vitest';
import {
  REPLAY_GRADES,
  formatAccuracy,
  gradeLetter,
  isReplayGrade,
  replayGradeOf,
  replayAccuracy,
  replayHitCounts,
} from '../src/grades.ts';
import { formatStars, shownStars } from '../src/star-colors.ts';

const counts = { n300: 90, n100: 8, n50: 1, geki: 20, katu: 3, miss: 1 };

describe('grades', () => {
  it('lists every grade once, best first, and recognises only those', () => {
    expect(REPLAY_GRADES).toEqual(['XH', 'X', 'SH', 'S', 'A', 'B', 'C', 'D', 'F']);
    for (const grade of REPLAY_GRADES) expect(isReplayGrade(grade)).toBe(true);
    for (const value of ['x', 'SS', 'SSH', '', null, 1, undefined]) {
      expect(isReplayGrade(value)).toBe(false);
    }
  });

  it('names the rules’ grades as replay files do', () => {
    expect(replayGradeOf('SSH')).toBe('XH');
    expect(replayGradeOf('SS')).toBe('X');
    expect(replayGradeOf('SH')).toBe('SH');
    expect(replayGradeOf('D')).toBe('D');
  });

  it('shows the silver grades with their letter', () => {
    expect(REPLAY_GRADES.map(gradeLetter)).toEqual(['SS', 'SS', 'S', 'S', 'A', 'B', 'C', 'D', 'F']);
  });
});

describe('replay accuracy', () => {
  it('reads the header counts as hit counts', () => {
    expect(replayHitCounts({ counts })).toEqual({
      count300: 90,
      count100: 8,
      count50: 1,
      countMiss: 1,
    });
  });

  it('prefers the replay’s own accuracy, else computes stable’s from the counts', () => {
    expect(replayAccuracy({ counts, accuracy: 0.5 })).toBe(0.5);
    expect(replayAccuracy({ counts })).toBeCloseTo((90 * 300 + 8 * 100 + 50) / (100 * 300), 12);
    expect(replayAccuracy({ counts, accuracy: Number.NaN })).toBe(replayAccuracy({ counts }));
  });
});

describe('formatAccuracy', () => {
  /** A stable play with 1144 300s, 36 100s, no 50s and 3 misses: 97.7176…%. */
  const longPlay = (1144 * 300 + 36 * 100) / (1183 * 300);

  it('shows stable’s value to the nearest hundredth', () => {
    expect(formatAccuracy(longPlay, 'stable')).toBe('97.72');
    expect(formatAccuracy(0.99996, 'stable')).toBe('100.00');
    expect(formatAccuracy(0.98765, 'stable')).toBe('98.77');
    expect(formatAccuracy(0.98764, 'stable')).toBe('98.76');
    expect(formatAccuracy(1, 'stable')).toBe('100.00');
    expect(formatAccuracy(0, 'stable')).toBe('0.00');
  });

  it('rounds a stable tie up, whatever floating-point error says', () => {
    // 0.99995 * 10_000 is 9999.499999999998; 0.9995 is 99.95 exactly at the tie.
    expect(formatAccuracy(0.99995, 'stable')).toBe('100.00');
    expect(formatAccuracy(0.9995, 'stable')).toBe('99.95');
    expect(formatAccuracy(0.12345, 'stable')).toBe('12.35');
    expect(formatAccuracy(0.00005, 'stable')).toBe('0.01');
  });

  it('shows lazer’s value rounded down, as FormatAccuracy does', () => {
    expect(formatAccuracy(longPlay, 'lazer')).toBe('97.71');
    expect(formatAccuracy(0.99999, 'lazer')).toBe('99.99');
    expect(formatAccuracy(0.99996, 'lazer')).toBe('99.99');
    expect(formatAccuracy(0.99995, 'lazer')).toBe('99.99');
    expect(formatAccuracy(0.98765, 'lazer')).toBe('98.76');
    expect(formatAccuracy(27_700 / 30_000, 'lazer')).toBe('92.33');
    expect(formatAccuracy(1, 'lazer')).toBe('100.00');
    expect(formatAccuracy(0, 'lazer')).toBe('0.00');
  });

  it('differs between the clients exactly when the third decimal is 5 or more', () => {
    for (const value of [0.97718, 0.55556, 0.12365, 0.99996]) {
      expect(formatAccuracy(value, 'stable')).not.toBe(formatAccuracy(value, 'lazer'));
    }
    for (const value of [0.97712, 0.5551, 0.1231, 0.5, 0.9999, 1]) {
      expect(formatAccuracy(value, 'stable')).toBe(formatAccuracy(value, 'lazer'));
    }
  });

  it('is not pushed down by floating-point error in lazer’s rounding down', () => {
    // 0.0029 * 10_000 is 28.999999999999996, 0.0003 * 10_000 is 2.9999999999999996.
    expect(formatAccuracy(0.0029, 'lazer')).toBe('0.29');
    expect(formatAccuracy(0.0003, 'lazer')).toBe('0.03');
    for (let n = 1; n <= 2000; n++) {
      // Every accuracy of n objects with one 100 in them, exactly as the rules compute it.
      const value = ((n - 1) * 300 + 100) / (n * 300);
      const exact = Math.floor((((n - 1) * 300 + 100) * 10_000) / (n * 300));
      expect(formatAccuracy(value, 'lazer'), String(n)).toBe((exact / 100).toFixed(2));
    }
  });

  it('rounds a stable value as exact decimal arithmetic does, for every one-100 accuracy', () => {
    for (let n = 1; n <= 2000; n++) {
      const value = ((n - 1) * 300 + 100) / (n * 300);
      const top = ((n - 1) * 300 + 100) * 10_000;
      const bottom = n * 300;
      // Round half up in integers: floor((2 * top + bottom) / (2 * bottom)).
      const exact = Math.floor((2 * top + bottom) / (2 * bottom));
      expect(formatAccuracy(value, 'stable'), String(n)).toBe((exact / 100).toFixed(2));
    }
  });

  it('clamps values outside 0–1', () => {
    for (const client of ['stable', 'lazer'] as const) {
      expect(formatAccuracy(2, client)).toBe('100.00');
      expect(formatAccuracy(-1, client)).toBe('0.00');
    }
  });
});

describe('the shown star rating', () => {
  it('rounds down to two decimals as osu!lazer shows it', () => {
    expect(formatStars(5.999)).toBe('5.99');
    expect(formatStars(5.996)).toBe('5.99');
    expect(formatStars(6.9999)).toBe('6.99');
    // A figure just under a hundredth is not taken for it.
    expect(formatStars(6.999999999)).toBe('6.99');
    expect(formatStars(4.35)).toBe('4.35');
    expect(formatStars(-1)).toBe('0.00');
    expect(shownStars(5.999)).toBe(5.99);
  });

  it('writes the thousandths of 0.000 to 20.000 as their hundredths, cut and not rounded', () => {
    for (let thousandths = 0; thousandths <= 20_000; thousandths++) {
      const stars = thousandths / 1000;
      // The integer thousandths decide the expected text, whatever the float is.
      const expected = (Math.floor(thousandths / 10) / 100).toFixed(2);
      expect(formatStars(stars), String(stars)).toBe(expected);
      // The colour is taken from the number the text shows.
      expect(shownStars(stars), String(stars)).toBe(Number(expected));
    }
  });
});
