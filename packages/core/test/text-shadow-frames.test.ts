// The shadow a theme gives the texts of a style pack: which letters have one, what it is, and that
// nothing else of a frame changes with it.
import { describe, expect, it } from 'vitest';
import type { FrameNode, TextFrame } from '../src/style-packs/run/frame-types.ts';
import { themeValues } from '../src/style-packs/run/theme-values.ts';
import { formatStylePackError, validateStylePack } from '../src/style-packs/validate.ts';
import { withThemeItem } from '../src/theme/theme-items.ts';
import type { ThemeItemId } from '../src/theme/theme-items.ts';
import { ARC_THEME, CLASSIC_THEME } from '../src/theme/theme.ts';
import type { ComponentTheme } from '../src/theme/theme.ts';
import { minimalPack } from './style-pack-fixtures.ts';
import { frameOf, only, packWith } from './style-pack-run-fixtures.ts';

type Json = Record<string, unknown>;

const set = (theme: ComponentTheme, ...items: [ThemeItemId, unknown][]): ComponentTheme =>
  items.reduce((now, [item, value]) => withThemeItem(now, item, value as number), theme);

/** Every part its own: nothing draws these. */
const SHADOW = set(
  ARC_THEME,
  ['textShadow', 0.6],
  ['shadowDistance', 0.2],
  ['shadowBlur', 0.3],
  ['shadowAngle', 270],
  ['shadowColour', '#12ab34'],
);
const NONE = set(SHADOW, ['textShadow', 0]);

function frames(root: Json[], theme: ComponentTheme, type = 'score'): FrameNode[] {
  const whole = { box: { width: 1280, height: 720, resize: 'scale' }, place: { x: 0, y: 0 } };
  const manifest = packWith(
    { formatVersion: 5, root, ...(type === 'thumbnail' ? whole : {}) },
    type,
  );
  return frameOf(manifest, { theme: Object.fromEntries(themeValues(theme)) });
}

/** A text of 50 px under `theme`. */
const text = (node: Json, theme: ComponentTheme, type?: string): TextFrame =>
  only(frames([{ type: 'text', text: 'abcd', size: 50, ...node }], theme, type), 'text');

const OWN = { x: 3, y: 4, blur: 2, colour: '#ff0000' };
const PRINT = { x: 4, y: 4, blur: 0, colour: '#2a55e6' };

describe('a theme without a shadow of its own', () => {
  it('has no name for one, and a text is as the style wrote it', () => {
    for (const theme of [ARC_THEME, CLASSIC_THEME]) {
      const named = [...themeValues(theme).keys()].filter((name) => name.includes('textShadow'));
      expect(named).toEqual([]);
    }
    const own = text({ shadow: OWN }, ARC_THEME).shadow!;
    expect([own.x, own.y, own.blur, own.themed]).toEqual([3, 4, 2, undefined]);
    expect(text({ shadow: PRINT, shadowIsPrint: true }, ARC_THEME)).not.toHaveProperty('print');
    expect(text({}, ARC_THEME).shadow).toBeNull();
  });

  it('stays without one when only the parts of a shadow are set', () => {
    const parts = set(ARC_THEME, ['shadowDistance', 0.2], ['shadowColour', '#12ab34']);
    expect(text({ shadow: OWN }, parts)).toEqual(text({ shadow: OWN }, ARC_THEME));
  });
});

