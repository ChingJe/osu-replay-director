// Dragging a corner on the monitor scales a whole-frame layer (a failure effect, a card, a play)
// about the point the compositor scales it about: the centre of its clip's rectangle, else of the
// playfield (a failure effect, a play), or the frame's centre (a card). The drawn picture must
// then be the picture before, scaled about the anchor, also inside a group that scales and turns.
import { describe, expect, it } from 'vitest';
import type { LayoutRect } from '../src/layout/resolution.ts';
import type { EditContext } from '../src/edit/ops/timeline-edit.ts';
import type { EditTimeline, VideoClip, Vec2 } from '../src/edit/edit-timeline.ts';
import { framePlanAt } from '../src/edit/frame-plan.ts';
import { applyEdit } from '../src/edit/ops/apply-edit.ts';
import { facts, fail, gameplay, scene, timeline, videoGroup, videoTrack } from './edit-fixtures.ts';
import { LAYOUT } from './edit-ops-fixtures.ts';

/** A playfield whose centre (960, 558) is not the frame's (960, 540). */
const PLAYFIELD: LayoutRect = { x: 384, y: 126, width: 1152, height: 864 };
const FACTS = facts({ failTime: 40_000 });
const CONTEXT: EditContext = {
  facts: FACTS,
  frameMs: 20,
  mediaLengths: new Map(),
  resolvedRects: new Map([['playfield', PLAYFIELD]]),
};
const AT = 10_500;
const TURNED = { scale: { value: 1.5, keys: [] }, rotation: { value: 20, keys: [] } };

/** The frame's corners as the compositor draws the layer of clip `id`: own turn about the clip's rectangle (the playfield's by default, the frame's centre for a card), then the group's. */
function drawnCorners(line: EditTimeline, id: string, at: number): Vec2[] {
  const plan = framePlanAt(
    {
      timeline: line,
      facts: FACTS,
      frameMs: CONTEXT.frameMs,
      preview: false,
      offline: new Map(),
      elements: new Map(),
      resolvedRects: CONTEXT.resolvedRects,
      range: null,
    },
    at,
    at,
  );
  const layer = plan.layers.find((l) => 'clipId' in l && l.clipId === id)!;
  if (layer.kind === 'element' || layer.kind === 'cover')
    throw new Error('whole-frame layer expected');
  const { placement } = layer;
  const box =
    layer.kind === 'scene'
      ? { x: 0, y: 0, width: 1920, height: 1080 }
      : (placement.rect ?? PLAYFIELD);
  const about: Vec2 = [box.x + box.width / 2, box.y + box.height / 2];
  const turn = (point: Vec2, centre: Vec2, scale: number, degrees: number, by: Vec2): Vec2 => {
    const r = (degrees * Math.PI) / 180;
    const dx = point[0] - centre[0];
    const dy = point[1] - centre[1];
    return [
      centre[0] + by[0] + scale * (Math.cos(r) * dx - Math.sin(r) * dy),
      centre[1] + by[1] + scale * (Math.sin(r) * dx + Math.cos(r) * dy),
    ];
  };
  return (
    [
      [0, 0],
      [1920, 0],
      [1920, 1080],
      [0, 1080],
    ] as Vec2[]
  ).map((corner) => {
    const own = turn(corner, about, placement.scale, placement.rotation, placement.position);
    const { group } = placement;
    return group === null
      ? own
      : turn(own, group.pivot, group.scale, group.rotation, group.position);
  });
}

function build(clip: VideoClip, grouped: boolean): EditTimeline {
  const line = timeline({
    video: [videoTrack('t', [clip], { group: grouped ? 'g' : null })],
    groups: grouped ? [videoGroup('g', { adjust: { ...videoGroup('g').adjust, ...TURNED } })] : [],
  });
  return line;
}

const cases: [string, () => VideoClip][] = [
  ['a failure effect', () => fail('c', 10_000, 3000)],
  ['a card', () => scene('c', 10_000, 3000)],
  ['a play', () => gameplay('c', 10_000, 10_000, 20_000)],
];

describe('a corner dragged on a whole-frame layer', () => {
  for (const [name, make] of cases) {
    for (const grouped of [false, true]) {
      it(`scales ${name} about the anchor${grouped ? ' inside a group that scales and turns' : ''}`, () => {
        const before = build(make(), grouped);
        const was = drawnCorners(before, 'c', AT);
        const anchor: Vec2 = [300, 200];
        const factor = 0.6;
        const result = applyEdit(
          before,
          LAYOUT,
          { op: 'monitorDrag', clips: ['c'], at: AT, drag: { kind: 'scale', factor, anchor } },
          CONTEXT,
        );
        if (!result.ok) throw new Error(result.reason);
        const now = drawnCorners(result.timeline, 'c', AT);
        for (const [i, corner] of was.entries()) {
          expect(now[i]![0]).toBeCloseTo(anchor[0] + factor * (corner[0] - anchor[0]), 6);
          expect(now[i]![1]).toBeCloseTo(anchor[1] + factor * (corner[1] - anchor[1]), 6);
        }
      });
    }
  }

  it('moves a failure effect inside a group that scales and turns by the pointer’s move', () => {
    const before = build(fail('c', 10_000, 3000), true);
    const was = drawnCorners(before, 'c', AT);
    const result = applyEdit(
      before,
      LAYOUT,
      { op: 'monitorDrag', clips: ['c'], at: AT, drag: { kind: 'move', delta: [37, -21] } },
      CONTEXT,
    );
    if (!result.ok) throw new Error(result.reason);
    const now = drawnCorners(result.timeline, 'c', AT);
    for (const [i, corner] of was.entries()) {
      expect(now[i]![0]).toBeCloseTo(corner[0] + 37, 6);
      expect(now[i]![1]).toBeCloseTo(corner[1] - 21, 6);
    }
  });
});
