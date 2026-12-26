/** What the comparison draws of two pp: the figures, their difference, who leads, and the bars. */
import { describe, expect, it } from 'vitest';
import { fontMeasurer } from '../../../test-support/font-measurer.ts';
import { BUILTIN_PACKS } from '../src/style-packs/builtin/index.ts';
import type { FrameNode, RectFrame } from '../src/style-packs/run/frame-types.ts';
import type { ScopeSide } from '../src/style-packs/run/scope.ts';
import { colourOfHex } from '../src/style-packs/run/values.ts';
import type { Colour } from '../src/style-packs/run/values.ts';
import { validateStylePack } from '../src/style-packs/validate.ts';
import { BUILTIN_THEMES } from '../src/theme/theme.ts';
import { themeIdOfLook } from '../src/theme/looks.ts';
import { themeValues } from './builtin-pack-fixtures.ts';
import { placed } from './card-fixtures.ts';
import { minimalPack } from './style-pack-fixtures.ts';
import { framesOf, playData } from './style-pack-run-fixtures.ts';
import type { FrameInput } from './style-pack-run-fixtures.ts';

const THEME = BUILTIN_THEMES[themeIdOfLook('arc')];
const SHAPES = ['arc', 'arc-vertical'] as const;
type Shape = (typeof SHAPES)[number];
const FULL = { arc: 800, 'arc-vertical': 680 } as const;

const packOf = (shape: Shape) =>
  BUILTIN_PACKS.find(({ manifest }) => manifest.id === `builtin:comparison.${shape}`)!.manifest;

const input = (left: number | null, right: number | null, more: FrameInput = {}): FrameInput => ({
  values: { 'left.pp': left, 'right.pp': right },
  theme: themeValues(THEME),
  measurer: fontMeasurer(THEME.fonts),
  ...more,
});

const sameColour = (a: Colour, hex: string): boolean => {
  const b = colourOfHex(hex)!;
  return a.r === b.r && a.g === b.g && a.b === b.b;
};

function read(nodes: readonly FrameNode[]) {
  const all = placed(nodes).filter(({ node }) => node.opacity > 0);
  const text = (id: string): string | null => {
    const found = all.find(({ node }) => node.id === id && node.type === 'text');
    return found?.node.type === 'text' ? found.node.text : null;
  };
  const bar = (side: string) => {
    const { node, x } = all.find((entry) => entry.node.id === `${side}-bar`)!;
    const { width, fill } = node as RectFrame;
    return { x, width, accent: sameColour(fill as Colour, THEME.accent) };
  };
  const gap = text('gap') ?? text('left-gap') ?? text('right-gap');
  return {
    pp: [text('left-pp'), text('right-pp')],
    gap,
    gapAt: text('left-gap') === null ? (text('right-gap') === null ? null : 'right') : 'left',
    left: bar('left'),
    right: bar('right'),
  };
}

const drawn = (shape: Shape, left: number | null, right: number | null) =>
  read(framesOf(packOf(shape), [input(left, right)])[0]!);

const whole = (text: string | null): number => Number(text!.replaceAll(/[^0-9]/gu, ''));

