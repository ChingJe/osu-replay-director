import { describe, expect, it } from 'vitest';
import type { AssetRef } from '../src/asset-refs.ts';
import type { EditTimeline } from '../src/edit/edit-timeline.ts';
import type { ElementType } from '../src/styles/element-types.ts';
import { element, timeline, transform, videoGroup, videoTrack } from './edit-fixtures.ts';
import { input, layersAt } from './edit-plan-fixtures.ts';

const ELEMENTS = new Map<string, { type: ElementType; asset: AssetRef | null }>([
  ['one', { type: 'text', asset: null }],
  ['two', { type: 'text', asset: null }],
]);
const RECT_ONE = { x: 0, y: 0, width: 100, height: 100 };
const RECT_TWO = { x: 200, y: 100, width: 100, height: 100 };

/** Two element tracks, in the folder `cam` or not. */
function cam(grouped: boolean): EditTimeline {
  const place = (id: string, rect: typeof RECT_ONE) =>
    element(id, id === 'c1' ? 'one' : 'two', 0, 10_000, { transform: transform(rect) });
  return timeline({
    groups: grouped ? [videoGroup('cam')] : [],
    video: [
      videoTrack('t1', [place('c1', RECT_ONE)], { group: grouped ? 'cam' : null }),
      videoTrack('t2', [place('c2', RECT_TWO)], { group: grouped ? 'cam' : null }),
    ],
  });
}

const plan = (value: EditTimeline, extra: object = {}) =>
  input(value, { elements: ELEMENTS, ...extra });

describe('framePlanAt: a group is only a folder', () => {
  it('draws exactly as outside any group, down to the bits', () => {
    const inside = layersAt(plan(cam(true)), 3000);
    const outside = layersAt(plan(cam(false)), 3000);
    expect(inside).toStrictEqual(outside);
    for (const [index, layer] of inside.entries()) {
      const other = outside[index]!;
      if (layer.kind !== 'element' || other.kind !== 'element')
        throw new Error('elements expected');
      expect(Object.is(layer.placement.opacity, other.placement.opacity)).toBe(true);
    }
  });

  it('needs no resolved boxes', () => {
    const value = cam(true);
    value.video[0]!.clips[0]!.transform.rect = null;
    expect(() => layersAt(plan(value), 3000)).not.toThrow();
  });
});

describe('framePlanAt: the draw order', () => {
  const tracks = (changes: { top?: number | null; own?: number | null }) =>
    timeline({
      groups: [videoGroup('g')],
      video: [
        videoTrack('bottom', [element('e0', 'one', 0, 1000)]),
        videoTrack('m1', [element('e1', 'two', 0, 1000)], { group: 'g' }),
        videoTrack('m2', [element('e2', 'two', 0, 1000)], {
          group: 'g',
          priority: changes.own ?? null,
        }),
        videoTrack('top', [element('e3', 'one', 0, 1000)], { priority: changes.top ?? null }),
      ],
    });
  const order = (value: EditTimeline) => layersAt(plan(value), 100).map((layer) => layer.track);

  it('draws by position when no priority is set: the higher track in front', () => {
    expect(order(tracks({}))).toEqual([0, 1, 2, 3]);
  });

  it("draws a positive priority in front of every track without one and a negative one behind, a member's included", () => {
    expect(order(tracks({ top: -1 }))).toEqual([3, 0, 1, 2]);
    expect(order(tracks({ own: -1 }))).toEqual([2, 0, 1, 3]);
    expect(order(tracks({ own: 1 }))).toEqual([0, 1, 3, 2]);
  });
});
