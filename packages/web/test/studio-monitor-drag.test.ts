/**
 * The drags of the monitor as edits: a move snaps to the frame and the other boxes, a corner
 * scales about the corner across (one clip) or the centre of the shared box (several), a group's
 * box moves or scales its adjustments, and where the edits land in the project: the dragged clip
 * follows the pointer through its group's scale and turn, a locked clip stays, one drag is one
 * step and an animated value gets a keyframe.
 */
import { defaultLayout } from '@ord/core';
import type { LayoutRect, VideoLayout } from '@ord/core';
import { framePlanAt } from '@ord/core/edit';
import type { EditTimeline, TimelineEdit, VideoClip } from '@ord/core/edit';
import { describe, expect, it } from 'vitest';
import { factorOf, movedBy, opposite, scaledTo, tidy } from '../src/studio/monitor-gesture.ts';
import { nudgeClips } from '../src/studio/monitor-nudge.ts';
import { clipsOnPicture, pickTargets } from '../src/studio/monitor-pick.ts';
import type { PickTarget } from '../src/studio/monitor-pick.ts';
import {
  moveClips,
  moveGroup,
  movePivot,
  scaleClips,
  scaleGroup,
} from '../src/studio/monitor-sessions.ts';
import type { GroupDrag } from '../src/studio/monitor-sessions.ts';
import { pictureSpot } from '../src/studio/pick-surface.ts';
import { snapLines } from '../src/studio/snapping.ts';
import { elementNames } from '../src/studio/timeline/labels.ts';
import { FACTS, newTimeline } from './project-fixtures.ts';
import { StudioState } from '../src/studio/studio-state.ts';
import type { StudioProject } from '../src/studio/project.ts';

const T = 12_000;

function rectsOf(layout: VideoLayout): Map<string, LayoutRect> {
  return new Map<string, LayoutRect>([
    ['playfield', { x: 384, y: 126, width: 1152, height: 864 }],
    ...layout.elements.map((e): [string, LayoutRect] => [
      e.id,
      e.rect ?? { x: 100, y: 800, width: 300, height: 100 },
    ]),
  ]);
}

function targetsOf(layout: VideoLayout, timeline: EditTimeline, at = T): PickTarget[] {
  const rects = rectsOf(layout);
  const plan = framePlanAt(
    {
      timeline,
      facts: FACTS,
      preview: true,
      frameMs: 1000 / 60,
      elements: new Map(layout.elements.map((e) => [e.id, { type: e.type, asset: null }])),
      offline: new Map(),
      resolvedRects: rects,
    },
    at,
    at,
  );
  return pickTargets({
    plan,
    timeline,
    names: elementNames(layout),
    resolvedRects: rects,
    cardFade: () => 1,
  });
}

function project(layout: VideoLayout, timeline: EditTimeline): StudioProject {
  return {
    layout,
    theme: null,
    scenes: {} as StudioProject['scenes'],
    timeline,
    inOut: { in: null, out: null },
    presetId: null,
    edited: false,
    thumbnail: {} as StudioProject['thumbnail'],
    thumbnailSource: { kind: 'project' },
    youtube: {} as StudioProject['youtube'],
  };
}

/** A studio state whose edits know where everything is drawn (a group's pivot needs it). */
function newState(project: StudioProject): StudioState {
  return new StudioState(project, () => ({
    facts: FACTS,
    frameMs: 1000 / 60,
    mediaLengths: new Map(),
    resolvedRects: rectsOf(project.layout),
  }));
}

function clipOf(timeline: EditTimeline, elementId: string): VideoClip & { kind: 'element' } {
  for (const track of timeline.video) {
    for (const clip of track.clips) {
      if (clip.kind === 'element' && clip.elementId === elementId) return clip;
    }
  }
  throw new Error(`No clip of ${elementId}`);
}

describe('the numbers of a drag', () => {
  it('snaps a moved box to the frame’s centre and edges, or to nothing', () => {
    const box = { x: 100, y: 100, width: 200, height: 100 };
    const lines = snapLines([]);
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
    const lines = snapLines([]);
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
    expect(pictureSpot({ ...box, x: 100, y: 100 }, picture, 'stretch')).toEqual({ x: 25, y: 12.5 });
    expect(pictureSpot({ ...box, x: 400, y: 0 }, picture, 'stretch')).toBeNull();
  });
});