describe('a shadow the theme sets', () => {
  it('is on every text, in place of the style’s own, as shares of the letter height', () => {
    for (const node of [{}, { shadow: OWN }]) {
      const { shadow } = text(node, SHADOW);
      expect(shadow).toMatchObject({ themed: true, blur: 15 });
      // 270 degrees: straight up.
      expect(shadow!.x).toBeCloseTo(0, 9);
      expect(shadow!.y).toBeCloseTo(-10, 9);
      expect(shadow!.colour).toEqual({ kind: 'colour', r: 18, g: 171, b: 52, a: 0.6 });
    }
  });

  it('runs clockwise from the right, 45 degrees to the right and down', () => {
    const at = (angle: number) => {
      const { shadow } = text({}, set(SHADOW, ['shadowAngle', angle]));
      return [shadow!.x, shadow!.y].map((part) => Math.round(part * 100) / 100);
    };
    expect(at(0)).toEqual([10, 0]);
    expect(at(90)).toEqual([0, 10]);
    expect(at(45)).toEqual([7.07, 7.07]);
    expect(at(200)).toEqual([-9.4, -3.42]);
  });

  it('is 8 % away, blurred 15 %, at 45 degrees and black where only the strength is set', () => {
    const { shadow } = text({}, set(ARC_THEME, ['textShadow', 0.5]));
    expect(shadow!.blur).toBeCloseTo(7.5, 9);
    expect(shadow!.x).toBeCloseTo(4 / Math.SQRT2, 9);
    expect(shadow!.y).toBeCloseTo(4 / Math.SQRT2, 9);
    expect(shadow!.colour).toEqual({ kind: 'colour', r: 0, g: 0, b: 0, a: 0.5 });
  });

  it('is never blurred over 32 px', () => {
    expect(text({ size: 200 }, set(SHADOW, ['shadowBlur', 0.4])).shadow!.blur).toBe(32);
  });

  it('takes no room: nothing else of the text changes', () => {
    const node = { maxWidth: 60, shrink: 'both', shadow: OWN, align: 'right' };
    for (const theme of [SHADOW, NONE, set(SHADOW, ['shadowDistance', 0])]) {
      const { shadow: after, ...rest } = text(node, theme);
      const { shadow: before, ...plain } = text(node, ARC_THEME);
      expect(rest).toEqual(plain);
      expect(after).not.toEqual(before);
    }
  });

  it('is on no text of a chip or a seen plate, whose own goes too', () => {
    for (const node of [{ onChip: true }, { plate: { fill: '#ffffff' } }]) {
      for (const theme of [SHADOW, NONE]) {
        expect(text({ shadow: OWN, ...node }, theme).shadow).toBeNull();
      }
    }
    // A plate that cannot be seen is none.
    expect(text({ plate: { fill: '#ffffff00' } }, SHADOW).shadow).not.toBeNull();
  });

  it('at 0 takes every shadow away, of letters with an edge and a glow too', () => {
    const node = { shadow: OWN, outline: { width: 2, colour: '#000000' } };
    expect(text(node, NONE).shadow).toBeNull();
    expect(text({ ...node, glow: { blur: 4, colour: '#ffffff' } }, NONE).shadow).toBeNull();
  });

  it('is not one of a thumbnail', () => {
    expect(text({ shadow: OWN }, SHADOW, 'thumbnail')).toEqual(
      text({ shadow: OWN }, ARC_THEME, 'thumbnail'),
    );
  });
});

describe('a second print written as a shadow', () => {
  const node = { shadow: PRINT, shadowIsPrint: true };

  it('stays as it is over the shadow of the theme, which the letters cast', () => {
    const frame = text(node, SHADOW);
    expect(frame.print).toMatchObject({ x: 4, y: 4, blur: 0 });
    expect(frame.print).not.toHaveProperty('themed');
    expect(frame.shadow).toMatchObject({ themed: true });
  });

  it('stays at a strength of 0, and on a chip', () => {
    for (const [extra, theme] of [
      [{}, NONE],
      [{ onChip: true }, SHADOW],
    ] as const) {
      const frame = text({ ...node, ...extra }, theme);
      expect(frame.shadow).toBeNull();
      expect(frame.print).toMatchObject({ x: 4, y: 4 });
    }
  });

  it('is taken by the validator from version 5 on, as a yes or a no', () => {
    const errors = (formatVersion: number, shadowIsPrint: unknown): string[] => {
      const root = [{ type: 'text', text: 'x', shadow: PRINT, shadowIsPrint }];
      const result = validateStylePack({ ...minimalPack(), formatVersion, root }, ['style.json']);
      return result.ok ? [] : result.errors.map(formatStylePackError);
    };
    expect(errors(5, true)).toEqual([]);
    expect(errors(4, true).join()).toContain('shadowIsPrint');
    expect(errors(5, 'yes please').join()).toContain('shadowIsPrint');
  });
});
