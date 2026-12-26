/**
 * The effects of a pack's text on the screen: the layers a shadow, a glow and an outline are
 * drawn in (from the back: shadow, one layer per strength of the glow, outline, then the glyphs),
 * that no layer moves the glyphs, and the gradient that fills them. That the pixels are right is
 * checked on a real renderer (`style-pack-effects.e2e.ts`); this is about what is asked of PixiJS.
 */
import { DOMAdapter, FillGradient, TextStyle } from 'pixi.js';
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

describe('a text without a glow or an outline', () => {
  it('is one text, which draws its own shadow', () => {
    const layers = layersOf(textFrame({ shadow: SHADOW }));
    expect(layers).toHaveLength(1);
    expect(layers[0]!.style.dropShadow).toMatchObject({ blur: 6, distance: 2 });
  });
});

describe('the layers of a text with a glow and an outline', () => {
  /** The node with a shadow, a glow and an outline, `change`d and `without` some of them. */
  const node = (
    change: Partial<TextFrame> = {},
    without: readonly ('glow' | 'outline')[] = [],
  ): TextFrame => {
    const frame = textFrame({
      shadow: SHADOW,
      glow: { blur: 8, colour: RED, strength: 2 },
      outline: { width: 3, colour: BLUE },
      ...change,
    });
    for (const key of without) delete (frame as { glow?: unknown; outline?: unknown })[key];
    return frame;
  };

  it('are, from the back, the shadow, a layer for each strength of the glow, the outline, the glyphs', () => {
    const layers = layersOf(node());
    expect(layers).toHaveLength(5);
    const [shadow, glowOne, glowTwo, outline, glyphs] = layers as [Text, Text, Text, Text, Text];
    expect(shadow.style.dropShadow).toMatchObject({ blur: 6, distance: 2 });
    for (const glow of [glowOne, glowTwo]) {
      // A glow is a shadow that does not move, as blurred as the glow says.
      expect(glow.style.dropShadow).toMatchObject({ blur: 8, distance: 0, color: 0xff0000 });
      expect(glow.style.stroke).toBeFalsy();
    }
    // The outline is a stroke twice as wide as the outline (it is centred on the glyphs' edge,
    // so that the outline is as wide outside them as it says), joined round, in its own colour.
    expect(outline.style.stroke).toMatchObject({ width: 6, color: 0x0000ff, join: 'round' });
    expect(outline.style.dropShadow).toBeFalsy();
    // The glyphs are drawn over all of them, and do not carry the shadow any more.
    expect(glyphs.style.dropShadow).toBeFalsy();
    expect(glyphs.style.stroke).toBeFalsy();
    for (const layer of layers) expect(layer.text).toBe('abcd');
  });

  it('are as many glow layers as the strength, and none for a layer that is not asked for', () => {
    expect(layersOf(node({ glow: { blur: 8, colour: RED, strength: 3 } }))).toHaveLength(6);
    expect(layersOf(node({ glow: { blur: 8, colour: RED, strength: 1 } }))).toHaveLength(4);
    expect(layersOf(node({}, ['outline']))).toHaveLength(4);
    expect(layersOf(node({}, ['glow']))).toHaveLength(3);
    expect(layersOf(node({ shadow: null }))).toHaveLength(4);
    expect(layersOf(node({ shadow: null }, ['outline']))).toHaveLength(3);
  });

  it('draw the outline in its own opacity, and the glow and shadow as the glyphs are', () => {
    const layers = layersOf(node({ colour: { ...WHITE, a: 0.8 }, tint: { ...RED, a: 0.5 } }));
    const [shadow, glow, , outline, glyphs] = layers as [Text, Text, Text, Text, Text];
    expect(glyphs.alpha).toBeCloseTo(0.4);
    expect(shadow.alpha).toBeCloseTo(0.4);
    expect(glow.alpha).toBeCloseTo(0.4);
    expect(outline.alpha).toBeCloseTo(0.5);
    expect(outline.tint).toBe(0xffffff);
    expect(glyphs.tint).toBe(0xff0000);
    // The tint multiplies the glow and the shadow as it does the glyphs.
    expect(glow.tint).toBe(0xff0000);
    expect(shadow.tint).toBe(0xff0000);
  });

  it('draw no glyphs of their own in the shadow and glow, so a translucent text does not show them through', () => {
    const layers = layersOf(node({ colour: { ...WHITE, a: 0.5 } }));
    const [shadow, glowOne, glowTwo, outline, glyphs] = layers as [Text, Text, Text, Text, Text];
    for (const layer of [shadow, glowOne, glowTwo]) {
      expect((layer.style.fill as unknown as { alpha: number }).alpha).toBe(0);
    }
    expect(outline.style.fill).toBe(0x0000ff);
    expect(glyphs.style.fill).toBe(0xffffff);
  });

  it('keep room round the glyphs for the glow to fade out in', () => {
    const layers = layersOf(node());
    expect(layers[1]!.style.padding).toBeGreaterThanOrEqual(8);
    expect(
      layersOf(node({ glow: { blur: 64, colour: RED, strength: 1 } }))[1]!.style.padding,
    ).toBeGreaterThanOrEqual(64);
  });

  it('keep the glyphs where they were: the glow and the shadow add no offset', () => {
    const alone = layersOf(textFrame({ align: 'center', valign: 'middle' }))[0]!;
    const layers = layersOf(node({ align: 'center', valign: 'middle', shadow: null }, ['outline']));
    for (const layer of layers) {
      expect([layer.position.x, layer.position.y]).toEqual([alone.position.x, alone.position.y]);
      expect([layer.anchor.x, layer.anchor.y]).toEqual([alone.anchor.x, alone.anchor.y]);
    }
  });

  it('place the outline so that its stroke’s half width is outside the glyphs on every side', () => {
    // The stroke widens the picture by its width and starts half of it in: left-aligned and at
    // the top, the picture is moved up and left by half the stroke to keep the glyphs in place.
    const [outline, glyphs] = layersOf(node({ shadow: null }, ['glow'])) as [Text, Text];
    expect(outline.position.x - glyphs.position.x).toBe(-3);
    expect(outline.position.y - glyphs.position.y).toBe(-3);
    // Centred, the picture grows evenly both sides: the glyphs stay under the same anchor.
    const centred = layersOf(
      node({ shadow: null, align: 'center', valign: 'middle' }, ['glow']),
    ) as [Text, Text];
    expect(centred[0].position.x - centred[1].position.x).toBe(0);
    expect(centred[0].position.y - centred[1].position.y).toBe(0);
    // At the right and the bottom the picture grows to the left and up by the whole stroke.
    const far = layersOf(node({ shadow: null, align: 'right', valign: 'bottom' }, ['glow'])) as [
      Text,
      Text,
    ];
    expect(far[0].position.x - far[1].position.x).toBe(3);
    expect(far[0].position.y - far[1].position.y).toBe(3);
  });

  it('keep room under the last of lines higher than the font, moving nothing', () => {
    const lines = {
      wrap: true,
      size: 40,
      ascent: 38,
      descent: 10,
      lineHeight: 1.4,
    };
    const glyphsOf = (change: Partial<TextFrame>) => layersOf(textFrame(change)).at(-1)!;
    const bare = glyphsOf(lines);
    for (const joined of [true, false]) {
      const passes = layersOf(
        textFrame({
          ...lines,
          outline: { width: 3.2, colour: RED, ...(joined ? { joined } : {}) },
        }),
      );
      const ringed = passes.at(joined ? -1 : 0)!;
      // Below the last baseline's line: half the line's spare height, then the whole stroke.
      const reach = (1.4 * 40 - 48) / 2 + 48 + 2 * 3.2;
      expect(reach - 1.4 * 40).toBeGreaterThan(0);
      expect(ringed.style.padding).toBeGreaterThanOrEqual(reach - 1.4 * 40);
      expect(passes.at(-1)!.position.y).toBe(joined ? bare.position.y - 3.2 : bare.position.y);
    }
    expect(bare.style.padding).toBe(0);
  });

  it('place the outline of lines that are higher than the font and the stroke without making room for it', () => {
    // A line height of two sizes (20 px) is higher than the font (10) and the stroke (6) together:
    // the picture is no higher for the stroke, so only the half stroke is moved.
    const tall = layersOf(
      node({ shadow: null, align: 'right', valign: 'bottom', lineHeight: 2 }, ['glow']),
    ) as [Text, Text];
    expect(tall[0].position.y - tall[1].position.y).toBe(-3);
    // A line height between them grows the picture by what the stroke takes above it.
    const between = layersOf(
      node({ shadow: null, align: 'right', valign: 'bottom', lineHeight: 1.3 }, ['glow']),
    ) as [Text, Text];
    // 16 (the font and the stroke) less the 13 of the lines is 3, which the bottom edge takes
    // back: the half stroke moves it up 3 and the picture's growth down 3.
    expect(between[0].position.y - between[1].position.y).toBeCloseTo(0, 9);
  });

  it('keep the glyphs on the baseline, the stroke’s half width above where the picture starts', () => {
    const [outline, glyphs] = layersOf(node({ shadow: null, valign: 'baseline' }, ['glow'])) as [
      Text,
      Text,
    ];
    expect(outline.position.y - glyphs.position.y).toBe(-3);
    expect(outline.position.x - glyphs.position.x).toBe(-3);
  });

  it('are made again for a node that has fewer, and let go of when the effects go', () => {
    const view = new PackView();
    view.update([node()], CONTEXT);
    const holder = view.display.children[0]!;
    expect(holder.children).toHaveLength(5);
    view.update([node({}, ['glow', 'outline'])], CONTEXT);
    expect(holder.children).toHaveLength(1);
    expect((holder.children[0] as Text).style.dropShadow).toMatchObject({ distance: 2 });
    view.update([node()], CONTEXT);
    expect(holder.children).toHaveLength(5);
    view.destroy();
  });

  it('are drawn again only when they change', () => {
    const view = new PackView();
    view.update([node()], CONTEXT);
    const holder = view.display.children[0]!;
    const before = holder.children.map((child) => (child as Text).style.dropShadow);
    const outline = (holder.children[3] as Text).style.stroke;
    view.update([node()], CONTEXT);
    expect(holder.children.map((child) => (child as Text).style.dropShadow)).toEqual(before);
    expect((holder.children[3] as Text).style.stroke).toBe(outline);
    view.destroy();
  });

  it('go under the plate’s glyphs, over the plate', () => {
    const plate = {
      x: -4,
      y: -2,
      width: 28,
      height: 14,
      radius: 3,
      fill: WHITE,
      stroke: null,
    };
    const holder = new PackView();
    holder.update([node({ plate })], CONTEXT);
    const children = holder.display.children[0]!.children;
    expect(children).toHaveLength(6);
    expect('anchor' in children[0]!).toBe(false);
    expect(children.slice(1).every((child) => 'anchor' in child)).toBe(true);
  });
});