describe('a drag of clips as edits of the time line', () => {
  const layout = defaultLayout();

  it('moves by the pointer, from where the drag began, and is one step', () => {
    const timeline = newTimeline(layout, FACTS);
    const state = newState(project(layout, timeline));
    const pp = clipOf(timeline, 'pp');
    const targets = targetsOf(layout, timeline);
    const session = moveClips(targets, [pp.id], T, { x: 1800, y: 150 })!;
    expect(session.label).toBe('Move pp counter');
    for (const dx of [-10, -40, -97]) {
      const { edit } = session.edit({ x: 1800 + dx, y: 150 + 20 }, false);
      expect(state.previewEdit(edit).ok).toBe(true);
    }
    // The last pointer position alone decides.
    expect(clipOf(state.timeline, 'pp').transform.position.value).toEqual([-97, 20]);
    state.finish(session.label);
    expect(state.undoLabel).toContain('Move');
    state.undo();
    expect(clipOf(state.timeline, 'pp').transform.position.value).toEqual([0, 0]);
  });

  it('keeps a clip in a scaled and turned group under the pointer', () => {
    const timeline = newTimeline(layout, FACTS);
    const group = timeline.groups.find((g) => g.id === 'widgets')!;
    if (group.kind !== 'video') throw new Error('video group expected');
    group.adjust.scale.value = 1.5;
    group.adjust.rotation.value = 20;
    const state = newState(project(layout, timeline));
    const pp = clipOf(timeline, 'pp');
    const targets = targetsOf(layout, timeline);
    const before = targets.find((t) => t.clipId === pp.id)!;
    const centre = (t: PickTarget) => ({
      x: (t.quad[0].x + t.quad[2].x) / 2,
      y: (t.quad[0].y + t.quad[2].y) / 2,
    });
    const from = centre(before);
    const session = moveClips(targets, [pp.id], T, from)!;
    const to = { x: from.x - 130, y: from.y + 70 };
    const { edit } = session.edit(to, false);
    expect(state.previewEdit(edit).ok).toBe(true);
    const after = targetsOf(layout, state.timeline).find((t) => t.clipId === pp.id)!;
    // Where the clip is drawn is where the pointer went, to well under a pixel.
    expect(centre(after).x).toBeCloseTo(to.x, 1);
    expect(centre(after).y).toBeCloseTo(to.y, 1);
  });

  it('scales a clip about the corner across, and several about their shared centre', () => {
    const timeline = newTimeline(layout, FACTS);
    const state = newState(project(layout, timeline));
    const pp = clipOf(timeline, 'pp');
    const targets = targetsOf(layout, timeline);
    const target = targets.find((t) => t.clipId === pp.id)!;
    // pp: 190×40 at (1710, 134). The south-east corner drags; the north-west corner stays.
    const se = target.quad[2];
    const one = scaleClips(targets, [pp.id], T, 'se', se)!;
    const { edit } = one.edit(
      { x: se.x + (se.x - 1710) * 0.5, y: se.y + (se.y - 134) * 0.5 },
      false,
    );
    expect(edit).toMatchObject({ op: 'monitorDrag', drag: { kind: 'scale', anchor: [1710, 134] } });
    expect((edit as Extract<TimelineEdit, { op: 'monitorDrag' }>).drag).toMatchObject({
      factor: 1.5,
    });
    expect(state.previewEdit(edit).ok).toBe(true);
    const grown = targetsOf(layout, state.timeline).find((t) => t.clipId === pp.id)!;
    expect(grown.quad[0].x).toBeCloseTo(1710, 6);
    expect(grown.quad[0].y).toBeCloseTo(134, 6);
    expect(grown.quad[2].x).toBeCloseTo(1710 + 190 * 1.5, 6);
    // Two clips: about the middle of the box around both.
    const keys = clipOf(timeline, 'keys');
    const both = scaleClips(targets, [pp.id, keys.id], T, 'se', { x: 1900, y: 540 })!;
    const edit2 = both.edit({ x: 1900, y: 540 }, false).edit as Extract<
      TimelineEdit,
      { op: 'monitorDrag' }
    >;
    expect(edit2.clips).toEqual([pp.id, keys.id]);
    expect(edit2.drag).toMatchObject({ kind: 'scale', factor: 1 });
  });

  it('leaves a locked clip where it is and moves the rest', () => {
    const timeline = newTimeline(layout, FACTS);
    const pp = clipOf(timeline, 'pp');
    const keys = clipOf(timeline, 'keys');
    timeline.video.find((t) => t.clips.some((c) => c.id === keys.id))!.locked = true;
    const state = newState(project(layout, timeline));
    const targets = targetsOf(layout, timeline);
    const session = moveClips(targets, [pp.id, keys.id], T, { x: 0, y: 0 })!;
    expect(session.label).toBe('Move 2 items');
    expect(state.previewEdit(session.edit({ x: 30, y: 10 }, false).edit).ok).toBe(true);
    expect(clipOf(state.timeline, 'pp').transform.position.value).toEqual([30, 10]);
    expect(clipOf(state.timeline, 'keys').transform.position.value).toEqual([0, 0]);
  });

  it('sets a keyframe at the playhead for an animated position', () => {
    const timeline = newTimeline(layout, FACTS);
    const pp = clipOf(timeline, 'pp');
    pp.transform.position.keys = [
      { id: 'k1', at: 0, value: [0, 0], curve: [0, 0, 1, 1] },
      { id: 'k2', at: 4000, value: [100, 0], curve: [0, 0, 1, 1] },
    ];
    const state = newState(project(layout, timeline));
    const at = pp.start + 2000;
    const targets = targetsOf(layout, timeline, at);
    const session = moveClips(targets, [pp.id], at, { x: 1800, y: 150 })!;
    expect(state.previewEdit(session.edit({ x: 1820, y: 150 }, false).edit).ok).toBe(true);
    const keys = clipOf(state.timeline, 'pp').transform.position.keys;
    expect(keys).toHaveLength(3);
    // The value at the middle was (50, 0); the drag adds 20 to it.
    expect(keys.find((k) => k.at === 2000)!.value).toEqual([70, 0]);
  });

  it('reports a drag the playhead is not on, and does not change the project', () => {
    const timeline = newTimeline(layout, FACTS);
    const state = newState(project(layout, timeline));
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

describe('a drag of a group', () => {
  const layout = defaultLayout();

  it('moves the group’s position by the pointer and scales it about its pivot', () => {
    const timeline = newTimeline(layout, FACTS);
    const state = newState(project(layout, timeline));
    const targets = targetsOf(layout, timeline);
    const members = targets.filter((t) => t.group === 'widgets');
    expect(members.length).toBeGreaterThan(1);
    const drag: GroupDrag = {
      id: 'widgets',
      name: 'Widgets',
      position: [0, 0],
      scale: 1,
      rotation: 0,
      base: { x: 1000, y: 500 },
      fixed: false,
      pivot: { x: 1000, y: 500 },
    };
    const move = moveGroup(drag, members, targets, T, { x: 0, y: 0 })!;
    expect(move.label).toBe('Move group Widgets');
    const moved = move.edit({ x: 33, y: -12 }, false).edit;
    expect(moved).toEqual({
      op: 'setGroupProperty',
      group: 'widgets',
      property: 'position',
      at: T,
      value: [33, -12],
    });
    expect(state.previewEdit(moved).ok).toBe(true);
    const group = state.timeline.groups.find((g) => g.id === 'widgets')!;
    if (group.kind !== 'video') throw new Error('video group expected');
    expect(group.adjust.position.value).toEqual([33, -12]);
    // Pulling the corner twice as far from the pivot doubles the scale (within the range).
    const grow = scaleGroup(drag, T, { x: 1200, y: 500 });
    const doubled = grow.edit({ x: 1400, y: 500 }, true).edit;
    expect(doubled).toMatchObject({ property: 'scale', value: 2 });
    expect(grow.edit({ x: 1000 + 200 * 100, y: 500 }, true).edit).toMatchObject({ value: 20 });
    expect(grow.edit({ x: 1000, y: 500 }, true).edit).toMatchObject({ value: 0.01 });
  });
});

describe('a drag of the pivot cross', () => {
  const layout = defaultLayout();

  /** The widgets group turned and scaled, with its pivot fixed at (1000, 500). */
  function turned(): EditTimeline {
    const timeline = newTimeline(layout, FACTS);
    const group = timeline.groups.find((g) => g.id === 'widgets')!;
    if (group.kind !== 'video') throw new Error('video group expected');
    group.adjust.pivot = [1000, 500];
    group.adjust.scale = { value: 1.5, keys: [] };
    group.adjust.rotation = { value: 20, keys: [] };
    group.adjust.position = { value: [30, -20], keys: [] };
    return timeline;
  }

  const dragOf = (): GroupDrag => ({
    id: 'widgets',
    name: 'Widgets',
    position: [30, -20],
    scale: 1.5,
    rotation: 20,
    base: { x: 1000, y: 500 },
    fixed: true,
    pivot: { x: 1030, y: 480 },
  });

  it('puts the cross under the pointer and leaves every member where it was', () => {
    const timeline = turned();
    const state = newState(project(layout, timeline));
    const targets = targetsOf(layout, timeline);
    const members = targets.filter((t) => t.group === 'widgets');
    const session = movePivot(dragOf(), members, T, { x: 1030, y: 480 })!;
    expect(session.label).toBe('Move the pivot of Widgets');
    const { edit } = session.edit({ x: 1230, y: 640 }, false);
    expect(edit).toMatchObject({ op: 'groupPivot', group: 'widgets', at: T });
    expect(state.previewEdit(edit).ok).toBe(true);
    const after = targetsOf(layout, state.timeline);
    for (const target of members) {
      const now = after.find((t) => t.clipId === target.clipId)!;
      for (const [n, corner] of target.quad.entries()) {
        expect(now.quad[n]!.x).toBeCloseTo(corner.x, 1);
        expect(now.quad[n]!.y).toBeCloseTo(corner.y, 1);
      }
    }
    // The cross is drawn at the pivot moved by the position: it follows the pointer.
    const group = state.timeline.groups.find((g) => g.id === 'widgets')!;
    if (group.kind !== 'video') throw new Error('video group expected');
    const [px, py] = group.adjust.pivot!;
    const [gx, gy] = group.adjust.position.value;
    expect(px + gx).toBeCloseTo(1230, 0);
    expect(py + gy).toBeCloseTo(640, 0);
  });

  it('snaps to the frame centre and the members, and not with Alt', () => {
    const timeline = turned();
    const members = targetsOf(layout, timeline).filter((t) => t.group === 'widgets');
    const session = movePivot(dragOf(), members, T, { x: 1030, y: 480 })!;
    // 960 is the frame's centre; the pointer is 5 pixels off it.
    const near = session.edit({ x: 965, y: 480 }, true);
    expect(near.guides).toContainEqual({ axis: 'x', at: 960 });
    expect(session.edit({ x: 965, y: 480 }, false).guides).toEqual([]);
  });

  it('is no drag while the pivot is automatic', () => {
    const timeline = turned();
    const members = targetsOf(layout, timeline).filter((t) => t.group === 'widgets');
    expect(movePivot({ ...dragOf(), fixed: false }, members, T, { x: 0, y: 0 })).toBeNull();
  });
});

describe('the arrow keys', () => {
  const layout = defaultLayout();

  it('move the clips on the picture even when the selection holds one that is not', () => {
    const timeline = newTimeline(layout, FACTS);
    const state = newState(project(layout, timeline));
    const pp = clipOf(timeline, 'pp');
    const keys = clipOf(timeline, 'keys');
    // The results card is not on the picture at the playhead, and neither is a sound.
    const selection = [pp.id, 'results', keys.id, 'no-such-clip'];
    const targets = targetsOf(layout, timeline);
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
