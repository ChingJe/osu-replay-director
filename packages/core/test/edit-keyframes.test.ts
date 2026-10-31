import { describe, expect, it } from 'vitest';
import { CURVE_PRESETS } from '../src/edit/edit-timeline.ts';
import type { Animated, Crop, Curve, Vec2 } from '../src/edit/edit-timeline.ts';
import { bezierProgress, cropAt, fixed, numberAt, vec2At } from '../src/edit/keyframes.ts';

type Bezier = Exclude<Curve, 'hold'>;

/** The cubic Bézier's x and y at its parameter `t`. */
function point([x1, y1, x2, y2]: Bezier, t: number): [number, number] {
  const s = 1 - t;
  return [
    3 * s * s * t * x1 + 3 * s * t * t * x2 + t ** 3,
    3 * s * s * t * y1 + 3 * s * t * t * y2 + t ** 3,
  ];
}

describe('bezierProgress', () => {
  it('is 0 for hold, and u itself for linear', () => {
    expect(bezierProgress('hold', 0.7)).toBe(0);
    for (const u of [0, 0.1, 1 / 3, 0.5, 0.999, 1]) {
      expect(bezierProgress([...CURVE_PRESETS.linear], u)).toBe(u);
      expect(bezierProgress([0.2, 0.2, 0.7, 0.7], u)).toBe(u);
    }
  });

  it('runs from 0 to 1 and clamps u', () => {
    for (const curve of [CURVE_PRESETS.easeIn, CURVE_PRESETS.easeOut, CURVE_PRESETS.easeInOut]) {
      expect(bezierProgress([...curve], 0)).toBe(0);
      expect(bezierProgress([...curve], 1)).toBeCloseTo(1, 10);
      expect(bezierProgress([...curve], -2)).toBe(0);
      expect(bezierProgress([...curve], 3)).toBe(bezierProgress([...curve], 1));
    }
  });

  it('is the curve’s y at the x asked for', () => {
    const curves: Bezier[] = [
      [...CURVE_PRESETS.easeIn],
      [...CURVE_PRESETS.easeOut],
      [...CURVE_PRESETS.easeInOut],
      [0.1, 1.5, 0.9, -0.5],
    ];
    for (const curve of curves) {
      for (const t of [0.05, 0.25, 0.5, 0.8, 0.97]) {
        const [x, y] = point(curve, t);
        expect(bezierProgress(curve, x)).toBeCloseTo(y, 9);
      }
    }
  });

  it('eases as named', () => {
    expect(bezierProgress([...CURVE_PRESETS.easeIn], 0.5)).toBeLessThan(0.5);
    expect(bezierProgress([...CURVE_PRESETS.easeOut], 0.5)).toBeGreaterThan(0.5);
    expect(bezierProgress([...CURVE_PRESETS.easeInOut], 0.5)).toBeCloseTo(0.5, 9);
    // Overshooting curves leave 0–1.
    expect(bezierProgress([0.3, 1.5, 0.7, 1.5], 0.5)).toBeGreaterThan(1);
  });

  it('gives the same value every time', () => {
    const curve: Bezier = [0.65, 0, 0.35, 1];
    const values = Array.from({ length: 101 }, (_, i) => bezierProgress(curve, i / 100));
    expect(
      Array.from({ length: 101 }, (_, i) => bezierProgress([...curve], i / 100)),
    ).toStrictEqual(values);
  });
});

describe('animated values', () => {
  const opacity: Animated<number> = {
    value: 0.3,
    keys: [
      { id: 'a', at: 100, value: 0, curve: [0, 0, 1, 1] },
      { id: 'b', at: 300, value: 1, curve: 'hold' },
      { id: 'c', at: 500, value: 0.5, curve: [0, 0, 1, 1] },
    ],
  };

  it('is the value without keys', () => {
    expect(numberAt(fixed(0.3), 12_345)).toBe(0.3);
    expect(vec2At(fixed<Vec2>([4, 5]), 0)).toEqual([4, 5]);
  });

  it('holds the first key before it and the last after it', () => {
    expect(numberAt(opacity, -1000)).toBe(0);
    expect(numberAt(opacity, 100)).toBe(0);
    expect(numberAt(opacity, 500)).toBe(0.5);
    expect(numberAt(opacity, 10_000)).toBe(0.5);
  });

  it('follows each key’s curve to the next', () => {
    expect(numberAt(opacity, 200)).toBe(0.5);
    expect(numberAt(opacity, 150)).toBe(0.25);
    // Hold: the key's value until the next key.
    expect(numberAt(opacity, 300)).toBe(1);
    expect(numberAt(opacity, 499.999)).toBe(1);
    const eased: Animated<number> = {
      value: 0,
      keys: [
        { id: 'a', at: 0, value: 10, curve: [...CURVE_PRESETS.easeIn] },
        { id: 'b', at: 1000, value: 20, curve: 'hold' },
      ],
    };
    expect(numberAt(eased, 500)).toBe(10 + 10 * bezierProgress([...CURVE_PRESETS.easeIn], 0.5));
  });

  it('does not wrap angles, and mixes positions and crops component by component', () => {
    const turn: Animated<number> = {
      value: 0,
      keys: [
        { id: 'a', at: 0, value: 0, curve: [0, 0, 1, 1] },
        { id: 'b', at: 100, value: 720, curve: 'hold' },
      ],
    };
    expect(numberAt(turn, 50)).toBe(360);
    const position: Animated<Vec2> = {
      value: [0, 0],
      keys: [
        { id: 'a', at: 0, value: [0, 100], curve: [0, 0, 1, 1] },
        { id: 'b', at: 100, value: [50, -100], curve: 'hold' },
      ],
    };
    expect(vec2At(position, 25)).toEqual([12.5, 50]);
    const crop: Animated<Crop> = {
      value: [0, 0, 0, 0],
      keys: [
        { id: 'a', at: 0, value: [0, 0, 0, 0], curve: [0, 0, 1, 1] },
        { id: 'b', at: 100, value: [0.2, 0.4, 0, 0.8], curve: 'hold' },
      ],
    };
    expect(cropAt(crop, 50)).toEqual([0.1, 0.2, 0, 0.4]);
    // A fresh array, not the key's own.
    expect(vec2At(position, 1000)).not.toBe(position.keys[1]!.value);
  });

  it('finds the right key among many', () => {
    const many: Animated<number> = {
      value: 0,
      keys: Array.from({ length: 500 }, (_, i) => ({
        id: `k${i}`,
        at: i * 10,
        value: i,
        curve: [0, 0, 1, 1] as Curve,
      })),
    };
    for (const at of [0, 5, 1234, 2500, 4985, 4990]) {
      expect(numberAt(many, at)).toBeCloseTo(Math.min(at, 4990) / 10, 9);
    }
  });
});
