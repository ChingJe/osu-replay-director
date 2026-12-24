/**
 * How the theme's shadow of a pack's text is drawn: in the glyphs' own picture where they are
 * plain, and in a picture of its own behind everything where an edge, a tint, a gradient, a glow
 * or a second print would spoil it. That the pixels are right is checked on a real renderer.
 */
import { DOMAdapter, TextStyle } from 'pixi.js';
import type { Text } from 'pixi.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BUILTIN_PACKS, BUILTIN_THEMES, isBuiltinThemeId, withThemeItem } from '@ord/core';
import type { ComponentTheme, FrameNode, StylePackManifest, TextFrame } from '@ord/core';
import { cardFrame } from '../../core/test/card-fixtures.ts';
import { statesOf, timeOf } from '../../core/test/card-pack-states.ts';
import { PACK_STATES, appliesTo, frameIn, withinRange } from '../../core/test/set-pack-states.ts';
import { fontMeasurer } from '../../../test-support/font-measurer.ts';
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

/**
 * Where the glyphs of `text` start on screen. PixiJS's anchor is a share of a size that counts
 * the stroke and the shadow's distance, in the picture's own units, which the scale then changes.
 */
function glyphsAt(text: Text): { x: number; y: number } {
  const stroke = (text.style.stroke as { width: number } | null | undefined)?.width ?? 0;
  const distance = text.style.dropShadow ? text.style.dropShadow.distance : 0;
  const along = (at: number, anchor: number, scale: number): number =>
    at + scale * (stroke / 2 - anchor * (stroke + distance));
  return {
    x: along(text.position.x, text.anchor.x, text.scale.x),
    y: along(text.position.y, text.anchor.y, text.scale.y),
  };
}

/** How far from its glyphs the shadow of `text` lies on screen. */
function shadowAt(text: Text): { x: number; y: number } {
  const { distance, angle } = text.style.dropShadow as { distance: number; angle: number };
  return {
    x: Math.cos(angle) * distance * text.scale.x,
    y: Math.sin(angle) * distance * text.scale.y,
  };
}

/** The layer that casts the theme's shadow: the only one, or the one behind all the others. */
const caster = (layers: readonly Text[]): Text => layers[0]!;

/**
 * That every layer of `node` has its glyphs where they are without the theme's shadow, and that
 * the shadow lies as far and at the angle the frame says (smaller with a text that is smaller
 * in both directions).
 */
function expectPlaced(node: TextFrame, what: string): void {
  const bare = layersOf({ ...node, shadow: null });
  const shaded = layersOf(node);
  const at = glyphsAt(bare.at(-1)!);
  for (const layer of shaded) {
    expect(glyphsAt(layer).x, what).toBeCloseTo(at.x, 6);
    expect(glyphsAt(layer).y, what).toBeCloseTo(at.y, 6);
  }
  const fit = node.fitScale ?? 1;
  const both = node.shrinkBoth === true ? node.shrink : 1;
  const lies = shadowAt(caster(shaded));
  expect(lies.x, what).toBeCloseTo(node.shadow!.x * both * fit, 6);
  expect(lies.y, what).toBeCloseTo(node.shadow!.y * both * fit, 6);
}

/** A shadow `share` of a 40 px text away, to the lower right. */
const castAt = (share: number): TextFrame['shadow'] => ({
  ...CAST,
  x: share * 40 * Math.SQRT1_2,
  y: share * 40 * Math.SQRT1_2,
});

describe('the theme’s shadow of a text pressed into its width', () => {
  const edges: readonly (readonly [string, Partial<TextFrame>])[] = [
    ['plain', {}],
    ['with an edge of its own picture', { outline: { width: 3, colour: RED, joined: true } }],
    ['with an edge under it', { outline: { width: 3, colour: RED } }],
  ];

  for (const [name, change] of edges) {
    it(`does not move the letters, and lies as set: ${name}`, () => {
      for (const align of ['center', 'right'] as const) {
        for (const share of [0.08, 0.25]) {
          const node = textFrame({
            ...change,
            size: 40,
            align,
            valign: 'bottom',
            shrink: 0.7,
            shadow: castAt(share),
          });
          expectPlaced(node, `${align} ${share}`);
        }
      }
    });
  }

  it('is as much smaller as letters that are smaller in both directions', () => {
    const place = { size: 40, align: 'right', valign: 'bottom', shadow: castAt(0.25) } as const;
    expectPlaced(textFrame({ ...place, shrink: 0.7, shrinkBoth: true }), 'both');
    expectPlaced(textFrame({ ...place, shrink: 0.7, fitScale: 0.8 }), 'fit');
    expectPlaced(textFrame({ ...place, fitScale: 0.8 }), 'fit alone');
  });

  it('leaves a shadow of the style’s own where released pictures have it', () => {
    const own = { x: 0, y: 2, blur: 0, colour: WHITE };
    const node = textFrame({ align: 'right', shrink: 0.7, shadow: own });
    const [shaded] = layersOf(node) as [Text];
    const [bare] = layersOf({ ...node, shadow: null }) as [Text];
    expect(shaded.position.x).toBe(bare.position.x + 2);
    expect(shaded.style.dropShadow).toMatchObject({ distance: 2 });
  });
});

/** The theme a built-in style is drawn for, by the family in its id, with a far shadow set. */
function farShadow(id: string): ComponentTheme {
  const family = id.split('.')[1]!.split('-')[0]!;
  const theme = isBuiltinThemeId(family) ? BUILTIN_THEMES[family] : BUILTIN_THEMES.classic;
  return withThemeItem(withThemeItem(theme, 'textShadow', 0.6), 'shadowDistance', 0.25);
}

/** The frames a built-in style is checked in, with the widths of the shipped fonts. */
function checkedFrames(manifest: StylePackManifest): FrameNode[][] {
  const theme = farShadow(manifest.id);
  const measurer = fontMeasurer(theme.fonts);
  if (manifest.scene !== undefined) {
    return statesOf(manifest).map((state) =>
      cardFrame(manifest, state.data, state.options, timeOf(state, manifest), theme, measurer),
    );
  }
  return PACK_STATES.filter((state) => appliesTo(manifest, state)).map((state) =>
    frameIn(manifest, { ...withinRange(manifest, state), measurer }, theme),
  );
}

/** The texts of `nodes` pressed into their width that have the theme's shadow. */
function pressedTexts(nodes: readonly FrameNode[]): TextFrame[] {
  return nodes.flatMap((node): TextFrame[] => {
    if (node.type === 'group') return pressedTexts(node.children);
    if (node.type !== 'text' || node.shrink === 1) return [];
    return node.shadow?.themed === true ? [node] : [];
  });
}

describe('the theme’s shadow of the built-in styles’ pressed texts', () => {
  it('moves no letters and lies as set, in the states the styles are checked in', () => {
    const manifests = BUILTIN_PACKS.map((pack) => pack.manifest).filter(
      (manifest) => manifest.type !== 'thumbnail',
    );
    const seen = new Set<string>();
    for (const manifest of manifests) {
      for (const frame of checkedFrames(manifest)) {
        for (const node of pressedTexts(frame)) {
          const what = `${manifest.id} ${node.id ?? node.text} ${node.shrink}`;
          if (seen.has(what)) continue;
          seen.add(what);
          const { plate: _plate, ...letters } = node;
          expectPlaced(letters, what);
        }
      }
    }
    const styles = new Set([...seen].map((what) => what.split(' ').slice(0, 2).join(' ')));
    expect(styles.size).toBeGreaterThanOrEqual(26);
  });
});
