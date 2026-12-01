/**
 * The width a style pack's text is laid out with (`TextFrame.textWidth`, what `layout: row` adds
 * up) is the width PixiJS draws it with, which counts the distance of the text's shadow. The
 * canvas here is a stand-in whose glyph widths depend on the font and its size, so the test is
 * about how the measurer asks Pixi, whatever the real fonts measure.
 */
import { DOMAdapter } from 'pixi.js';
import type { Text } from 'pixi.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CLASSIC_THEME } from '@ord/core';
import type { TextFrame } from '@ord/core';
import { lineBlock } from '../../core/src/style-packs/run/text-lines.ts';
import { PackView } from '../src/render/pack/pack-view.ts';
import { PackTextMeasurer } from '../src/render/pack/pack-text.ts';
import type { PackResources } from '../src/render/pack/pack-resources.ts';

const adapter = DOMAdapter.get();

/** The `font` and the text of every call of the stand-in's `measureText`, to see what is asked. */
const MEASURED: { font: string; text: string }[] = [];

/** A context that measures a text as 0.4 to 0.7 of its font size per character, by the family. */
function standInContext() {
  const context: Record<string, unknown> = {
    font: '',
    letterSpacing: '0px',
    textBaseline: 'alphabetic',
    fillStyle: '',
    measureText(text: string) {
      const font = String(context.font);
      MEASURED.push({ font, text });
      const size = Number(/(\d+(?:\.\d+)?)px/.exec(font)?.[1] ?? 10);
      const family = [...font].reduce((sum, char) => sum + char.charCodeAt(0), 0) % 4;
      const width = [...text].length * size * (0.4 + family * 0.1);
      return {
        width,
        // A capital is 0.7 of the size, the tall glyphs the measurer's own string has 0.8; the
        // ink starts 0.05 of the size in from the origin and ends 0.1 of it short of the advance.
        actualBoundingBoxAscent: text === 'H' ? size * 0.7 : size * 0.8,
        actualBoundingBoxLeft: -size * 0.05,
        actualBoundingBoxRight: width - size * 0.1,
        actualBoundingBoxDescent: size * 0.2,
        fontBoundingBoxAscent: size * 0.8,
        fontBoundingBoxDescent: size * 0.2,
      };
    },
    clearRect() {},
    fillRect() {},
    fillText() {},
    getImageData: (_x: number, _y: number, w: number, h: number) => ({
      data: new Uint8ClampedArray(w * h * 4),
    }),
  };
  return context;
}

beforeAll(() => {
  DOMAdapter.set({
    ...adapter,
    getCanvasRenderingContext2D: () => class {} as unknown as typeof CanvasRenderingContext2D,
    createCanvas: (width = 10, height = 10) =>
      ({ width, height, getContext: () => standInContext() }) as unknown as HTMLCanvasElement,
  });
});

afterAll(() => {
  DOMAdapter.set(adapter);
});

const RESOURCES = { fonts: new Map() } as unknown as PackResources;

const SHADOWS = [
  null,
  { x: 0, y: 2, blur: 6, colour: { kind: 'colour', r: 0, g: 0, b: 0, a: 0.7 } },
  { x: 0, y: 1, blur: 4, colour: { kind: 'colour', r: 0, g: 0, b: 0, a: 0.5 } },
  { x: 3, y: 4, blur: 0, colour: { kind: 'colour', r: 0, g: 0, b: 0, a: 1 } },
] as const;

function frame(change: Partial<TextFrame>): TextFrame {
  return {
    type: 'text',
    id: null,
    x: 0,
    y: 0,
    width: 0,
    height: 0,
    originX: 0,
    originY: 0,
    rotation: 0,
    scaleX: 1,
    scaleY: 1,
    opacity: 1,
    blend: 'normal',
    text: '',
    font: 'body',
    size: 16,
    weight: 400,
    letterSpacing: 0,
    colour: { kind: 'colour', r: 255, g: 255, b: 255, a: 1 },
    align: 'left',
    valign: 'top',
    uppercase: false,
    tabular: false,
    wrap: false,
    lines: [],
    shadow: null,
    textWidth: 0,
    ascent: 0,
    descent: 0,
    shrink: 1,
    tint: null,
    ...change,
  };
}

