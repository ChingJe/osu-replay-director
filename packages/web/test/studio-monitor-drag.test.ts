/**
 * The drags of the monitor as edits: a move snaps to the frame and the other boxes, a corner
 * scales about the corner across (one clip) or the centre of the shared box (several), and where
 * the edits land in the project: the dragged clip follows the pointer, a locked clip stays, one
 * drag is one step and an animated value gets a keyframe.
 */
import type { EditTimeline, TimelineEdit, VideoClip } from '@ord/core/edit';
import { describe, expect, it } from 'vitest';
import {
  clampedTo,
  factorOf,
  movedBy,
  opposite,
  scaledTo,
  tidy,
} from '../src/studio/monitor/monitor-gesture.ts';
import { nudgeClips } from '../src/studio/monitor/monitor-nudge.ts';
import { clipsOnPicture } from '../src/studio/monitor/monitor-pick.ts';
import type { PickTarget } from '../src/studio/monitor/monitor-pick.ts';
import { moveClips, scaleClips, sizeClip } from '../src/studio/monitor/monitor-sessions.ts';
import { pictureSpot } from '../src/studio/monitor/pick-surface.ts';
import { snapLines } from '../src/geometry/snapping.ts';
import { REFERENCE_FRAMES } from '@ord/core';
import { FACTS, newTimeline } from './project-fixtures.ts';
import { newState, project, T, targetsOf } from './monitor-fixtures.ts';

const FRAME = REFERENCE_FRAMES.horizontal;

function clipOf(timeline: EditTimeline, elementId: string): VideoClip & { kind: 'element' } {
  for (const track of timeline.video) {
    for (const clip of track.clips) {
      if (clip.kind === 'element' && clip.type === elementId) return clip;
    }
  }
  throw new Error(`No clip of ${elementId}`);
}

describe('the numbers of a drag', () => {
  it('keeps the pointer inside the frame of the video', () => {
    const { horizontal, vertical } = REFERENCE_FRAMES;
    expect(clampedTo({ x: 1500, y: 2500 }, vertical)).toEqual({ x: 1080, y: 1920 });
    expect(clampedTo({ x: -5, y: 1500 }, vertical)).toEqual({ x: 0, y: 1500 });
    expect(clampedTo({ x: 1500, y: 2500 }, horizontal)).toEqual({ x: 1500, y: 1080 });
  });

  it('snaps a moved box to the frame’s centre and edges, or to nothing', () => {
    const box = { x: 100, y: 100, width: 200, height: 100 };
    const lines = snapLines([], FRAME);
    // The left edge 5 px short of the frame's left edge: the box goes there.
    const snapped = movedBy(box, { x: -95, y: 0 }, lines);
    expect(snapped.delta.x).toBe(-100);
    expect(snapped.guides).toContainEqual({ axis: 'x', at: 0 });
    // Snapping off (Alt) moves by the pointer, tidied to hundredths.
    expect(movedBy(box, { x: -95.123456, y: 3.456789 }, null)).toEqual({
      delta: { x: -95.12, y: 3.46 },
      guides: [],
    });
    expect(tidy(1.005)).toBeCloseTo(1, 1);
  });

  it('scales by how far the pointer went along the corner’s diagonal, never flipping', () => {
    const anchor = { x: 100, y: 100 };
    const corner = { x: 300, y: 200 };
    expect(factorOf(anchor, corner, corner)).toBe(1);
    expect(factorOf(anchor, corner, { x: 500, y: 300 })).toBe(2);
    // Off the diagonal only the part along it counts.
    expect(factorOf(anchor, corner, { x: 300, y: 300 })).toBeCloseTo(
      (200 * 200 + 200 * 100) / 50_000,
    );
    // Past the anchor it stops at the least factor.
    expect(factorOf(anchor, corner, { x: 0, y: 0 })).toBe(0.01);
    expect(opposite('nw')).toBe('se');
    expect(opposite('ne')).toBe('sw');
  });

  it('pulls the moving corner onto a line by changing the factor', () => {
    const anchor = { x: 100, y: 100 };
    const corner = { x: 300, y: 200 };
    const lines = snapLines([], FRAME);
    // Factor 4.7 puts the corner at x 1040: 80 from the centre line, so nothing snaps.
    expect(scaledTo(anchor, corner, 4.7, lines).factor).toBe(4.7);
    // Factor 4.2 puts it at 940, 20 from the centre; 4.3 at 960: on it.
    const near = scaledTo(anchor, corner, 4.2975, lines);
    expect(near.factor).toBeCloseTo(4.3, 9);
    expect(near.guides).toContainEqual({ axis: 'x', at: 960 });
    expect(scaledTo(anchor, corner, 4.2975, null)).toEqual({ factor: 4.2975, guides: [] });
  });

  it('finds the point of a picture under a point of its box, for each fit', () => {
    const picture = { width: 100, height: 50 };
    const box = { width: 400, height: 400 };
    // Contained: 400×200 in the middle, bars above and below.
    expect(pictureSpot({ ...box, x: 200, y: 200 }, picture, 'contain')).toEqual({ x: 50, y: 25 });
    expect(pictureSpot({ ...box, x: 200, y: 50 }, picture, 'contain')).toBeNull();
    // Covered: 800×400 about the middle, its left part cut off.
    expect(pictureSpot({ ...box, x: 0, y: 200 }, picture, 'cover')).toEqual({ x: 25, y: 25 });
    // Stretched: the whole box is the picture.
    expect(pictureSpot({ ...box, x: 100, y: 100 }, picture, 'fill')).toEqual({ x: 25, y: 12.5 });
    expect(pictureSpot({ ...box, x: 400, y: 0 }, picture, 'fill')).toBeNull();
  });
});

