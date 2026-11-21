/** The plate behind a pack text: drawn under the text where the frame puts it, and only when it changes. */
import { Graphics, TextStyle } from 'pixi.js';
import type { Text } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import type { TextFrame, TextPlate } from '@ord/core';
import { PackView } from '../src/render/pack/pack-view.ts';
import type { PackTextMeasurer } from '../src/render/pack/pack-text.ts';

const MEASURER = { style: () => new TextStyle({ fontSize: 16 }) } as unknown as PackTextMeasurer;
const CONTEXT = { measurer: MEASURER, picture: () => null, resolution: 1 };
const WHITE = { kind: 'colour', r: 255, g: 255, b: 255, a: 1 } as const;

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

const PLATE: TextPlate = {
  x: -4,
  y: -2,
  width: 28,
  height: 14,
  radius: 3,
  fill: { kind: 'colour', r: 16, g: 32, b: 48, a: 1 },
  stroke: null,
};

function plateOf(view: PackView): Graphics | null {
  const first = view.display.children[0]!.children[0];
  return first instanceof Graphics ? first : null;
}

describe('the plate of a pack text', () => {
  it('is a shape under the text, in the text’s own coordinates', () => {
    const view = new PackView();
    view.update([textFrame({ plate: PLATE })], CONTEXT);
    const plate = plateOf(view)!;
    expect(plate).not.toBeNull();
    // The plate comes first, so the text is drawn over it.
    expect('anchor' in view.display.children[0]!.children[1]!).toBe(true);
    expect([plate.position.x, plate.position.y]).toEqual([-4, -2]);
    const bounds = plate.getLocalBounds();
    expect([bounds.width, bounds.height]).toEqual([28, 14]);
    const fills = plate.context.instructions.filter((entry) => entry.action === 'fill');
    expect(fills).toHaveLength(1);
    view.destroy();
  });

  it('has no plate shape for a text without one, and drops it when the plate goes', () => {
    const view = new PackView();
    view.update([textFrame({})], CONTEXT);
    expect(plateOf(view)).toBeNull();
    view.update([textFrame({ plate: PLATE })], CONTEXT);
    expect(plateOf(view)).not.toBeNull();
    view.update([textFrame({})], CONTEXT);
    expect(plateOf(view)).toBeNull();
    expect(view.display.children[0]!.children).toHaveLength(1);
    view.destroy();
  });

  it('is drawn again only when it changes, and moves with it', () => {
    const view = new PackView();
    view.update([textFrame({ plate: PLATE })], CONTEXT);
    const plate = plateOf(view)!;
    const before = plate.context.instructions;
    view.update([textFrame({ plate: { ...PLATE } })], CONTEXT);
    expect(plate.context.instructions).toBe(before);
    view.update([textFrame({ plate: { ...PLATE, x: -6, width: 32 } })], CONTEXT);
    expect(plate.position.x).toBe(-6);
    expect(plate.getLocalBounds().width).toBe(32);
    view.destroy();
  });

  it('has a border drawn inside its box', () => {
    const view = new PackView();
    const stroke = { width: 2, colour: { kind: 'colour', r: 255, g: 0, b: 0, a: 1 } } as const;
    view.update([textFrame({ plate: { ...PLATE, stroke } })], CONTEXT);
    const strokes = plateOf(view)!.context.instructions.filter(
      (entry) => entry.action === 'stroke',
    );
    expect(strokes).toHaveLength(1);
    view.destroy();
  });

  it('leaves the text where it was', () => {
    const view = new PackView();
    view.update([textFrame({ plate: PLATE })], CONTEXT);
    const plated = view.display.children[0]!.children[1] as Text;
    const plain = new PackView();
    plain.update([textFrame({})], CONTEXT);
    const bare = plain.display.children[0]!.children[0] as Text;
    expect([plated.position.x, plated.position.y]).toEqual([bare.position.x, bare.position.y]);
    view.destroy();
    plain.destroy();
  });
});
