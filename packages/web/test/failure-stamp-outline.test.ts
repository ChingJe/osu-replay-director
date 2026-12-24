// The words of the freeze failure effect carry the outline of the video's theme.
import { DOMAdapter } from 'pixi.js';
import type { Container, Graphics, Text } from 'pixi.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CLASSIC_THEME, withThemeItem } from '@ord/core';
import { drawStamp, drawStampNote, stampPalette } from '../src/scenes/failure-stamp.ts';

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

const OUTLINED = withThemeItem(
  withThemeItem(CLASSIC_THEME, 'textOutline', 0.08),
  'textOutlineColour',
  '#112233',
);

const SIZE = { width: 1920, height: 1080 };

/** The word of a stamp, and the frame round it. */
function parts(stamp: Container): { frame: Graphics; word: Text } {
  const [frame, word] = stamp.children[0]!.children;
  return { frame: frame as Graphics, word: word as Text };
}

describe('the outline of the freeze failure effect', () => {
  it('rings the word of the stamp and the line under it in the theme colour', () => {
    const palette = stampPalette(OUTLINED);
    expect(parts(drawStamp(200, SIZE, palette)).word.style.stroke).toMatchObject({
      color: 0x112233,
      width: 32,
    });
    const note = drawStampNote('Failed at 1:00', { width: 600, y: 0 }, palette);
    expect(note.style.stroke).toMatchObject({ color: 0x112233, width: 2 * 0.08 * 38 });
  });

  it('takes no room in the frame', () => {
    const bounds = (theme: typeof CLASSIC_THEME) =>
      parts(drawStamp(200, SIZE, stampPalette(theme))).frame.getLocalBounds();
    expect(bounds(OUTLINED).width).toBe(bounds(CLASSIC_THEME).width);
  });

  it('leaves the words bare without the field and at a width of 0', () => {
    for (const theme of [CLASSIC_THEME, withThemeItem(CLASSIC_THEME, 'textOutline', 0)]) {
      const { word } = parts(drawStamp(200, SIZE, stampPalette(theme)));
      expect(word.style.stroke).toBeNull();
    }
  });
});

describe('the outline of the freeze failure effect by the colour of the letters', () => {
  const widths = (theme: typeof CLASSIC_THEME) => {
    const palette = stampPalette(theme);
    const word = parts(drawStamp(200, SIZE, palette)).word;
    const note = drawStampNote('Failed at 1:00', { width: 600, y: 0 }, palette);
    return [word, note].map((text) => (text.style.stroke as { width: number } | null)?.width);
  };

  it('takes the stamp’s word as other letters and the line under it as text', () => {
    const others = withThemeItem(OUTLINED, 'textOutline.others', 0.02);
    expect(widths(others)).toEqual([2 * 0.02 * 200, 2 * 0.08 * 38]);
    const text = withThemeItem(OUTLINED, 'textOutline.text', 0.03);
    expect(widths(text)).toEqual([2 * 0.08 * 200, 2 * 0.03 * 38]);
    // The accent and the muted colour are in neither.
    const unused = withThemeItem(
      withThemeItem(OUTLINED, 'textOutline.accent', 0),
      'textOutline.muted',
      0,
    );
    expect(widths(unused)).toEqual(widths(OUTLINED));
  });
});
