import { describe, expect, it } from 'vitest';
import { starColor, starTextColor } from '../src/ui/star-colors.ts';

/** WCAG relative luminance of `#rrggbb`. */
function luminance(colour: string): number {
  const channels = [1, 3, 5].map((i) => Number.parseInt(colour.slice(i, i + 2), 16) / 255);
  const [r, g, b] = channels.map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

describe('starColor', () => {
  it('gives each stop of the spectrum its own colour', () => {
    expect(starColor(0.1)).toBe('#4290fb');
    expect(starColor(1.25)).toBe('#4fc0ff');
    expect(starColor(2)).toBe('#4fffd5');
    expect(starColor(2.5)).toBe('#7cff4f');
    expect(starColor(3.3)).toBe('#f6f05c');
    expect(starColor(4.2)).toBe('#ff8068');
    expect(starColor(4.9)).toBe('#ff4e6f');
    expect(starColor(5.8)).toBe('#c645b8');
    expect(starColor(6.7)).toBe('#6563de');
    expect(starColor(7.7)).toBe('#18158e');
    expect(starColor(9)).toBe('#000000');
  });

  it('interpolates the channels between stops', () => {
    expect(starColor(1)).toBe('#4cb6fe');
    expect(starColor(4.5)).toBe('#ff6b6b');
    expect(starColor(5.5)).toBe('#d948a0');
    expect(starColor(6)).toBe('#b04cc0');
  });

  it('is grey below 0.1 and black from 9 on', () => {
    expect(starColor(0)).toBe('#aaaaaa');
    expect(starColor(0.09)).toBe('#aaaaaa');
    expect(starColor(9.5)).toBe('#000000');
    expect(starColor(15)).toBe('#000000');
  });

  it('rounds the rating to two decimals first, as it is displayed', () => {
    expect(starColor(0.095)).toBe('#4290fb');
    expect(starColor(0.0949)).toBe('#aaaaaa');
    expect(starColor(8.996)).toBe('#000000');
  });

  it('takes the lowest stop for negative or non-finite ratings', () => {
    expect(starColor(-1)).toBe('#aaaaaa');
    expect(starColor(Number.NaN)).toBe('#aaaaaa');
    expect(starColor(Number.POSITIVE_INFINITY)).toBe('#aaaaaa');
  });

  it('always gives a #rrggbb colour', () => {
    for (let stars = -1; stars <= 12; stars += 0.01) {
      expect(starColor(stars)).toMatch(/^#[0-9a-f]{6}$/);
    }
  });
});

describe('starTextColor', () => {
  it('is black below 6.0, white below 7.0 and yellow from 7.0', () => {
    expect(starTextColor(0)).toBe('#000000');
    expect(starTextColor(5.99)).toBe('#000000');
    expect(starTextColor(6)).toBe('#ffffff');
    expect(starTextColor(6.99)).toBe('#ffffff');
    expect(starTextColor(7)).toBe('#ffd966');
    expect(starTextColor(12)).toBe('#ffd966');
  });

  it('follows the displayed (rounded) rating, like the background colour', () => {
    expect(starTextColor(5.996)).toBe('#ffffff');
    expect(starTextColor(6.996)).toBe('#ffd966');
  });

  it('is black for ratings that take the lowest stop', () => {
    expect(starTextColor(-2)).toBe('#000000');
    expect(starTextColor(Number.NaN)).toBe('#000000');
  });

  it('keeps AA contrast (4.5:1) on the badge colour at every rating', () => {
    let worst = Number.POSITIVE_INFINITY;
    for (let hundredths = 0; hundredths <= 1200; hundredths++) {
      const stars = hundredths / 100;
      worst = Math.min(worst, contrast(starColor(stars), starTextColor(stars)));
    }
    expect(worst).toBeGreaterThanOrEqual(4.5);
  });
});