describe('an outline that is joined with the glyphs', () => {
  const node = (change: Partial<TextFrame> = {}): TextFrame =>
    textFrame({ shadow: SHADOW, outline: { width: 3, colour: BLUE, joined: true }, ...change });

  it('is one text with a stroke and its own shadow, which the outlined letters cast', () => {
    const layers = layersOf(node({ colour: { ...RED, a: 0.5 } }));
    expect(layers).toHaveLength(1);
    const [text] = layers as [Text];
    expect(text.style.stroke).toMatchObject({ width: 6, color: 0x0000ff, join: 'round' });
    expect(text.style.fill).toBe(0xff0000);
    expect(text.style.dropShadow).toMatchObject({ blur: 6, distance: 2 });
    // The whole picture fades, the outline with the glyphs.
    expect(text.alpha).toBe(0.5);
  });

  it('leaves the glyphs where they are without it', () => {
    for (const align of ['left', 'center', 'right'] as const) {
      const [outlined] = layersOf(node({ align })) as [Text];
      const [plain] = layersOf(textFrame({ align, shadow: SHADOW })) as [Text];
      // The picture is 6 wider and higher: its corner is moved by 3 where it hangs from the left.
      const share = align === 'left' ? 0 : align === 'center' ? 0.5 : 1;
      expect(outlined.position.x - plain.position.x).toBeCloseTo(6 * share - 3, 9);
      expect(outlined.position.y - plain.position.y).toBe(-3);
    }
  });

  it('is taken off the text again when the node has none', () => {
    const view = new PackView();
    view.update([node()], CONTEXT);
    const holder = view.display.children[0]!;
    view.update([textFrame({ shadow: SHADOW })], CONTEXT);
    expect(holder.children).toHaveLength(1);
    expect((holder.children[0] as Text).style.stroke).toBeFalsy();
    // And off the glyphs where the node comes to need layers.
    view.update([node()], CONTEXT);
    view.update([node({ outline: { width: 3, colour: BLUE } })], CONTEXT);
    expect(holder.children).toHaveLength(3);
    expect((holder.children.at(-1) as Text).style.stroke).toBeFalsy();
    view.destroy();
  });
});

