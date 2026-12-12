/**
 * The plate behind a pack text: drawn under the text where the frame puts it, and only when it
 * changes. A plate with rounded corners is drawn smooth on a canvas (the recording canvases of the
 * tests); one with square corners is a Pixi Graphics.
 */
import { Graphics, NineSliceSprite, TextStyle } from 'pixi.js';
import type { Container, Text } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import type { TextFrame, TextPlate } from '@ord/core';
import { PackView } from '../src/render/pack/pack-view.ts';
import type { PackTextMeasurer } from '../src/render/pack/pack-text.ts';
import { canvasOf, covered, useRecordingCanvases } from './recording-canvas.ts';

const recording = useRecordingCanvases();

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

/** What holds the plate: the first thing under the text, which is a container (not a text). */
function plateOf(view: PackView): Container | null {
  const first = view.display.children[0]!.children[0];
  return first !== undefined && !('anchor' in first) ? (first as Container) : null;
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
    // A plate this size is the nine-slice of a small one, stretched to its size.
    const sprite = plate.children[1] as NineSliceSprite;
    expect([sprite.width, sprite.height]).toEqual([30, 16]);
    expect(sprite.scale.x).toBe(1);
    expect([sprite.x, sprite.y]).toEqual([-1, -1]);
    const canvas = canvasOf(plate);
    expect(covered(canvas)).toEqual([0, 0, 10, 10]);
    expect(canvas.painted.filter((entry) => entry.action === 'fill')).toHaveLength(1);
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
    const before = recording.made.length;
    view.update([textFrame({ plate: { ...PLATE } })], CONTEXT);
    expect(recording.made).toHaveLength(before);
    // A plate that is wider is the same picture stretched, and is moved with the text's box.
    view.update([textFrame({ plate: { ...PLATE, x: -6, width: 32 } })], CONTEXT);
    expect(plate.position.x).toBe(-6);
    expect(canvasOf(plate).painted).toHaveLength(1);
    expect(recording.made.length).toBeLessThanOrEqual(before + 1);
    view.destroy();
  });

  it('is a plate with square corners drawn without smoothing, as a Pixi shape', () => {
    const view = new PackView();
    view.update([textFrame({ plate: { ...PLATE, radius: 0 } })], CONTEXT);
    const plate = plateOf(view)!;
    expect(plate.children[0]).toBeInstanceOf(Graphics);
    expect(plate.children).toHaveLength(1);
    expect(plate.getLocalBounds().width).toBe(28);
    expect(recording.made).toHaveLength(0);
    // The corners that come: the shape is the picture, and the Graphics is empty.
    view.update([textFrame({ plate: PLATE })], CONTEXT);
    expect(plate.children[1]).toBeInstanceOf(NineSliceSprite);
    expect((plate.children[0] as Graphics).context.instructions).toHaveLength(0);
    view.destroy();
  });

  it('is one polygon, drawn in one go, when it is slanted', () => {
    const view = new PackView();
    view.update([textFrame({ plate: { ...PLATE, radius: 0, slant: 5 } })], CONTEXT);
    const plate = plateOf(view)!;
    const canvas = canvasOf(plate);
    // One fill of one path with four corners: no second shape meets the first at a seam.
    const fills = canvas.painted.filter((entry) => entry.action === 'fill');
    expect(fills).toHaveLength(1);
    expect(fills[0]!.path.map((op) => op.method)).toEqual([
      'moveTo',
      'lineTo',
      'lineTo',
      'lineTo',
      'closePath',
    ]);
    expect(fills[0]!.path.slice(0, 4).map((op) => op.args)).toEqual([
      [5, 0],
      [28, 0],
      [23, 14],
      [0, 14],
    ]);
    view.destroy();
  });

  it('has a border drawn inside its slanted outline: a line twice as wide, cut to the outline', () => {
    const view = new PackView();
    const stroke = { width: 2, colour: { kind: 'colour', r: 255, g: 0, b: 0, a: 1 } } as const;
    view.update([textFrame({ plate: { ...PLATE, radius: 0, slant: 5, stroke } })], CONTEXT);
    const strokes = canvasOf(plateOf(view)!).painted.filter((entry) => entry.action === 'stroke');
    expect(strokes).toHaveLength(1);
    const outline = [5, 0, 28, 0, 23, 14, 0, 14];
    const corners = (path: readonly { args: readonly number[] }[]) =>
      path.slice(0, 4).flatMap((op) => op.args);
    expect(strokes[0]!.lineWidth).toBe(4);
    expect(corners(strokes[0]!.path)).toEqual(outline);
    expect(corners(strokes[0]!.clip!)).toEqual(outline);
    view.destroy();
  });

  it('never has a border that leaves its outline, at any slant, size or width of line', () => {
    // The line is cut to the outline, so a steep slant, a slant as wide as the plate and a line
    // wider than the plate is thick can neither cross the outline nor spill out of it.
    for (const width of [20, 100, 400]) {
      for (const height of [10, 20, 60]) {
        for (const line of [1, 4, 30]) {
          for (const part of [0.1, 0.5, 0.9, 0.99, 1]) {
            const slant = width * part;
            const view = new PackView();
            const stroke = { width: line, colour: WHITE };
            view.update(
              [textFrame({ plate: { ...PLATE, width, height, radius: 0, slant, stroke } })],
              CONTEXT,
            );
            const strokes = canvasOf(plateOf(view)!).painted.filter(
              (entry) => entry.action === 'stroke',
            );
            const label = `${width}x${height} slant ${slant} line ${line}`;
            expect(strokes, label).toHaveLength(1);
            expect(strokes[0]!.lineWidth, label).toBe(2 * line);
            expect(strokes[0]!.clip, label).not.toBeNull();
            expect(
              strokes[0]!.clip!.slice(0, 4).map((op) => op.args),
              label,
            ).toEqual([
              [slant, 0],
              [width, 0],
              [width - slant, height],
              [0, height],
            ]);
            expect(
              strokes[0]!.path.slice(0, 4).map((op) => op.args),
              label,
            ).toEqual(strokes[0]!.clip!.slice(0, 4).map((op) => op.args));
            view.destroy();
          }
        }
      }
    }
  });

  it('has a border drawn inside its box', () => {
    const view = new PackView();
    const stroke = { width: 2, colour: { kind: 'colour', r: 255, g: 0, b: 0, a: 1 } } as const;
    view.update([textFrame({ plate: { ...PLATE, stroke } })], CONTEXT);
    const strokes = canvasOf(plateOf(view)!).painted.filter((entry) => entry.action === 'stroke');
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
