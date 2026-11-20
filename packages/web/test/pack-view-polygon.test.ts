/**
 * How a style pack's polygon is stroked: the width and colour, and the cap and join of its line
 * (butt and miter when the frame has none).
 */
import type { Graphics } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import type { PolygonFrame } from '@ord/core';
import { PackView } from '../src/render/hud/pack/pack-view.ts';
import type { PackTextMeasurer } from '../src/render/hud/pack/pack-text.ts';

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
