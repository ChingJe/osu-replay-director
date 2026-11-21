/** `translate` moves where a pack node is drawn, in its parent's pixels, and nothing else. */
import { describe, expect, it } from 'vitest';
import type { RectFrame } from '@ord/core';
import { PackView } from '../src/render/pack/pack-view.ts';
import type { PackTextMeasurer } from '../src/render/pack/pack-text.ts';

const CONTEXT = {
  measurer: {} as PackTextMeasurer,
  resolution: 1,
  picture: () => null,
};

function rect(change: Partial<RectFrame>): RectFrame {
  return {
    type: 'rect',
    id: null,
    x: 10,
    y: 20,
    width: 40,
    height: 30,
    originX: 20,
    originY: 15,
    rotation: 0,
    scaleX: 1,
    scaleY: 1,
    opacity: 1,
    blend: 'normal',
    radius: [0, 0, 0, 0],
    fill: { kind: 'colour', r: 255, g: 255, b: 255, a: 1 },
    stroke: null,
    shadow: null,
    ...change,
  };
}

function placed(frame: RectFrame) {
  const view = new PackView();
  view.update([frame], CONTEXT);
  const display = view.display.children[0]!;
  const result = {
    x: display.position.x,
    y: display.position.y,
    pivotX: display.pivot.x,
    pivotY: display.pivot.y,
    rotation: display.rotation,
    scaleX: display.scale.x,
  };
  view.destroy();
  return result;
}

describe('the translation of a pack node', () => {
  it('adds to the place of the drawing and nothing else', () => {
    const still = placed(rect({}));
    const moved = placed(rect({ translate: [7, -3] }));
    expect(moved.x).toBe(still.x + 7);
    expect(moved.y).toBe(still.y - 3);
    expect([moved.pivotX, moved.pivotY]).toEqual([still.pivotX, still.pivotY]);
  });

  it('is in the parent’s pixels: turning and scaling the node do not carry it along', () => {
    const turned = placed(rect({ translate: [7, 0], rotation: 90, scaleX: 3 }));
    const same = placed(rect({ rotation: 90, scaleX: 3 }));
    expect(turned.x).toBe(same.x + 7);
    expect(turned.y).toBe(same.y);
    expect(turned.scaleX).toBe(3);
    expect(turned.rotation).toBeCloseTo(Math.PI / 2, 9);
  });

  it('is gone when the next frame leaves it out', () => {
    const view = new PackView();
    view.update([rect({ translate: [50, 50] })], CONTEXT);
    view.update([rect({})], CONTEXT);
    const display = view.display.children[0]!;
    expect([display.position.x, display.position.y]).toEqual([30, 35]);
  });
});