describe('a drag of clips as edits of the time line', () => {
  it('moves by the pointer, from where the drag began, and is one step', () => {
    const timeline = newTimeline(undefined, FACTS);
    const state = newState(project(timeline));
    const pp = clipOf(timeline, 'pp');
    const targets = targetsOf(timeline);
    const session = moveClips(targets, [pp.id], T, { x: 1800, y: 150 }, FRAME)!;
    expect(session.label).toBe('Position of pp counter');
    for (const dx of [-10, -40, -97]) {
      const { edit } = session.edit({ x: 1800 + dx, y: 150 + 20 }, false);
      expect(state.previewEdit(edit).ok).toBe(true);
    }
    // The last pointer position alone decides.
    expect(clipOf(state.timeline, 'pp').transform.position.value).toEqual([-97, 20]);
    state.finish(session.label);
    expect(state.undoLabel).toContain('Position');
    state.undo();
    expect(clipOf(state.timeline, 'pp').transform.position.value).toEqual([0, 0]);
  });

  it('keeps a scaled and turned clip in a group under the pointer', () => {
    const timeline = newTimeline(undefined, FACTS);
    const pp = clipOf(timeline, 'pp');
    pp.transform.scale.value = 1.5;
    pp.transform.rotation.value = 20;
    expect(timeline.groups.some((g) => g.id === 'widgets')).toBe(true);
    const state = newState(project(timeline));
    const targets = targetsOf(timeline);
    const before = targets.find((t) => t.clipId === pp.id)!;
    const centre = (t: PickTarget) => ({
      x: (t.quad[0].x + t.quad[2].x) / 2,
      y: (t.quad[0].y + t.quad[2].y) / 2,
    });
    const from = centre(before);
    const session = moveClips(targets, [pp.id], T, from, FRAME)!;
    const to = { x: from.x - 130, y: from.y + 70 };
    const { edit } = session.edit(to, false);
    expect(state.previewEdit(edit).ok).toBe(true);
    const after = targetsOf(state.timeline).find((t) => t.clipId === pp.id)!;
    // Where the clip is drawn is where the pointer went, to well under a pixel.
    expect(centre(after).x).toBeCloseTo(to.x, 1);
    expect(centre(after).y).toBeCloseTo(to.y, 1);
  });

  it('scales a clip about the corner across, and several about their shared centre', () => {
    const timeline = newTimeline(undefined, FACTS);
    const state = newState(project(timeline));
    const pp = clipOf(timeline, 'pp');
    const targets = targetsOf(timeline);
    const target = targets.find((t) => t.clipId === pp.id)!;
    // pp: 190×40 at (1710, 134). The south-east corner drags; the north-west corner stays.
    const se = target.quad[2];
    const one = scaleClips(targets, [pp.id], T, 'se', se, FRAME)!;
    const { edit } = one.edit(
      { x: se.x + (se.x - 1710) * 0.5, y: se.y + (se.y - 134) * 0.5 },
      false,
    );
    expect(edit).toMatchObject({ op: 'monitorDrag', drag: { kind: 'scale', anchor: [1710, 134] } });
    expect((edit as Extract<TimelineEdit, { op: 'monitorDrag' }>).drag).toMatchObject({
      factor: 1.5,
    });
    expect(state.previewEdit(edit).ok).toBe(true);
    const grown = targetsOf(state.timeline).find((t) => t.clipId === pp.id)!;
    expect(grown.quad[0].x).toBeCloseTo(1710, 6);
    expect(grown.quad[0].y).toBeCloseTo(134, 6);
    expect(grown.quad[2].x).toBeCloseTo(1710 + 190 * 1.5, 6);
    // Two clips: about the middle of the box around both.
    const keys = clipOf(timeline, 'keys');
    const both = scaleClips(targets, [pp.id, keys.id], T, 'se', { x: 1900, y: 540 }, FRAME)!;
    const edit2 = both.edit({ x: 1900, y: 540 }, false).edit as Extract<
      TimelineEdit,
      { op: 'monitorDrag' }
    >;
    expect(edit2.clips).toEqual([pp.id, keys.id]);
    expect(edit2.drag).toMatchObject({ kind: 'scale', factor: 1 });
  });

  it('sizes an element by its bottom-right corner, with no keyframe, and the corner follows the pointer', () => {
    const timeline = newTimeline(undefined, FACTS);
    const pp = clipOf(timeline, 'pp');
    pp.transform.position.keys = [
      { id: 'k1', at: 0, value: [0, 0], curve: [0, 0, 1, 1] },
      { id: 'k2', at: 4000, value: [100, 0], curve: [0, 0, 1, 1] },
    ];
    const state = newState(project(timeline));
    const at = pp.start + 2000;
    const targets = targetsOf(timeline, at);
    const before = targets.find((t) => t.clipId === pp.id)!;
    const grabbed = before.quad[2];
    const session = sizeClip(targets, pp.id, at, grabbed, FRAME)!;
    expect(session.label).toBe('Size of pp counter');
    const to = { x: grabbed.x + 33, y: grabbed.y - 12 };
    const { edit } = session.edit(to, false);
    expect(edit).toMatchObject({ op: 'monitorDrag', drag: { kind: 'size' } });
    expect(state.previewEdit(edit).ok).toBe(true);
    const grown = clipOf(state.timeline, 'pp');
    // No keyframe was added; the rectangle is set and the position is not touched.
    expect(grown.transform.position.keys).toHaveLength(2);
    expect(grown.transform.rect).not.toBeNull();
    const after = targetsOf(state.timeline, at).find((t) => t.clipId === pp.id)!;
    // The corner that was grabbed is where the pointer went.
    expect(after.quad[2].x).toBeCloseTo(to.x, 0);
    expect(after.quad[2].y).toBeCloseTo(to.y, 0);
  });

  for (const [scale, degrees] of [
    [2, 0],
    [0.5, 0],
    [1, 30],
    [1.5, 30],
  ] as const) {
    it(`keeps the top-left corner still and the grabbed one under the pointer at scale ${scale}, turned ${degrees}°`, () => {
      const timeline = newTimeline(undefined, FACTS);
      const pp = clipOf(timeline, 'pp');
      pp.transform.scale.value = scale;
      pp.transform.rotation.value = degrees;
      const state = newState(project(timeline));
      const targets = targetsOf(timeline);
      const before = targets.find((t) => t.clipId === pp.id)!;
      const grabbed = before.quad[2];
      const session = sizeClip(targets, pp.id, T, grabbed, FRAME)!;
      const to = { x: grabbed.x + 25, y: grabbed.y + 12 };
      expect(state.previewEdit(session.edit(to, false).edit).ok).toBe(true);
      const after = targetsOf(state.timeline).find((t) => t.clipId === pp.id)!;
      expect(after.quad[0].x).toBeCloseTo(before.quad[0].x, 1);
      expect(after.quad[0].y).toBeCloseTo(before.quad[0].y, 1);
      expect(after.quad[2].x).toBeCloseTo(to.x, 1);
      expect(after.quad[2].y).toBeCloseTo(to.y, 1);
    });
  }

  it('reads the pointer along the sides of a scaled and turned box', () => {
    const timeline = newTimeline(undefined, FACTS);
    const pp = clipOf(timeline, 'pp');
    pp.transform.scale.value = 2;
    pp.transform.rotation.value = 90;
    const targets = targetsOf(timeline);
    const corner = targets.find((t) => t.clipId === pp.id)!.quad[2];
    const session = sizeClip(targets, pp.id, T, corner, FRAME)!;
    // Turned a quarter and doubled: a pointer move of 20 px to the right is 10 px against the
    // box's own height direction (it points left now), and none along its width.
    const drag = (
      session.edit({ x: corner.x + 20, y: corner.y }, false).edit as Extract<
        TimelineEdit,
        { op: 'monitorDrag' }
      >
    ).drag as { delta: [number, number] };
    expect(drag.delta[0]).toBeCloseTo(0, 6);
    expect(drag.delta[1]).toBeCloseTo(-10, 6);
  });

  it('snaps the sized corner to the frame’s edge unless snapping is off', () => {
    const timeline = newTimeline(undefined, FACTS);
    const pp = clipOf(timeline, 'pp');
    const targets = targetsOf(timeline);
    const corner = targets.find((t) => t.clipId === pp.id)!.quad[2];
    const session = sizeClip(targets, pp.id, T, corner, FRAME)!;
    // 5 px short of the frame's right edge (x = 1920): the corner goes there.
    const pointer = { x: 1915, y: corner.y };
    const snapped = session.edit(pointer, true);
    expect(snapped.guides).toContainEqual({ axis: 'x', at: 1920 });
    const free = session.edit(pointer, false);
    expect(free.guides).toEqual([]);
    const dx = (e: { edit: TimelineEdit }) =>
      (e.edit as Extract<TimelineEdit, { op: 'monitorDrag' }>).drag as { delta: [number, number] };
    expect(dx(snapped).delta[0]).toBeCloseTo(1920 - corner.x, 1);
    expect(dx(free).delta[0]).toBeCloseTo(1915 - corner.x, 1);
  });

  it('has no size for a layer that is not an element', () => {
    const timeline = newTimeline(undefined, FACTS);
    const play = targetsOf(timeline).find((t) => t.kind !== 'element')!;
    expect(sizeClip(targetsOf(timeline), play.clipId, T, { x: 0, y: 0 }, FRAME)).toBeNull();
  });

  it('leaves a locked clip where it is and moves the rest', () => {
    const timeline = newTimeline(undefined, FACTS);
    const pp = clipOf(timeline, 'pp');
    const keys = clipOf(timeline, 'keys');
    timeline.video.find((t) => t.clips.some((c) => c.id === keys.id))!.locked = true;
    const state = newState(project(timeline));
    const targets = targetsOf(timeline);
    const session = moveClips(targets, [pp.id, keys.id], T, { x: 0, y: 0 }, FRAME)!;
    expect(session.label).toBe('Position of 2 items');
    expect(state.previewEdit(session.edit({ x: 30, y: 10 }, false).edit).ok).toBe(true);
    expect(clipOf(state.timeline, 'pp').transform.position.value).toEqual([30, 10]);
    expect(clipOf(state.timeline, 'keys').transform.position.value).toEqual([0, 0]);
  });

  it('sets a keyframe at the playhead for an animated position', () => {
    const timeline = newTimeline(undefined, FACTS);
    const pp = clipOf(timeline, 'pp');
    pp.transform.position.keys = [
      { id: 'k1', at: 0, value: [0, 0], curve: [0, 0, 1, 1] },
      { id: 'k2', at: 4000, value: [100, 0], curve: [0, 0, 1, 1] },
    ];
    const state = newState(project(timeline));
    const at = pp.start + 2000;
    const targets = targetsOf(timeline, at);
    const session = moveClips(targets, [pp.id], at, { x: 1800, y: 150 }, FRAME)!;
    expect(state.previewEdit(session.edit({ x: 1820, y: 150 }, false).edit).ok).toBe(true);
    const keys = clipOf(state.timeline, 'pp').transform.position.keys;
    expect(keys).toHaveLength(3);
    // The value at the middle was (50, 0); the drag adds 20 to it.
    expect(keys.find((k) => k.at === 2000)!.value).toEqual([70, 0]);
  });

  it('reports a drag the playhead is not on, and does not change the project', () => {
    const timeline = newTimeline(undefined, FACTS);
    const state = newState(project(timeline));
    const pp = clipOf(timeline, 'pp');
    const outcome = state.previewEdit({
      op: 'monitorDrag',
      clips: [pp.id],
      at: 1,
      drag: { kind: 'move', delta: [5, 5] },
    });
    expect(outcome.ok).toBe(false);
    expect(state.dragging).toBe(false);
  });
});

describe('the arrow keys', () => {
  it('move the clips on the picture even when the selection holds one that is not', () => {
    const timeline = newTimeline(undefined, FACTS);
    const state = newState(project(timeline));
    const pp = clipOf(timeline, 'pp');
    const keys = clipOf(timeline, 'keys');
    // The results card is not on the picture at the playhead, and neither is a sound.
    const selection = [pp.id, 'results', keys.id, 'no-such-clip'];
    const targets = targetsOf(timeline);
    // Whole, the edit is refused.
    expect(state.previewEdit(nudgeClips(selection, T, 1, 0)).ok).toBe(false);
    const here = clipsOnPicture(targets, selection);
    expect(here).toEqual([pp.id, keys.id]);
    expect(state.previewEdit(nudgeClips(here, T, 1, 0)).ok).toBe(true);
    expect(clipOf(state.timeline, 'pp').transform.position.value).toEqual([1, 0]);
    expect(clipOf(state.timeline, 'keys').transform.position.value).toEqual([1, 0]);
    // Nothing on the picture: nothing to move.
    expect(clipsOnPicture(targets, ['results'])).toEqual([]);
  });
});
