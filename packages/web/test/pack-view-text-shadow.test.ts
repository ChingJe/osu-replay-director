/**
 * How the theme's shadow of a pack's text is drawn: in the glyphs' own picture where they are
 * plain, and in a picture of its own behind everything where an edge, a tint, a gradient, a glow
 * or a second print would spoil it. That the pixels are right is checked on a real renderer.
 */
import { DOMAdapter, TextStyle } from 'pixi.js';
import type { Text } from 'pixi.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { TextFrame } from '@ord/core';
import { PackView } from '../src/render/pack/pack-view.ts';
import type { PackTextMeasurer } from '../src/render/pack/pack-text.ts';

const adapter = DOMAdapter.get();

// A canvas that measures every character as 5 px wide at a font size of 10, for the gradient's
// measuring of the text it fills.
beforeAll(() => {
  DOMAdapter.set({
    ...adapter,
    getCanvasRenderingContext2D: () => class {} as unknown as typeof CanvasRenderingContext2D,
    createCanvas: (width = 10, height = 10) => {
      const context: Record<string, unknown> = {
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
        createLinearGradient: () => ({ addColorStop() {} }),
        createRadialGradient: () => ({ addColorStop() {} }),
        translate() {},
        rotate() {},
        scale() {},
        fillRect() {},
        fillText() {},
        // What the picture of a plate with rounded corners is drawn with.
        setTransform() {},
        beginPath() {},
        roundRect() {},
        fill() {},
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

const MEASURER = {
  style: () => new TextStyle({ fontSize: 10 }),
} as unknown as PackTextMeasurer;
const CONTEXT = { measurer: MEASURER, picture: () => null, resolution: 1 };

const WHITE = { kind: 'colour', r: 255, g: 255, b: 255, a: 1 } as const;
const RED = { kind: 'colour', r: 255, g: 0, b: 0, a: 1 } as const;
const BLUE = { kind: 'colour', r: 0, g: 0, b: 255, a: 0.5 } as const;
const SHADOW = {
  x: 0,
  y: 2,
  blur: 6,
  colour: { kind: 'colour', r: 0, g: 0, b: 0, a: 0.7 },
} as const;

function textFrame(change: Partial<TextFrame> = {}): TextFrame {
  return {
    type: 'text',
    id: null,
    x: 100,
    y: 50,
    width: 40,
    height: 20,
    originX: 0,
    originY: 0,
    rotation: 0,
    scaleX: 1,
    scaleY: 1,
    opacity: 1,
    blend: 'normal',
    text: 'abcd',
    font: 'body',
    size: 10,
    weight: 400,
    letterSpacing: 0,
    colour: WHITE,
    align: 'left',
    valign: 'top',
    uppercase: false,
    tabular: false,
    wrap: false,
    lines: [],
    shadow: null,
    textWidth: 20,
    ascent: 8,
    descent: 2,
    shrink: 1,
    tint: null,
    ...change,
  };
}

/** The texts a node is drawn with, from the back. */
function layersOf(node: TextFrame): Text[] {
  const view = new PackView();
  view.update([node], CONTEXT);
  return view.display.children[0]!.children as Text[];
}

const CAST = {
  x: -6,
  y: -8,
  blur: 5,
  colour: { kind: 'colour', r: 18, g: 171, b: 52, a: 0.6 },
  themed: true,
} as const;
const PRINT = { x: 4, y: 4, blur: 0, colour: { ...BLUE, a: 1 } } as const;

const alphaOfFill = (text: Text): number => (text.style.fill as unknown as { alpha: number }).alpha;

describe('the theme’s shadow of plain glyphs', () => {
  it('is drawn with them, with room on every side for where it goes', () => {
    const layers = layersOf(textFrame({ shadow: CAST }));
    expect(layers).toHaveLength(1);
    expect(layers[0]!.style.dropShadow).toMatchObject({
      color: 0x12ab34,
      alpha: 0.6,
      blur: 5,
      distance: 10,
    });
    // Up and to the left by the distance, and the blur twice over beyond that.
    expect(layers[0]!.style.padding).toBe(20);
  });

  it('leaves the glyphs where a text without a shadow has them', () => {
    for (const place of [
      {},
      { align: 'center', valign: 'middle' },
      { align: 'right', valign: 'bottom' },
    ] as const) {
      const bare = layersOf(textFrame(place))[0]!;
      const [shaded] = layersOf(textFrame({ ...place, shadow: CAST })) as [Text];
      // PixiJS counts the distance in the picture's size, of which the anchor is a share.
      expect(shaded.position.x).toBe(bare.position.x + 10 * shaded.anchor.x);
      expect(shaded.position.y).toBe(bare.position.y + 10 * shaded.anchor.y);
    }
  });
});

describe('the theme’s shadow of glyphs with an edge', () => {
  const edged = (joined: boolean, change: Partial<TextFrame> = {}): TextFrame =>
    textFrame({
      shadow: CAST,
      outline: { width: 3, colour: RED, ...(joined ? { joined: true as const } : {}) },
      ...change,
    });

  it('is a picture of its own behind them, cast once from the edge and the fill', () => {
    for (const joined of [true, false]) {
      const layers = layersOf(edged(joined, { colour: { ...WHITE, a: 0.5 } }));
      const cast = layers[0]!;
      expect(cast.style.dropShadow).toMatchObject({ alpha: 1, blur: 5, distance: 10 });
      expect(cast.style.stroke).toMatchObject({ width: 6, alpha: 0, join: 'round' });
      expect(alphaOfFill(cast)).toBe(0);
      expect(cast.alpha).toBeCloseTo(0.3);
      for (const above of layers.slice(1)) expect(above.style.dropShadow).toBeFalsy();
      // The edge is drawn as it was: with the glyphs, or in a layer under them.
      expect(layers).toHaveLength(joined ? 2 : 3);
    }
  });

  it('keeps its glyphs on the glyphs, whatever the alignment', () => {
    for (const place of [{}, { align: 'right', valign: 'bottom' }] as const) {
      const [cast, glyphs] = layersOf(edged(true, place)) as [Text, Text];
      expect(cast.position.x).toBe(glyphs.position.x + 10 * cast.anchor.x);
      expect(cast.position.y).toBe(glyphs.position.y + 10 * cast.anchor.y);
    }
  });
});

describe('the theme’s shadow of glyphs with an effect of the style’s', () => {
  it('is apart from a tint, which does not colour it', () => {
    const [cast, glyphs] = layersOf(textFrame({ shadow: CAST, tint: { ...RED, a: 0.5 } })) as [
      Text,
      Text,
    ];
    expect(cast.tint).toBe(0xffffff);
    expect(glyphs.tint).toBe(0xff0000);
    expect(glyphs.style.dropShadow).toBeFalsy();
    expect(cast.alpha).toBeCloseTo(0.3);
  });

  it('is behind a glow, which stays', () => {
    const layers = layersOf(
      textFrame({ shadow: CAST, glow: { blur: 8, colour: RED, strength: 1 } }),
    );
    expect(
      layers.map((layer) => (layer.style.dropShadow ? layer.style.dropShadow.blur : null)),
    ).toEqual([5, 8, null]);
  });

  it('is behind a second print, which is drawn as it was and casts none', () => {
    const [cast, glyphs] = layersOf(textFrame({ shadow: CAST, print: PRINT })) as [Text, Text];
    expect(cast.style.dropShadow).toMatchObject({ color: 0x12ab34 });
    expect(cast.style.stroke).toBeFalsy();
    expect(glyphs.style.dropShadow).toMatchObject({
      color: 0x0000ff,
      blur: 0,
      distance: Math.hypot(4, 4),
    });
    const without = layersOf(textFrame({ shadow: null, print: PRINT }));
    expect(without).toHaveLength(1);
    expect(without[0]!.style.dropShadow).toMatchObject({ color: 0x0000ff });
  });

  it('goes when the frame has none any more', () => {
    const view = new PackView();
    const node = textFrame({ shadow: CAST, outline: { width: 3, colour: RED, joined: true } });
    view.update([node], CONTEXT);
    const holder = view.display.children[0]!;
    expect(holder.children).toHaveLength(2);
    view.update([{ ...node, shadow: null }], CONTEXT);
    expect(holder.children).toHaveLength(1);
    expect((holder.children[0] as Text).style.dropShadow).toBeFalsy();
    view.destroy();
  });
});
