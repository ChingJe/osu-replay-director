/**
 * Where a style pack's text sits: where its box and alignment say, whether or not it has a shadow
 * (PixiJS counts a shadow's distance in the size of the text it anchors).
 */
import { Container, TextStyle } from 'pixi.js';
import type { Text } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import type { FrameNode, TextFrame } from '@ord/core';

type GroupFrame = Extract<FrameNode, { type: 'group' }>;
import { PackView } from '../src/render/pack/pack-view.ts';
import type { PackTextMeasurer } from '../src/render/pack/pack-text.ts';

const MEASURER = { style: () => new TextStyle({ fontSize: 16 }) } as unknown as PackTextMeasurer;
const CONTEXT = { measurer: MEASURER, picture: () => null, resolution: 1 };

function textFrame(change: Partial<TextFrame>): TextFrame {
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
    colour: { kind: 'colour', r: 255, g: 255, b: 255, a: 1 },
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

/** The Pixi text a pack's text node is drawn with. */
function drawn(node: TextFrame): Text {
  const view = new PackView();
  view.update([node], CONTEXT);
  return view.display.children[0]!.children[0] as Text;
}

const SHADOW = {
  x: 0,
  y: 2,
  blur: 6,
  colour: { kind: 'colour', r: 0, g: 0, b: 0, a: 0.7 },
} as const;

/** Where the text's top left corner is, from its position, anchor and the size Pixi counts. */
function corner(text: Text, width: number, height: number, distance: number) {
  return {
    x: text.position.x - text.anchor.x * (width + distance),
    y: text.position.y - text.anchor.y * (height + distance),
  };
}

describe('the position of a pack text', () => {
  const cases = [
    { align: 'centre', valign: 'middle', x: 100 + 20 - 10, y: 50 + 10 - 5 },
    { align: 'right', valign: 'bottom', x: 100 + 40 - 20, y: 50 + 20 - 10 },
    { align: 'left', valign: 'top', x: 100, y: 50 },
  ] as const;

  for (const { align, valign, x, y } of cases) {
    for (const shadow of [null, SHADOW]) {
      it(`${align} ${valign} sits where its box says, ${shadow === null ? 'without' : 'with'} a shadow`, () => {
        const text = drawn(
          textFrame({ align: align === 'centre' ? 'center' : align, valign, shadow }),
        );
        const distance = shadow === null ? 0 : 2;
        // The size Pixi anchors by is the text's own (20 by 10) and the shadow's distance.
        const at = corner(text, 20, 10, distance);
        expect(at.x).toBeCloseTo(x - 100, 9);
        expect(at.y).toBeCloseTo(y - 50, 9);
      });
    }
  }

  it('puts the baseline on the box bottom', () => {
    const text = drawn(textFrame({ valign: 'baseline', shadow: SHADOW }));
    expect(text.position.y).toBe(20 - 8);
    expect(text.anchor.y).toBe(0);
  });
});

describe('the cap edge of a pack text', () => {
  const edge = { height: 7, shiftX: 1, shiftY: 0.5 };

  it('moves the glyphs by what the frame says, from where the font box puts them', () => {
    for (const valign of ['top', 'middle', 'bottom', 'baseline'] as const) {
      const plain = drawn(textFrame({ valign }));
      const edged = drawn(textFrame({ valign, capEdge: edge }));
      expect(edged.position.x - plain.position.x).toBeCloseTo(1, 9);
      expect(edged.position.y - plain.position.y).toBeCloseTo(0.5, 9);
      expect(edged.anchor.y).toBe(plain.anchor.y);
    }
  });

  it('moves the glyphs the same with a shadow, and in a text shrunk in both directions', () => {
    for (const change of [{ shadow: SHADOW }, { shrink: 0.5, shrinkBoth: true as const }]) {
      const plain = drawn(textFrame({ valign: 'middle', ...change }));
      const edged = drawn(textFrame({ valign: 'middle', capEdge: edge, ...change }));
      expect(edged.position.x - plain.position.x).toBeCloseTo(1, 9);
      expect(edged.position.y - plain.position.y).toBeCloseTo(0.5, 9);
    }
  });
});

describe('the tint of a pack text', () => {
  it("multiplies the drawn text, and its alpha joins the colour's", () => {
    const plain = drawn(textFrame({}));
    expect(plain.tint).toBe(0xffffff);
    expect(plain.alpha).toBe(1);
    const tinted = drawn(
      textFrame({
        colour: { kind: 'colour', r: 255, g: 255, b: 255, a: 0.5 },
        tint: { kind: 'colour', r: 255, g: 128, b: 0, a: 0.5 },
      }),
    );
    expect(tinted.tint).toBe(0xff8000);
    expect(tinted.alpha).toBe(0.25);
    // The colour of the text itself is not the tint's.
    expect(tinted.style.fill).toBe(0xffffff);
  });
});

function groupFrame(scale: [number, number], children: TextFrame[]): GroupFrame {
  const { x, y, width, height, originX, originY, rotation, opacity, blend } = textFrame({});
  return {
    type: 'group',
    id: null,
    x,
    y,
    width,
    height,
    originX,
    originY,
    rotation,
    scaleX: scale[0],
    scaleY: scale[1],
    opacity,
    blend,
    clip: false,
    radius: [0, 0, 0, 0],
    children,
  };
}

/** The first Pixi text under `container`, or null. */
function findText(container: Container): Text | null {
  for (const child of container.children) {
    if ('anchor' in child) return child as Text;
    const found = child instanceof Container ? findText(child) : null;
    if (found !== null) return found;
  }
  return null;
}

/** The resolution of the text at the end of `depth` nested groups, each scaled by `scale`. */
function resolutionIn(scale: [number, number], resolution: number, depth = 1): number {
  let node: GroupFrame = groupFrame(scale, [textFrame({})]);
  for (let level = 1; level < depth; level++) node = groupFrame(scale, [node as never]);
  const view = new PackView();
  view.update([node], { ...CONTEXT, resolution });
  const shown = findText(view.display);
  if (shown === null) throw new Error('no text drawn');
  return shown.resolution;
}

describe('the resolution of a pack text', () => {
  it('is the element resolution, at least one', () => {
    expect(drawn(textFrame({})).resolution).toBe(1);
    const view = new PackView();
    view.update([textFrame({})], { ...CONTEXT, resolution: 0.5 });
    expect((view.display.children[0]!.children[0] as Text).resolution).toBe(1);
    view.update([textFrame({})], { ...CONTEXT, resolution: 1.5 });
    expect((view.display.children[0]!.children[0] as Text).resolution).toBe(1.5);
  });

  it('counts the scale of the groups the text is in, as the larger of the two axes', () => {
    expect(resolutionIn([3, 3], 1)).toBe(3);
    expect(resolutionIn([2, 4], 1.5)).toBe(6);
    expect(resolutionIn([-2.5, 1], 1)).toBe(2.5);
    // Nested scaled groups multiply.
    expect(resolutionIn([2, 2], 1.5, 2)).toBe(6);
  });

  it('is not lowered by a group scaled down, and is clamped after the scaling', () => {
    expect(resolutionIn([0.25, 0.25], 1)).toBe(1);
    expect(resolutionIn([0.25, 0.25], 2)).toBe(2);
    // An element resolution below one is enlarged by the scale before it is clamped.
    expect(resolutionIn([4, 4], 0.5)).toBe(2);
  });
});

describe('a pack text that is shrunk', () => {
  it('is squeezed in width only, unless it is shrunk in both directions', () => {
    const squeezed = drawn(textFrame({ shrink: 0.5 }));
    expect([squeezed.scale.x, squeezed.scale.y]).toEqual([0.5, 1]);
    const both = drawn(textFrame({ shrink: 0.5, shrinkBoth: true, ascent: 4, descent: 1 }));
    expect([both.scale.x, both.scale.y]).toEqual([0.5, 0.5]);
  });

  it('breaks at the width the shrunk text has room for, and puts the baseline by the shrunk ascent', () => {
    const lines = drawn(
      textFrame({ wrap: true, width: 40, shrink: 0.5, shrinkBoth: true, valign: 'baseline' }),
    );
    expect(lines.style.wordWrapWidth).toBe(80);
    expect(lines.position.y).toBe(20 - 8);
    const plain = drawn(textFrame({ wrap: true, width: 40 }));
    expect(plain.style.wordWrapWidth).toBe(40);
  });

  it('goes back to one scale when the next frame is not shrunk', () => {
    const view = new PackView();
    view.update([textFrame({ shrink: 0.5, shrinkBoth: true })], CONTEXT);
    view.update([textFrame({})], CONTEXT);
    const text = view.display.children[0]!.children[0] as Text;
    expect([text.scale.x, text.scale.y]).toEqual([1, 1]);
  });
});

describe('a pack text made smaller for its letter spacing', () => {
  it('is scaled in both directions by the frame’s fitScale, on top of its shrink', () => {
    const fitted = drawn(textFrame({ fitScale: 0.5 }));
    expect([fitted.scale.x, fitted.scale.y]).toEqual([0.5, 0.5]);
    const squeezed = drawn(textFrame({ shrink: 0.8, fitScale: 0.5 }));
    expect(squeezed.scale.x).toBeCloseTo(0.4, 12);
    expect(squeezed.scale.y).toBe(0.5);
    const both = drawn(textFrame({ shrink: 0.8, shrinkBoth: true, fitScale: 0.5 }));
    expect(both.scale.x).toBeCloseTo(0.4, 12);
    expect(both.scale.y).toBeCloseTo(0.4, 12);
  });

  it('keeps the letter spacing and the size it was given: the scale makes them smaller', () => {
    const fitted = drawn(textFrame({ fitScale: 0.5, letterSpacing: 6 }));
    expect(fitted.style.letterSpacing).toBe(6);
    expect(fitted.style.fontSize).toBe(10);
  });

  it('holds its anchors where an unscaled text holds them', () => {
    for (const align of ['left', 'center', 'right'] as const) {
      for (const valign of ['top', 'middle', 'bottom', 'baseline'] as const) {
        const plain = drawn(textFrame({ align, valign }));
        // A frame as the core makes it: the measures are those as drawn.
        const fitted = drawn(
          textFrame({ align, valign, fitScale: 0.5, ascent: 4, descent: 1, textWidth: 10 }),
        );
        expect(fitted.anchor.x, `${align} ${valign}`).toBe(plain.anchor.x);
        expect(fitted.anchor.y, `${align} ${valign}`).toBe(plain.anchor.y);
        expect(fitted.position.x, `${align} ${valign}`).toBe(plain.position.x);
        // The top, middle and bottom are held by the box; a baseline by the drawn ascent.
        const expected = valign === 'baseline' ? 20 - 4 : plain.position.y;
        expect(fitted.position.y, `${align} ${valign}`).toBe(expected);
      }
    }
  });

  it('sets a line height as far as it is scaled, like the size', () => {
    // 1.5 sizes of 10 px is 15 px, 7.5 once scaled; the drawn font (ascent 4, descent 1) is 5 high,
    // so the glyphs sit (7.5 - 5) / 2 lower in their line, and the baseline is at the box's bottom.
    const fitted = drawn(
      textFrame({ valign: 'baseline', lineHeight: 1.5, ascent: 4, descent: 1, fitScale: 0.5 }),
    );
    expect(fitted.position.y).toBeCloseTo(20 - 4 - 1.25, 9);
    expect(fitted.style.lineHeight).toBe(15);
  });

  it('goes back to one scale when the next frame is not made smaller', () => {
    const view = new PackView();
    view.update([textFrame({ fitScale: 0.5 })], CONTEXT);
    view.update([textFrame({})], CONTEXT);
    const text = view.display.children[0]!.children[0] as Text;
    expect([text.scale.x, text.scale.y]).toEqual([1, 1]);
  });
});

describe('the line height of a pack text', () => {
  it('is the frame’s sizes of the font times the size, or the font’s own', () => {
    expect(drawn(textFrame({ lineHeight: 1.25 })).style.lineHeight).toBe(12.5);
    expect(drawn(textFrame({})).style.lineHeight).toBe(0);
    const view = new PackView();
    view.update([textFrame({ lineHeight: 2 })], CONTEXT);
    view.update([textFrame({})], CONTEXT);
    expect((view.display.children[0]!.children[0] as Text).style.lineHeight).toBe(0);
  });
});

describe('the room a pack text keeps round its glyphs', () => {
  it('is none unless the frame asks for it, and the frame’s bleed when it does', () => {
    expect(drawn(textFrame({ shadow: SHADOW })).style.padding).toBe(0);
    expect(drawn(textFrame({ shadow: SHADOW, bleed: 12 })).style.padding).toBe(12);
  });

  it('follows the frame when the next one asks for another', () => {
    const view = new PackView();
    view.update([textFrame({ shadow: SHADOW, bleed: 12 })], CONTEXT);
    const text = view.display.children[0]!.children[0] as Text;
    expect(text.style.padding).toBe(12);
    view.update([textFrame({ shadow: SHADOW })], CONTEXT);
    expect(text.style.padding).toBe(0);
    view.destroy();
  });
});
