import { describe, expect, it } from 'vitest';
import type { AssetRef } from '../src/asset-refs.ts';
import type { EditTimeline, VideoGroup } from '../src/edit/edit-timeline.ts';
import { framePlanAt } from '../src/edit/frame-plan.ts';
import type { ElementType } from '../src/styles/element-types.ts';
import { element, gameplay, timeline, transform, videoGroup, videoTrack } from './edit-fixtures.ts';
import { input, layersAt, ofKind, ramp } from './edit-plan-fixtures.ts';

const ELEMENTS = new Map<string, { type: ElementType; asset: AssetRef | null }>([
  ['one', { type: 'text', asset: null }],
  ['two', { type: 'text', asset: null }],
]);
const RECT_ONE = { x: 0, y: 0, width: 100, height: 100 };
const RECT_TWO = { x: 200, y: 100, width: 100, height: 100 };

/** Two element tracks in group `cam`, boxes `RECT_ONE` and `RECT_TWO`; the second starts at `secondStart`. */
function cam(
  group: Partial<VideoGroup> = {},
  options: { secondStart?: number; grouped?: boolean } = {},
): EditTimeline {
  const grouped = options.grouped ?? true;
  const place = (id: string, rect: typeof RECT_ONE, start: number) =>
    element(id, id === 'c1' ? 'one' : 'two', start, 10_000, { transform: transform(rect) });
  return timeline({
    groups: grouped ? [videoGroup('cam', group)] : [],
    video: [
      videoTrack('t1', [place('c1', RECT_ONE, 0)], { group: grouped ? 'cam' : null }),
      videoTrack('t2', [place('c2', RECT_TWO, options.secondStart ?? 0)], {
        group: grouped ? 'cam' : null,
      }),
    ],
  });
}

const adjust = (changes: Partial<VideoGroup['adjust']>): Partial<VideoGroup> => ({
  adjust: { ...videoGroup('x').adjust, ...changes },
});

const plan = (value: EditTimeline, extra: object = {}) =>
  input(value, { elements: ELEMENTS, ...extra });

describe('framePlanAt: a group with nothing adjusted', () => {
  it('draws exactly as outside any group, down to the bits', () => {
    const inside = layersAt(plan(cam()), 3000);
    const outside = layersAt(plan(cam({}, { grouped: false })), 3000);
    expect(inside).toStrictEqual(outside);
    for (const [index, layer] of inside.entries()) {
      const other = outside[index]!;
      if (layer.kind !== 'element' || other.kind !== 'element')
        throw new Error('elements expected');
      expect(Object.is(layer.placement.opacity, other.placement.opacity)).toBe(true);
      expect(layer.placement.group).toBeNull();
    }
  });

  it('needs no resolved boxes: only a group that is turned or scaled asks for the pivot', () => {
    const value = cam({}, { grouped: true });
    value.video[0]!.clips[0]!.transform.rect = null;
    expect(() => layersAt(plan(value), 3000)).not.toThrow();
  });

  it('is also null while a keyframed adjustment is at its default', () => {
    const value = cam(
      adjust({
        scale: ramp([
          [2000, 1],
          [4000, 2],
        ]),
      }),
    );
    expect(ofKind(layersAt(plan(value), 1000), 'element')[0]!.placement.group).toBeNull();
    expect(ofKind(layersAt(plan(value), 4000), 'element')[0]!.placement.group).not.toBeNull();
  });
});