describe.each(SHAPES)('the comparison %s', (shape) => {
  const full = FULL[shape];

  it('writes both pp and what the leader is ahead by', () => {
    const one = drawn(shape, 346.4, 335.6);
    expect(one.pp).toEqual(['346', '336']);
    expect(one.gap).toMatch(/^\+10( pp)?$/u);
    expect([one.left.accent, one.right.accent]).toEqual([true, false]);
    const other = drawn(shape, 335.6, 346.4);
    expect(other.pp).toEqual(['336', '346']);
    expect(other.gap).toBe(one.gap);
    expect([other.left.accent, other.right.accent]).toEqual([false, true]);
    expect(other.left.width).toBeCloseTo(one.right.width, 9);
    if (shape === 'arc-vertical') expect([one.gapAt, other.gapAt]).toEqual(['left', 'right']);
  });

  it('takes the difference of the numbers as written', () => {
    expect(whole(drawn(shape, 100.49, 98.51).gap)).toBe(1);
    expect(whole(drawn(shape, 1500.4, 9).gap)).toBe(1491);
    expect(drawn(shape, 1500.4, 9).pp[0]).toBe('1,500');
  });

  it('has no leader where the numbers written are the same', () => {
    for (const [left, right] of [
      [0, 0],
      [100.4, 99.6],
      [812, 812],
    ] as const) {
      const even = drawn(shape, left, right);
      expect(even.gap).toBeNull();
      expect([even.left, even.right].map(({ width, accent }) => [width, accent])).toEqual([
        [full, false],
        [full, false],
      ]);
    }
  });

  it('has neither numbers nor a leader before a pp is known', () => {
    for (const [left, right] of [
      [null, null],
      [120, null],
      [null, 120],
    ] as const) {
      const unknown = drawn(shape, left, right);
      expect(unknown.pp).toEqual([left, right].map((pp) => (pp === null ? '—' : String(pp))));
      expect(unknown.gap).toBeNull();
      expect([unknown.left.width, unknown.right.width]).toEqual([full, full]);
    }
  });

  it('shortens the bar behind by the difference, up to three fifths', () => {
    // A whole difference is a fifth of the higher pp, and 30 pp at least.
    for (const [left, right, lost] of [
      [500, 450, 0.5],
      [500, 400, 1],
      [500, 20, 1],
      [90, 75, 0.5],
      [5, 0, 5 / 30],
    ] as const) {
      const { left: ahead, right: behind } = drawn(shape, left, right);
      expect(ahead.width).toBe(full);
      expect(behind.width, `${left} to ${right}`).toBeCloseTo(full * (1 - 0.6 * lost), 6);
      if (shape === 'arc-vertical')
        expect(behind.x + behind.width / 2).toBeCloseTo(ahead.x + full / 2, 6);
    }
    if (shape === 'arc') {
      const [far, near] = [drawn(shape, 400, 500), drawn(shape, 500, 400)];
      // Either bar is drawn from the middle of the picture outwards.
      expect(far.left.x + far.left.width).toBeCloseTo(near.left.x + near.left.width, 6);
      expect(near.right.x).toBe(far.right.x);
    }
  });

  it('adds up while the pp glide, each by the history of its own play', () => {
    const pp = (at: number, from: number, to: number) =>
      playData({}, { pp: { initial: 0, times: [500, at], values: [from, to] } });
    const sides = (time: number): Record<'left' | 'right', ScopeSide> => ({
      left: { play: pp(1000, 100, 180), glideTime: time },
      right: { play: pp(850, 100, 140), glideTime: time },
    });
    const at = (time: number) =>
      // The clip's own time says nothing of either glide.
      input(time < 1000 ? 100 : 180, time < 850 ? 100 : 140, { time: 0, sides: sides(time) });
    const times = [840, 860, 900, 1000, 1020, 1060, 1150, 1300, 1400, 2000, 1020];
    const frames = framesOf(packOf(shape), times.map(at)).map(read);
    for (const [index, frame] of frames.entries()) {
      const [left, right] = frame.pp.map(whole) as [number, number];
      const gap = Math.abs(left - right);
      expect(frame.gap === null ? 0 : whole(frame.gap), `at ${times[index]}`).toBe(gap);
    }
    const lefts = frames.map(({ pp: [left] }) => whole(left!));
    expect(lefts.slice(0, 3)).toEqual([100, 100, 100]);
    expect(lefts[4]).toBeGreaterThan(100);
    expect(lefts[4]).toBeLessThan(180);
    expect(lefts.slice(8, 10)).toEqual([180, 180]);
    // The same moment looks the same after a jump back.
    expect(frames.at(-1)).toEqual(frames[4]);
    const rights = frames.map(({ pp: [, right] }) => whole(right!));
    expect(rights[1]).toBeLessThan(140);
    expect(rights.slice(7, 10)).toEqual([140, 140, 140]);
  });

  it('comes to the last pp of a play that has ended, and to who leads by it', () => {
    const steady = playData({}, { pp: { initial: 400, times: [], values: [] } });
    // Its last miss is what it fails by.
    const failed = playData({}, { pp: { initial: 412, times: [900], values: [371] } });
    const at = (time: number) =>
      input(time < 900 ? 412 : 371, 400, {
        time,
        sides: {
          left: { play: failed, glideTime: time },
          right: { play: steady, glideTime: time },
        },
      });
    const times = [899, 900, 950, 1300, 5000, 950];
    const frames = framesOf(packOf(shape), times.map(at)).map(read);
    expect(frames[0]!.pp).toEqual(['412', '400']);
    expect(frames[1]).toEqual(frames[0]);
    expect(whole(frames[2]!.pp[0]!)).toBeGreaterThan(371);
    expect(whole(frames[2]!.pp[0]!)).toBeLessThan(412);
    for (const frame of frames.slice(3, 5)) {
      expect(frame.pp).toEqual(['371', '400']);
      expect(whole(frame.gap)).toBe(29);
      expect([frame.left.accent, frame.right.accent]).toEqual([false, true]);
    }
    expect(frames[5]).toEqual(frames[2]);
  });
});

describe('the names of the two sides', () => {
  const check = (type: string, text: string, more: object = {}) => {
    const root = [{ type: 'text', text }];
    const id = `test:${type}.run`;
    const result = validateStylePack(
      { ...minimalPack(), formatVersion: 6, id, type, root, ...more },
      ['style.json'],
    );
    return result.ok ? null : result.errors.map(({ message }) => message).join('\n');
  };

  it('are read by a comparison alone, from version 6 of the format on', () => {
    expect(check('comparison', '{left.pp} {transition(right.pp, 400ms, ease-out)}')).toBeNull();
    expect(check('pp', '{left.pp}')).toContain('left.pp');
    expect(check('comparison', 'x', { formatVersion: 5 })).toContain('6');
  });

  it('leave the option of who is on the left to the application', () => {
    const left = { key: 'left', kind: 'boolean', label: 'Left', default: true };
    expect(check('comparison', 'x', { params: [left] })).not.toBeNull();
    expect(check('pp', 'x', { params: [left] })).toBeNull();
  });
});
