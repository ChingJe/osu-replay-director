/**
 * How a style pack's polygon is stroked: the width and colour, and the cap and join of its line
 * (butt and miter when the frame has none).
 */
import type { Graphics } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import type { PolygonFrame } from '@ord/core';
import { PackView } from '../src/render/pack/pack-view.ts';
import type { PackTextMeasurer } from '../src/render/pack/pack-text.ts';

const CONTEXT = {
  measurer: {} as PackTextMeasurer,
  resolution: 1,
  picture: () => null,
};
const WHITE = { kind: 'colour', r: 255, g: 255, b: 255, a: 1 } as const;

function polygon(change: Partial<PolygonFrame>): PolygonFrame {
  return {
    type: 'polygon',
    id: null,
    x: 0,
    y: 0,
    width: 100,
    height: 100,
    originX: 0,
    originY: 0,
    rotation: 0,
    scaleX: 1,
    scaleY: 1,
    opacity: 1,
    blend: 'normal',
    points: [0, 0, 50, 0, 50, 50],
    closed: false,
    fill: null,
    stroke: { width: 6, colour: WHITE },
    ...change,
  };
}

/** The style of the one stroke the view draws. */
function strokeOf(frame: PolygonFrame) {
  const view = new PackView();
  view.update([frame], CONTEXT);
  const graphics = view.display.children[0]!.children[0] as Graphics;
  const strokes = graphics.context.instructions.filter((entry) => entry.action === 'stroke');
  view.destroy();
  expect(strokes).toHaveLength(1);
  return (strokes[0]!.data as { style: Record<string, unknown> }).style;
}

describe('the stroke of a polygon', () => {
  it('has a butt cap and a miter join when the frame names none', () => {
    expect(strokeOf(polygon({}))).toMatchObject({ width: 6, cap: 'butt', join: 'miter' });
  });

  it('has the cap and join the frame names', () => {
    const style = strokeOf(
      polygon({ stroke: { width: 6, colour: WHITE, cap: 'round', join: 'bevel' } }),
    );
    expect(style).toMatchObject({ cap: 'round', join: 'bevel' });
    expect(strokeOf(polygon({ stroke: { width: 6, colour: WHITE, cap: 'square' } }))).toMatchObject(
      {
        cap: 'square',
        join: 'miter',
      },
    );
  });
});

describe('a view that stays alive', () => {
  function strokesAfter(...frames: PolygonFrame[]) {
    const view = new PackView();
    const seen = frames.map((frame) => {
      view.update([frame], CONTEXT);
      const graphics = view.display.children[0]!.children[0] as Graphics;
      const strokes = graphics.context.instructions.filter((entry) => entry.action === 'stroke');
      expect(strokes).toHaveLength(1);
      return (strokes[0]!.data as { style: Record<string, unknown> }).style;
    });
    view.destroy();
    return seen;
  }

  it('draws a polygon again when only its cap changes', () => {
    const [before, after] = strokesAfter(
      polygon({ stroke: { width: 6, colour: WHITE, cap: 'butt' } }),
      polygon({ stroke: { width: 6, colour: WHITE, cap: 'round' } }),
    );
    expect(before).toMatchObject({ cap: 'butt' });
    expect(after).toMatchObject({ cap: 'round' });
  });

  it('draws a polygon again when only its join changes', () => {
    const [before, after] = strokesAfter(
      polygon({ stroke: { width: 6, colour: WHITE } }),
      polygon({ stroke: { width: 6, colour: WHITE, join: 'bevel' } }),
    );
    expect(before).toMatchObject({ join: 'miter' });
    expect(after).toMatchObject({ join: 'bevel' });
  });
});

describe('the points a polygon is stroked along', () => {
  /** The outlines of the fill and of the stroke of one frame, as the view draws them. */
  function drawnPoints(...frames: PolygonFrame[]) {
    const view = new PackView();
    const seen = frames.map((frame) => {
      view.update([frame], CONTEXT);
      const graphics = view.display.children[0]!.children[0] as Graphics;
      return graphics.context.instructions.map((entry) => {
        const data = entry.data as unknown as {
          path: {
            shapePath: { shapePrimitives: { shape: { points: number[]; closePath: boolean } }[] };
          };
        };
        return {
          action: entry.action,
          shapes: data.path.shapePath.shapePrimitives.map(({ shape }) => ({
            points: [...shape.points],
            closed: shape.closePath,
          })),
        };
      });
    });
    view.destroy();
    return seen;
  }
  const AREA = [0, 50, 0, 20, 30, 10, 60, 30, 60, 50];
  const LINE = [0, 20, 30, 10, 60, 30];
  const FILL = { kind: 'colour', r: 0, g: 128, b: 255, a: 1 } as const;

  it('are the line’s own, open, while the fill covers the whole outline', () => {
    const [instructions] = drawnPoints(
      polygon({ points: AREA, linePoints: LINE, closed: true, fill: FILL }),
    );
    const [fill, stroke] = instructions!;
    expect(fill).toMatchObject({ action: 'fill', shapes: [{ points: AREA, closed: true }] });
    expect(stroke).toMatchObject({ action: 'stroke', shapes: [{ points: LINE, closed: false }] });
  });

  it('are the outline when the frame names none', () => {
    const [instructions] = drawnPoints(polygon({ points: AREA, closed: true, fill: FILL }));
    expect(instructions![1]).toMatchObject({ shapes: [{ points: AREA, closed: true }] });
  });

  it('draw the polygon again when only they change', () => {
    const [before, after] = drawnPoints(
      polygon({ points: AREA, linePoints: LINE, closed: true, fill: FILL }),
      polygon({ points: AREA, linePoints: [0, 20, 30, 12, 60, 30], closed: true, fill: FILL }),
    );
    expect(before![1]!.shapes[0]!.points).toEqual(LINE);
    expect(after![1]!.shapes[0]!.points).toEqual([0, 20, 30, 12, 60, 30]);
  });
  it('are left out where one repeats the point before it, but not from a line of a single point', () => {
    const stroked = (points: number[], closed: boolean) =>
      drawnPoints(polygon({ points, closed }))[0]!.find((entry) => entry.action === 'stroke')!
        .shapes[0]!.points;
    // A cut that fell on a point ends the line in a segment of no length.
    expect(stroked([0, 20, 30, 10, 60, 30, 60, 30], false)).toEqual([0, 20, 30, 10, 60, 30]);
    expect(stroked([0, 20, 0, 20, 30, 10, 30, 10, 60, 30], false)).toEqual([0, 20, 30, 10, 60, 30]);
    expect(stroked([0, 20, 30, 10, 60, 30], false)).toEqual([0, 20, 30, 10, 60, 30]);
    // The outline that is filled keeps its points.
    const filled = drawnPoints(
      polygon({ points: [0, 50, 0, 20, 60, 30, 60, 30, 60, 50], closed: true, fill: FILL }),
    )[0]!;
    expect(filled[0]!.shapes[0]!.points).toEqual([0, 50, 0, 20, 60, 30, 60, 30, 60, 50]);
    // A dot drawn as a line of one point twice stays a line of two.
    expect(stroked([10, 10, 10, 10], false)).toEqual([10, 10, 10, 10]);
  });
});