describe("framePlanAt: a group's adjustment", () => {
  it('turns a move of the group alone into a similarity', () => {
    const value = cam(adjust({ position: { value: [0, 20], keys: [] } }));
    expect(ofKind(layersAt(plan(value), 100), 'element')[0]!.placement.group).toEqual({
      pivot: [150, 100],
      position: [0, 20],
      scale: 1,
      rotation: 0,
    });
    const sideways = cam(adjust({ position: { value: [30, 0], keys: [] } }));
    expect(ofKind(layersAt(plan(sideways), 100), 'element')[0]!.placement.group).toMatchObject({
      position: [30, 0],
    });
    const turned = cam(adjust({ rotation: { value: -10, keys: [] } }));
    expect(ofKind(layersAt(plan(turned), 100), 'element')[0]!.placement.group).toMatchObject({
      rotation: -10,
    });
  });

  it("multiplies the group's opacity into each member's own, with no similarity", () => {
    const value = cam(adjust({ opacity: { value: 0.5, keys: [] } }));
    value.video[0]!.clips[0]!.transform.opacity = { value: 0.5, keys: [] };
    const [one, two] = ofKind(layersAt(plan(value), 100), 'element');
    expect(one!.placement.opacity).toBe(0.25);
    expect(two!.placement.opacity).toBe(0.5);
    expect(one!.placement.group).toBeNull();
  });

  it("turns and scales about the centre of the union of the members' boxes", () => {
    const value = cam(
      adjust({
        position: { value: [10, 20], keys: [] },
        scale: { value: 2, keys: [] },
        rotation: { value: 30, keys: [] },
      }),
    );
    const layers = ofKind(layersAt(plan(value), 100), 'element');
    const group = { pivot: [150, 100], position: [10, 20], scale: 2, rotation: 30 };
    expect(layers.map((layer) => layer.placement.group)).toEqual([group, group]);
    // The members' own placements are untouched.
    expect(layers[0]!.placement).toMatchObject({ rect: RECT_ONE, scale: 1, rotation: 0 });
  });

  it('moves the pivot when a member appears or disappears', () => {
    const value = cam(adjust({ scale: { value: 2, keys: [] } }), { secondStart: 500 });
    const pivotAt = (t: number) =>
      ofKind(layersAt(plan(value), t), 'element')[0]!.placement.group!.pivot;
    expect(pivotAt(499)).toEqual([50, 50]);
    expect(pivotAt(500)).toEqual([150, 100]);
    expect(pivotAt(9999)).toEqual([150, 100]);
    // The first member ends at 10 000, the second at 10 500: the pivot goes to the second's centre.
    expect(pivotAt(10_000)).toEqual([250, 150]);
  });

  it('keeps a fixed pivot wherever the members are, and with no member at all', () => {
    const fixed = cam(adjust({ pivot: [12, 34], scale: { value: 2, keys: [] } }), {
      secondStart: 500,
    });
    expect(ofKind(layersAt(plan(fixed), 100), 'element')[0]!.placement.group!.pivot).toEqual([
      12, 34,
    ]);
    expect(ofKind(layersAt(plan(fixed), 600), 'element')[0]!.placement.group!.pivot).toEqual([
      12, 34,
    ]);
  });

  it('counts a hidden member in the pivot, in the preview too, though it does not draw there', () => {
    const value = cam(adjust({ scale: { value: 2, keys: [] } }));
    value.video[1]!.hidden = true;
    const exported = ofKind(layersAt(plan(value, { preview: false }), 100), 'element');
    const previewed = ofKind(layersAt(plan(value, { preview: true }), 100), 'element');
    expect(exported).toHaveLength(2);
    expect(previewed).toHaveLength(1);
    expect(previewed[0]).toStrictEqual(exported[0]);
    expect(exported[0]!.placement.group!.pivot).toEqual([150, 100]);
  });

  it('gives every member of the group the same pivot, also those that left its place in the draw order', () => {
    const value = cam(adjust({ scale: { value: 2, keys: [] } }));
    value.video[1]!.priority = -5;
    const layers = ofKind(layersAt(plan(value), 100), 'element');
    expect(layers.map((layer) => layer.track)).toEqual([1, 0]);
    expect(layers.map((layer) => layer.placement.group?.pivot)).toEqual([
      [150, 100],
      [150, 100],
    ]);
  });

  it("uses the video time, not the clip time, for the group's keyframes", () => {
    const value = cam(
      adjust({
        scale: ramp([
          [0, 1],
          [2000, 3],
        ]),
        opacity: ramp([
          [0, 0],
          [2000, 1],
        ]),
      }),
      {
        secondStart: 1000,
      },
    );
    const [one, two] = ofKind(layersAt(plan(value), 1000), 'element');
    expect(one!.placement.group!.scale).toBe(2);
    expect(one!.placement.opacity).toBe(0.5);
    // The second clip is at its own time 0 and gets the same group values.
    expect(two!.placement.group!.scale).toBe(2);
    expect(two!.placement.opacity).toBe(0.5);
  });

  it("evaluates a subframe at its own time: the group's values, the pivot and the members' own", () => {
    const value = cam(
      adjust({
        scale: ramp([
          [0, 1],
          [2000, 3],
        ]),
        rotation: ramp([
          [0, 0],
          [2000, 40],
        ]),
        position: {
          value: [0, 0],
          keys: [
            { id: 'p0', at: 0, value: [0, 0], curve: [0, 0, 1, 1] },
            { id: 'p1', at: 2000, value: [100, 60], curve: [0, 0, 1, 1] },
          ],
        },
        opacity: ramp([
          [0, 1],
          [2000, 0],
        ]),
      }),
    );
    // The first member moves right by 400 over 2000 ms, so the union (and the pivot) moves too.
    value.video[0]!.clips[0]!.transform.position = {
      value: [0, 0],
      keys: [
        { id: 'm0', at: 0, value: [0, 0], curve: [0, 0, 1, 1] },
        { id: 'm1', at: 2000, value: [-400, 0], curve: [0, 0, 1, 1] },
      ],
    };
    value.video[0]!.clips[0]!.transform.opacity = ramp([
      [0, 1],
      [2000, 0],
    ]);
    // The frame is at 1000; its subframe at 1500.
    const [one] = ofKind(framePlanAt(plan(value), 1500, 1000).layers, 'element');
    expect(one!.placement.group).toEqual({
      // Box one is at x = -300…-200 by then (union with box two: -300…300, 0…200).
      pivot: [0, 100],
      position: [75, 45],
      scale: 2.5,
      rotation: 30,
    });
    expect(one!.placement.position).toEqual([-300, 0]);
    expect(one!.placement.opacity).toBeCloseTo(0.25 * 0.25, 12);
  });

  it('leaves out a disabled group and, in the preview, a hidden one', () => {
    expect(layersAt(plan(cam({ disabled: true })), 100)).toEqual([]);
    expect(layersAt(plan(cam({ hidden: true }), { preview: true }), 100)).toEqual([]);
    expect(layersAt(plan(cam({ hidden: true }), { preview: false }), 100)).toHaveLength(2);
  });

  it('refuses a pivot it cannot work out when a box is not resolved', () => {
    const value = cam(adjust({ scale: { value: 2, keys: [] } }));
    value.video[0]!.clips[0]!.transform.rect = null;
    expect(() => layersAt(plan(value), 100)).toThrow(RangeError);
    const resolved = plan(value, { resolvedRects: new Map([['one', RECT_ONE]]) });
    expect(ofKind(layersAt(resolved, 100), 'element')[0]!.placement.group!.pivot).toEqual([
      150, 100,
    ]);
  });

  it('applies to playfield clips with the playfield box', () => {
    const value = timeline({
      groups: [videoGroup('g', adjust({ rotation: { value: 90, keys: [] } }))],
      video: [videoTrack('main', [gameplay('p', 0, 0, 5000)], { group: 'g' })],
    });
    const resolved = input(value, {
      resolvedRects: new Map([['playfield', { x: 100, y: 50, width: 400, height: 300 }]]),
    });
    expect(ofKind(layersAt(resolved, 100), 'play')[0]!.placement.group).toEqual({
      pivot: [300, 200],
      position: [0, 0],
      scale: 1,
      rotation: 90,
    });
  });
});

describe('framePlanAt: the draw order', () => {
  const tracks = (changes: {
    top?: number | null;
    groupPriority?: number | null;
    own?: number | null;
  }) =>
    timeline({
      groups: [videoGroup('g', { priority: changes.groupPriority ?? null })],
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

  it('draws a positive priority in front of every track without one and a negative one behind', () => {
    expect(order(tracks({ top: -1 }))).toEqual([3, 0, 1, 2]);
    expect(order(tracks({ groupPriority: 1 }))).toEqual([0, 3, 1, 2]);
    expect(order(tracks({ groupPriority: -1 }))).toEqual([1, 2, 0, 3]);
  });

  it("lets a member's own priority take it out of its group's place", () => {
    expect(order(tracks({ groupPriority: 1, own: -1 }))).toEqual([2, 0, 3, 1]);
  });
});
