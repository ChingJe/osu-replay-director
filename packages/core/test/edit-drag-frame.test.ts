// Dragging a corner on the monitor scales a whole-frame layer (a failure effect, a card, a play)
// about the point the compositor scales it about: the centre of its clip's rectangle, else of the
// playfield (a failure effect, a play), or the frame's centre (a card). The drawn picture must
// then be the picture before, scaled about the anchor, also when the clip is scaled and turned.
import { onePlay } from '../src/edit/plays.ts';
import { DEFAULT_PLAYFIELD_SEED } from '../src/edit/playfield-look.ts';
import { CLASSIC_THEME } from '../src/theme/theme.ts';
import { describe, expect, it } from 'vitest';
import type { LayoutRect } from '../src/styles/reference-frame.ts';
import type { EditContext } from '../src/edit/ops/timeline-edit.ts';
import type { EditTimeline, VideoClip, Vec2 } from '../src/edit/edit-timeline.ts';
import { clipLayers, framePlanAt } from '../src/edit/frame-plan.ts';
import { applyEdit } from '../src/edit/ops/apply-edit.ts';
import { facts, fail, gameplay, scene, timeline, videoTrack } from './edit-fixtures.ts';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';

/** A playfield whose centre (960, 558) is not the frame's (960, 540). */
const PLAYFIELD: LayoutRect = { x: 384, y: 126, width: 1152, height: 864 };
const FACTS = facts({ failTime: 40_000 });
const CONTEXT: EditContext = {
  styles: BUILTIN_STYLES,
  boxOnStyleChange: () => 'keep' as const,
  keepsAspect: () => false,
  fallbackTheme: CLASSIC_THEME,
  fallbackSkin: DEFAULT_PLAYFIELD_SEED,
  facts: onePlay(FACTS),
  frameMs: 20,
  mediaLengths: new Map(),
  resolvedRects: new Map([['playfield', PLAYFIELD]]),
};
const AT = 10_500;

/**
 * The frame's corners as the compositor draws the layer of clip `id`: its own turn about the
 * clip's rectangle (the playfield's by default, the frame's centre for a card).
 */
function drawnCorners(line: EditTimeline, id: string, at: number): Vec2[] {
  const plan = framePlanAt(
    {
      timeline: line,
      facts: onePlay(FACTS),
      frameMs: CONTEXT.frameMs,
      offline: new Map(),
      resolvedRects: CONTEXT.resolvedRects,
    },
    at,
    at,
  );
  const layer = clipLayers(plan.layers).find((l) => l.clipId === id)!;
  if (layer.kind === 'element') throw new Error('whole-frame layer expected');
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
  ).map((corner) => turn(corner, about, placement.scale, placement.rotation, placement.position));
}

/** A time line of the clip, scaled and turned when `turned`. */
function build(clip: VideoClip, turned: boolean): EditTimeline {
  if (turned) {
    clip.transform.scale = { value: 1.5, keys: [] };
    clip.transform.rotation = { value: 20, keys: [] };
  }
  return timeline({ video: [videoTrack('t', [clip])] });
}

const cases: [string, () => VideoClip][] = [
  ['a failure effect', () => fail('c', 10_000, 3000)],
  ['a card', () => scene('c', 10_000, 3000)],
  ['a play', () => gameplay('c', 10_000, 10_000, 20_000)],
];

describe('a corner dragged on a whole-frame layer', () => {
  for (const [name, make] of cases) {
    for (const turned of [false, true]) {
      it(`scales ${name} about the anchor${turned ? ' when it is scaled and turned' : ''}`, () => {
        const before = build(make(), turned);
        const was = drawnCorners(before, 'c', AT);
        const anchor: Vec2 = [300, 200];
        const factor = 0.6;
        const result = applyEdit(
          before,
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

  it('moves a turned failure effect by the pointer’s move', () => {
    const before = build(fail('c', 10_000, 3000), true);
    const was = drawnCorners(before, 'c', AT);
    const result = applyEdit(
      before,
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