describe('the gradient colour of a text', () => {
  const box = { x: 0, y: 0, width: 20, height: 10 };
  const linear = {
    kind: 'gradient',
    angle: 90,
    stops: [
      { colour: WHITE, at: null },
      { colour: RED, at: null },
    ],
  } as const;
  const radial = {
    kind: 'gradient',
    radial: true,
    stops: [
      { colour: WHITE, at: null },
      { colour: RED, at: 1.2 },
    ],
  } as const;

  it('fills the glyphs with a gradient in the coordinates of the text’s own picture', () => {
    const [glyphs] = layersOf(textFrame({ gradient: linear, colourBox: box }));
    const fill = glyphs!.style.fill as unknown as FillGradient;
    expect(fill).toBeInstanceOf(FillGradient);
    expect(fill.type).toBe('linear');
    expect(fill.textureSpace).toBe('global');
    // Left to right over the 20 px of the text, from the corner of the picture: the line is
    // horizontal, through the middle of the box's 10 px height.
    expect(fill.start.x).toBeCloseTo(0, 5);
    expect(fill.end.x).toBeCloseTo(20, 5);
    expect(fill.start.y).toBeCloseTo(fill.end.y, 5);
    expect(fill.colorStops.map((stop) => stop.offset)).toEqual([0, 1]);
  });

  it('runs down for 180 degrees and up for 0', () => {
    const turned = (angle: number) =>
      layersOf(textFrame({ gradient: { ...linear, angle }, colourBox: box }))[0]!.style
        .fill as unknown as FillGradient;
    const down = turned(180);
    expect(down.end.y).toBeGreaterThan(down.start.y);
    expect(down.end.x).toBeCloseTo(down.start.x, 5);
    const up = turned(0);
    expect(up.end.y).toBeLessThan(up.start.y);
  });

  it('is laid from the corner of the picture of a text that hangs from its middle', () => {
    // Centred in a box 40 wide, the 20 px text hangs 10 px each side of the anchor; the box the
    // gradient is spread over is the text's own, from 10 to 30.
    const [glyphs] = layersOf(
      textFrame({
        gradient: linear,
        colourBox: { x: 10, y: 0, width: 20, height: 10 },
        align: 'center',
      }),
    );
    const fill = glyphs!.style.fill as unknown as FillGradient;
    expect(fill.start.x).toBeCloseTo(0, 5);
    expect(fill.end.x).toBeCloseTo(20, 5);
  });

  it('follows the box it is spread over, wherever the text is aligned', () => {
    const left = layersOf(textFrame({ gradient: linear, colourBox: box }))[0]!;
    const right = layersOf(
      textFrame({
        gradient: linear,
        colourBox: { ...box, x: 20 },
        align: 'right',
        width: 40,
      }),
    )[0]!;
    const span = (text: Text): number => {
      const fill = text.style.fill as unknown as FillGradient;
      return fill.end.x - fill.start.x;
    };
    expect(span(left)).toBeCloseTo(20, 5);
    expect(span(right)).toBeCloseTo(20, 5);
  });

  it('is a round fill centred on the box, as far as the box’s farthest corner and beyond for a stop past 100 %', () => {
    const [glyphs] = layersOf(textFrame({ gradient: radial, colourBox: box }));
    const fill = glyphs!.style.fill as unknown as FillGradient;
    expect(fill.type).toBe('radial');
    expect(fill.textureSpace).toBe('global');
    expect(fill.outerRadius).toBeCloseTo((Math.hypot(20, 10) / 2) * 1.2, 5);
    expect(fill.center.x).toBeCloseTo(10, 5);
    expect(fill.colorStops.map((stop) => stop.offset)).toEqual([0, 1]);
  });

  it('is replaced by the plain colour when it goes, and is not made again while it does not change', () => {
    const view = new PackView();
    view.update([textFrame({ gradient: linear, colourBox: box })], CONTEXT);
    const glyphs = view.display.children[0]!.children[0] as Text;
    const first = glyphs.style.fill;
    view.update([textFrame({ gradient: linear, colourBox: box })], CONTEXT);
    expect(glyphs.style.fill).toBe(first);
    view.update([textFrame({ colour: RED })], CONTEXT);
    expect(glyphs.style.fill).toBe(0xff0000);
    view.destroy();
  });

  it('takes each new gradient, and keeps filling the glyphs with it, when it changes twice', () => {
    const view = new PackView();
    const glyphs = () => view.display.children[0]!.children[0] as Text;
    const stops = () =>
      (glyphs().style.fill as unknown as FillGradient).colorStops.map((stop) => stop.color);
    const withEnd = (colour: typeof RED | typeof BLUE, width: number) =>
      textFrame({
        gradient: { ...linear, stops: [linear.stops[0], { colour, at: null }] },
        colourBox: { ...box, width },
      });
    view.update([withEnd(RED, 15)], CONTEXT);
    const red = stops();
    view.update([withEnd(RED, 20)], CONTEXT);
    expect(stops()).toEqual(red);
    view.update([withEnd(BLUE, 20)], CONTEXT);
    expect(stops()).not.toEqual(red);
    expect(stops()).toHaveLength(2);
    view.destroy();
  });

  it('leaves the stops’ own alpha to the gradient and multiplies only the tint’s', () => {
    const [glyphs] = layersOf(
      textFrame({ gradient: linear, colourBox: box, colour: { ...WHITE, a: 0.3 } }),
    );
    expect(glyphs!.alpha).toBe(1);
    const [tinted] = layersOf(
      textFrame({ gradient: linear, colourBox: box, tint: { ...RED, a: 0.5 } }),
    );
    expect(tinted!.alpha).toBe(0.5);
    expect(tinted!.tint).toBe(0xff0000);
  });
});