describe('the width the measurer gives a pack text', () => {
  const measurer = new PackTextMeasurer(CLASSIC_THEME, RESOURCES);
  const fonts = ['body', 'numbers', 'display', 'inter'];
  const sizes = [11, 13, 15, 16, 22, 28, 32, 40];

  for (const font of fonts) {
    for (const size of sizes) {
      it(`is the width Pixi draws, in ${font} at ${size} px, with and without a shadow`, () => {
        for (const shadow of SHADOWS) {
          for (const text of ['#1,234', 'S', 'Stars', '98.76%']) {
            const letterSpacing = size * 0.04;
            const measured = measurer.measure({
              text,
              font,
              size,
              weight: 600,
              letterSpacing,
              tabular: false,
              shadowDistance: shadow === null ? 0 : Math.hypot(shadow.x, shadow.y),
            });
            const view = new PackView();
            view.update([frame({ text, font, size, weight: 600, letterSpacing, shadow })], {
              measurer,
              picture: () => null,
              resolution: 1,
            });
            const drawn = view.display.children[0]!.children[0] as Text;
            expect(measured.width).toBeCloseTo(drawn.width, 9);
            view.destroy();
          }
        }
      });
    }
  }

  it('is the width Pixi draws an italic text with, and the text is drawn in italic', () => {
    const view = new PackView();
    const context = { measurer, picture: () => null, resolution: 1 };
    for (const italic of [true, false]) {
      const base = { text: 'Rank 12', font: 'display', size: 20, weight: 500, letterSpacing: 0 };
      const measured = measurer.measure({
        ...base,
        ...(italic ? { italic } : {}),
        tabular: false,
        shadowDistance: 0,
      });
      view.update([frame({ ...base, ...(italic ? { italic } : {}) })], context);
      const drawn = view.display.children[0]!.children[0] as Text;
      expect(drawn.style.fontStyle).toBe(italic ? 'italic' : 'normal');
      expect(measured.width).toBeCloseTo(drawn.width, 9);
    }
    // The stand-in measures by the font string, so italic and upright differ.
    const upright = { text: 'Rank 12', font: 'display', size: 20, weight: 500, letterSpacing: 0 };
    const slanted = measurer.measure({
      ...upright,
      italic: true,
      tabular: false,
      shadowDistance: 0,
    });
    expect(slanted.width).not.toBe(
      measurer.measure({ ...upright, tabular: false, shadowDistance: 0 }).width,
    );
    view.destroy();
  });

  it('puts the lines the line height apart, in sizes of the font, as drawn', () => {
    const base = {
      text: 'one two three four',
      font: 'body',
      size: 20,
      weight: 400,
      letterSpacing: 0,
      tabular: false,
      shadowDistance: 0,
      wrapWidth: 90,
    };
    const spaced = measurer.measure({ ...base, lineHeight: 1.5 });
    expect(spaced.lineHeight).toBe(30);
    const plain = measurer.measure(base);
    expect(plain.lineHeight).not.toBe(30);
    expect(spaced.lines).toEqual(plain.lines);
    const view = new PackView();
    view.update([frame({ text: base.text, size: 20, wrap: true, width: 90, lineHeight: 1.5 })], {
      measurer,
      picture: () => null,
      resolution: 1,
    });
    const drawn = view.display.children[0]!.children[0] as Text;
    expect(drawn.style.lineHeight).toBe(30);
    expect(drawn.height).toBeCloseTo(spaced.lineHeight * spaced.lines.length, 6);
    view.destroy();
  });

  it('is as high as Pixi draws the lines, whether the line height is below the font’s or above it', () => {
    const base = {
      text: 'one two three four',
      font: 'body',
      size: 20,
      weight: 400,
      letterSpacing: 0,
      tabular: false,
      shadowDistance: 0,
      wrapWidth: 90,
    };
    const view = new PackView();
    for (const lineHeight of [0.8, 1, 1.12, 1.5]) {
      const measured = measurer.measure({ ...base, lineHeight });
      const font = measured.ascent + measured.descent;
      const spacing = lineHeight * base.size;
      const count = measured.lines.length;
      expect(count).toBeGreaterThan(1);
      // One line at least as high as the font, then the other lines a line height each.
      const expected = Math.max(spacing, font) + (count - 1) * spacing;
      expect(lineBlock({ ...measured, lineHeight: spacing })).toBeCloseTo(expected, 6);
      view.update([frame({ text: base.text, size: 20, wrap: true, width: 90, lineHeight })], {
        measurer,
        picture: () => null,
        resolution: 1,
      });
      const drawn = view.display.children[0]!.children[0] as Text;
      expect(drawn.height).toBeCloseTo(expected, 6);
    }
    view.destroy();
  });

  it('puts the first baseline on the bottom edge of the box with a line height above the font’s', () => {
    const base = {
      text: 'one two three four',
      font: 'body',
      size: 20,
      weight: 400,
      letterSpacing: 0,
      tabular: false,
      shadowDistance: 0,
      wrapWidth: 90,
    };
    const view = new PackView();
    for (const lineHeight of [0.8, 1.5]) {
      const measured = measurer.measure({ ...base, lineHeight });
      view.update(
        [
          frame({
            text: base.text,
            size: 20,
            wrap: true,
            width: 90,
            height: 100,
            valign: 'baseline',
            lineHeight,
            ascent: measured.ascent,
            descent: measured.descent,
          }),
        ],
        { measurer, picture: () => null, resolution: 1 },
      );
      const drawn = view.display.children[0]!.children[0] as Text;
      const shift = Math.max(0, (lineHeight * 20 - measured.ascent - measured.descent) / 2);
      // Where Pixi puts the first baseline: the top of the text, the line's shift and the ascent.
      expect(drawn.y + shift + measured.ascent).toBeCloseTo(100, 6);
    }
    view.destroy();
  });

  it('is longer by the shadow’s distance than the same text without one', () => {
    const base = { text: 'Score', font: 'body', size: 20, weight: 400, letterSpacing: 0 };
    const plain = measurer.measure({ ...base, tabular: false, shadowDistance: 0 });
    const shadowed = measurer.measure({ ...base, tabular: false, shadowDistance: 2 });
    expect(shadowed.width - plain.width).toBeCloseTo(2, 9);
    expect(shadowed.ascent).toBe(plain.ascent);
  });

  it('finds the height of a capital and the room the ink leaves at either end of the text', () => {
    const base = { font: 'body', size: 20, weight: 400, letterSpacing: 0, tabular: false };
    const measured = measurer.measure({ ...base, text: 'Score', shadowDistance: 0 });
    // A capital (the stand-in's `H`) is 0.7 of the size, not the 0.8 the ascent is.
    expect(measured.capHeight).toBeCloseTo(14, 9);
    expect(measured.ascent).toBeCloseTo(16, 9);
    expect(measured.leftBearing).toBeCloseTo(1, 9);
    expect(measured.rightBearing).toBeCloseTo(2, 9);
    // Text that breaks into lines is set by the font's box: no bearings.
    const wrapped = measurer.measure({
      ...base,
      text: 'Score board',
      shadowDistance: 0,
      wrapWidth: 60,
    });
    expect(wrapped).toMatchObject({ leftBearing: 0, rightBearing: 0 });
    expect(wrapped.capHeight).toBeCloseTo(14, 9);
    expect(measurer.measure({ ...base, text: '', shadowDistance: 0 })).toMatchObject({
      leftBearing: 0,
      rightBearing: 0,
    });
  });

  it('leaves the spaces at the ends of a text out of the ink, and counts their width', () => {
    const base = { font: 'body', size: 20, weight: 400, letterSpacing: 0, tabular: false };
    const measured = (text: string) => measurer.measure({ ...base, text, shadowDistance: 0 });
    const plain = measured('AB');
    const space = measured(' ').width;
    // The stand-in draws every glyph 0.05 of the size in and 0.1 of it short of its advance.
    expect(measured('  AB').leftBearing).toBeCloseTo(plain.leftBearing + 2 * space, 9);
    expect(measured('  AB').rightBearing).toBeCloseTo(plain.rightBearing, 9);
    expect(measured('AB   ').leftBearing).toBeCloseTo(plain.leftBearing, 9);
    expect(measured('AB   ').rightBearing).toBeCloseTo(plain.rightBearing + 3 * space, 9);
    expect(measured(' \u00a0A\t').leftBearing).toBeGreaterThan(plain.leftBearing);
    // Spaces alone have no ink to centre.
    expect(measured('   ')).toMatchObject({ leftBearing: 0, rightBearing: 0 });
  });

  it('measures a capital again after the styles it kept started over, not before', () => {
    const base = { font: 'body', weight: 400, letterSpacing: 0, tabular: false, shadowDistance: 0 };
    const own = new PackTextMeasurer(CLASSIC_THEME, RESOURCES);
    MEASURED.length = 0;
    // Animated sizes make a style (and a font) of each; more than the measurer keeps of them.
    for (let size = 1; size <= 300; size++) own.measure({ ...base, size, text: 'A' });
    const first = MEASURED.find((call) => call.text === 'H')!.font;
    const capitals = () => MEASURED.filter((call) => call.text === 'H' && call.font === first);
    expect(capitals()).toHaveLength(1);
    own.measure({ ...base, size: 1, text: 'B' });
    expect(capitals()).toHaveLength(2);
  });
});
