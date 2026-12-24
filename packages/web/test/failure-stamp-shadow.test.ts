// The words of the freeze failure effect take the shadow of the video's theme.
import { DOMAdapter } from 'pixi.js';
import type { Container, Text } from 'pixi.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BUILTIN_STYLES, CLASSIC_THEME, withThemeItem } from '@ord/core';
import type { ComponentTheme } from '@ord/core';
import { outlineFactsOfClip } from '@ord/core/edit';
import type { FailClip } from '@ord/core/edit';
import {
  drawStamp,
  drawStampNote,
  stampPalette,
  stampShadow,
} from '../src/scenes/failure-stamp.ts';

const adapter = DOMAdapter.get();

// A canvas that measures every character as 5 px wide, for the frame round the stamp's word.
beforeAll(() => {
  DOMAdapter.set({
    ...adapter,
    getCanvasRenderingContext2D: () => class {} as unknown as typeof CanvasRenderingContext2D,
    createCanvas: (width = 10, height = 10) => {
      const context = {
        font: '10px sans-serif',
        letterSpacing: '0px',
        measureText: (text: string) => ({
          width: [...text].length * 5,
          actualBoundingBoxAscent: 8,
          actualBoundingBoxDescent: 2,
          fontBoundingBoxAscent: 8,
          fontBoundingBoxDescent: 2,
        }),
        clearRect() {},
        fillText() {},
        getImageData: (_x: number, _y: number, w: number, h: number) => ({
          data: new Uint8ClampedArray(w * h * 4),
        }),
      };
      return { width, height, getContext: () => context } as unknown as HTMLCanvasElement;
    },
  });
});

afterAll(() => {
  DOMAdapter.set(adapter);
});

const set = (theme: ComponentTheme, ...items: [Parameters<typeof withThemeItem>[1], unknown][]) =>
  items.reduce((now, [item, value]) => withThemeItem(now, item, value as number), theme);

const SHADED = set(
  CLASSIC_THEME,
  ['textShadow', 0.6],
  ['shadowDistance', 0.1],
  ['shadowBlur', 0.4],
  ['shadowAngle', 270],
  ['shadowColour', '#12ab34'],
);

const SIZE = { width: 1920, height: 1080 };

/** The frame of a stamp and the texts in it, from the back. */
const inStamp = (stamp: Container): Text[] => stamp.children[0]!.children.slice(1) as Text[];

function words(theme: ComponentTheme) {
  const palette = stampPalette(theme);
  const note = drawStampNote('Failed at 1:00', { width: 600, y: 80 }, palette);
  const under = stampShadow(note, palette);
  return { stamp: inStamp(drawStamp(200, SIZE, palette)), note, under };
}

const drop = (text: Text) => text.style.dropShadow || null;

describe('the shadow of the freeze failure effect', () => {
  it('is cast behind the word of the stamp and the line under it, the word keeping its glow', () => {
    const { stamp, note, under } = words(SHADED);
    const [cast, word] = stamp as [Text, Text];
    expect(cast.text).toBe('FAILED');
    // 10 % of the letters' height, and the blur at its most, not at 40 %.
    expect(drop(cast)).toMatchObject({ color: 0x12ab34, alpha: 1, distance: 20, blur: 32 });
    expect(drop(cast)!.angle).toBeCloseTo((3 * Math.PI) / 2);
    expect(cast.alpha).toBe(0.6);
    expect(cast.style.padding).toBeGreaterThanOrEqual(84);
    expect(drop(word)).toMatchObject({ distance: 0, blur: 30 });
    expect(under!.text).toBe(note.text);
    expect(drop(under!)!.distance).toBeCloseTo(3.8);
    expect(drop(under!)!.blur).toBeCloseTo(15.2);
    expect(under!.alpha).toBe(0.6);
    // The line's own soft shadow is no longer seen.
    expect(drop(note)).toMatchObject({ alpha: 0 });
  });

  it('is cast by the ringed letters, without adding to the ring', () => {
    const { stamp, under } = words(set(SHADED, ['textOutline', 0.08]));
    expect(stamp[0]!.style.stroke).toMatchObject({ width: 32, alpha: 0 });
    expect(under!.style.stroke).toMatchObject({ width: 2 * 0.08 * 38, alpha: 0 });
  });

  it('moves no letters', () => {
    for (const theme of [SHADED, set(SHADED, ['textShadow', 0])]) {
      const plain = words(CLASSIC_THEME);
      const { note } = words(theme);
      expect([note.x, note.y]).toEqual([plain.note.x, plain.note.y]);
      expect(drop(note)!.distance).toBe(drop(plain.note)!.distance);
    }
    const { note, under } = words(SHADED);
    // The shadow's picture is as much bigger as its distance is beyond the note's own 2 px.
    expect(under!.x - note.x).toBeCloseTo((3.8 - 2) * 0.5);
    expect(under!.y - note.y).toBeCloseTo((3.8 - 2) * 0.5);
  });

  it('has the strength the Text shadow row shows, where the theme sets none', () => {
    for (const strength of [0, 0.35, 0.7]) {
      const theme = { ...CLASSIC_THEME, text: { ...CLASSIC_THEME.text, shadow: strength } };
      const { stamp, under, note } = words(theme);
      expect(stamp).toHaveLength(1);
      expect(under).toBeNull();
      const drawn = drop(note)?.alpha ?? 0;
      expect(drawn).toBe(strength);
      const clip = { kind: 'fail', style: 'freeze', theme } as FailClip;
      expect(outlineFactsOfClip(clip, BUILTIN_STYLES).shadow).toBe(drawn);
    }
  });

  it('is none at a strength of 0, and the old soft shadow without the field', () => {
    const none = words(set(SHADED, ['textShadow', 0]));
    expect(none.stamp).toHaveLength(1);
    expect(none.under).toBeNull();
    expect(drop(none.note)).toMatchObject({ alpha: 0 });
    const unset = words(CLASSIC_THEME);
    expect(unset.stamp).toHaveLength(1);
    expect(unset.under).toBeNull();
    expect(drop(unset.note)).toMatchObject({ alpha: 0.35, blur: 8, distance: 2 });
  });
});
