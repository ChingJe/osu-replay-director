/**
 * A press on an edge of a selection of several: which clips it hands to the trim, what a release
 * without a drag selects, and what the drag does to the project, its history and the snapping.
 */
import { applyEdit, clipEnd, clipPlaces } from '@ord/core/edit';
import type { EditTimeline, TimelineEdit } from '@ord/core/edit';
import { describe, expect, it } from 'vitest';
import { PointerRouter } from '../src/studio/timeline/routing.ts';
import type { RouterHost } from '../src/studio/timeline/routing.ts';
import type { Drag, PointerHost } from '../src/studio/timeline/pointer.ts';
import type { StudioProject } from '../src/project/project.ts';
import { editContext, FACTS, newState, newTimeline, withElement } from './project-fixtures.ts';

const PX_PER_MS = 0.1;

function apply(timeline: EditTimeline, edit: TimelineEdit): EditTimeline {
  const result = applyEdit(timeline, edit, editContext());
  if (!result.ok) throw new Error(result.reason);
  return result.timeline;
}

/** Text clips `a` and `b` on tracks of their own, far from everything, 6 and 4 s long. */
function texts(): { timeline: EditTimeline; a: string; b: string } {
  const first = withElement(newTimeline(), 'text', null, 100_000);
  const second = withElement(first.timeline, 'text', null, 120_000);
  let timeline = apply(second.timeline, {
    op: 'trim',
    clips: [first.id],
    edge: 'end',
    to: 106_000,
    alone: true,
  });
  timeline = apply(timeline, {
    op: 'trim',
    clips: [second.id],
    edge: 'end',
    to: 124_000,
    alone: true,
  });
  return { timeline, a: first.id, b: second.id };
}

interface Press {
  edge?: 'start' | 'end';
  ctrl?: boolean;
  alt?: boolean;
}

/** A pointer event at `x` on the clip `id`, on its edge when `edge`. */
function event(x: number, id = '', how: Press = {}): PointerEvent {
  const clip = { dataset: { clip: id } };
  const edge = how.edge === undefined ? null : { dataset: { edge: how.edge } };
  return {
    clientX: x,
    clientY: 0,
    ctrlKey: how.ctrl ?? false,
    shiftKey: false,
    altKey: how.alt ?? false,
    target: {
      closest: (selector: string) =>
        selector === '.tl-clip' ? clip : selector === '[data-edge]' ? edge : null,
    },
  } as unknown as PointerEvent;
}

function setUp(timeline: EditTimeline, selected: string[], snapping = false) {
  const state = newState({ timeline, inOut: { in: null, out: null } } as StudioProject);
  state.select({ clips: selected });
  const guides: (number | null)[] = [];
  const pointer: PointerHost = {
    state,
    frameMs: () => 1000 / 60,
    facts: () => FACTS,
    pxPerMs: () => PX_PER_MS,
    snapping: () => snapping,
    playhead: () => 0,
    markers: () => [],
    timeAt: (x) => x / PX_PER_MS,
    laneAt: () => null,
    guide: (ms) => void guides.push(ms),
  };
  let drag: Drag | null = null;
  const router = new PointerRouter({
    state,
    pointer,
    keys: { clear: () => {}, select: () => {}, selectionOf: () => null },
    audio: { clear: () => {}, select: () => {} },
    focus: () => {},
    razor: () => false,
    setDrag: (next: Drag) => (drag = next),
  } as unknown as RouterHost);
  /**
   * Presses the edge (or body) of `id` and moves the pointer by `ms`; gives the release, which
   * can move on first.
   */
  const dragBy = (id: string, how: Press, ms: number) => {
    const x = 500;
    router.press(event(x, id, how));
    let to = x;
    const move = (by: number): void => {
      to = x + by * PX_PER_MS;
      drag?.move(event(to));
    };
    if (ms !== 0) move(ms);
    return Object.assign(() => drag?.finish(event(to)), { move });
  };
  // Whole ms: frames of a 60 fps grid are not.
  const span = (id: string): [number, number] => {
    const clip = clipPlaces(state.timeline).get(id)!.clip;
    return [Math.round(clip.start), Math.round(clipEnd(clip, state.timeline.clockRate))];
  };
  return { state, guides, dragBy, span };
}

describe('dragging an edge of a selection of several', () => {
  it('moves that edge of every one by as much, in one step, and keeps the selection', () => {
    const { timeline, a, b } = texts();
    const { state, dragBy, span } = setUp(timeline, [a, b]);
    dragBy(a, { edge: 'end' }, -1000)();
    expect(span(a)).toEqual([100_000, 105_000]);
    expect(span(b)).toEqual([120_000, 123_000]);
    expect(state.selected.clips).toEqual([a, b]);
    expect(state.undoLabel).toBe('Trim 2 clips');
    state.undo();
    expect(state.timeline).toEqual(timeline);
  });

  it('selects what a click selects when let go without a drag', () => {
    const { timeline, a, b } = texts();
    const { state, dragBy } = setUp(timeline, [a, b]);
    dragBy(a, { edge: 'end' }, 0)();
    expect(state.selected.clips).toEqual([a]);
    expect(state.undoLabel).toBeNull();
  });

  it.each<[string, Press]>([
    ['Alt', { alt: true }],
    ['Ctrl on a clip that was not selected', { ctrl: true }],
    ['a clip outside the selection', {}],
  ])('trims the pressed clip only with %s', (_name, how) => {
    const { timeline, a, b } = texts();
    const third = withElement(timeline, 'text', null, 140_000);
    const picked = how.alt === true ? [a, b] : [b, third.id];
    const { dragBy, span } = setUp(third.timeline, picked);
    dragBy(a, { ...how, edge: 'end' }, -1000)();
    expect(span(a)).toEqual([100_000, 105_000]);
    expect(span(b)).toEqual([120_000, 124_000]);
  });

  it('trims only what is level when the selection is the pressed clip’s own link', () => {
    const { timeline, a, b } = texts();
    const linked = apply(timeline, { op: 'link', clips: [a, b] });
    const { state, dragBy, span } = setUp(linked, [b, a]);
    dragBy(a, { edge: 'end' }, -1000)();
    expect(span(a)).toEqual([100_000, 105_000]);
    expect(span(b)).toEqual([120_000, 124_000]);
    expect(state.undoLabel).toContain('Trim ‘');
  });

  it('trims all of a selection that is more than the pressed clip’s link', () => {
    const { timeline, a, b } = texts();
    const third = withElement(timeline, 'text', null, 140_000);
    const linked = apply(third.timeline, { op: 'link', clips: [a, b] });
    const { state, dragBy, span } = setUp(linked, [a, b, third.id]);
    const before = span(third.id);
    dragBy(a, { edge: 'start' }, 1000)();
    expect(span(a)).toEqual([101_000, 106_000]);
    expect(span(b)).toEqual([121_000, 124_000]);
    expect(span(third.id)).toEqual([before[0] + 1000, before[1]]);
    expect(state.undoLabel).toBe('Trim 3 clips');
  });

  it('leaves the clips where they began when none can move that way, and says why', () => {
    const { timeline, a, b } = texts();
    const locked = structuredClone(timeline);
    locked.video.find((track) => track.clips.some((clip) => clip.id === b))!.locked = true;
    const { state, dragBy, span } = setUp(locked, [a, b]);
    dragBy(a, { edge: 'end' }, -1000)();
    expect(span(a)).toEqual([100_000, 106_000]);
    expect(state.status).toContain('is locked');
    expect(state.undoLabel).toBeNull();
  });

  it('takes back what it showed when the pointer comes to where no clip can move', () => {
    const first = withElement(newTimeline(), 'text', null, 0);
    const second = withElement(first.timeline, 'text', null, 120_000);
    const { state, guides, dragBy, span } = setUp(second.timeline, [first.id, second.id]);
    const before = span(second.id);
    // Later first, then past the start of the video: the first clip is already at it.
    const release = dragBy(second.id, { edge: 'start' }, 1000);
    expect(span(second.id)[0]).toBe(before[0] + 1000);
    release.move(-1000);
    expect(span(second.id)).toEqual(before);
    expect(state.status).toContain('cannot start before the beginning of the video');
    expect(guides.at(-1)).toBeNull();
    release();
    expect(state.undoLabel).toBeNull();
  });

  it('stops where the first can go no further, and says which', () => {
    const { timeline, a, b } = texts();
    // A clip of no part in it starts where the pointer goes, for the pointer to snap to.
    const target = withElement(timeline, 'text', null, 97_000);
    const { state, guides, dragBy, span } = setUp(target.timeline, [a, b], true);
    const release = dragBy(a, { edge: 'end' }, -9000);
    expect(guides.slice(-2)).toEqual([97_000, null]);
    release();
    expect(span(a)).toEqual([100_000, 102_100]);
    expect(span(b)).toEqual([120_000, 120_100]);
    expect(state.status).toBe('‘Text’ would be shorter than 0.10 s');
    expect(state.undoLabel).toBe('Trim 2 clips');
  });

  it('holds the pressed edge for the monitor while the drag lasts', () => {
    const { timeline, a, b } = texts();
    const { state, dragBy } = setUp(timeline, [a, b]);
    const release = dragBy(b, { edge: 'end' }, -1000);
    expect(state.draggedEdge).toBe(b);
    release();
    expect(state.draggedEdge).toBeNull();
  });

  it('snaps to no edge of the clips that move, the pushed ones among them', () => {
    const { timeline, a, b } = texts();
    // A clip touches `a`: pulling the ends out pushes it, so its far end is no target.
    const next = withElement(timeline, 'text', null, 160_000);
    const track = next.timeline.video.find((t) => t.clips.some((clip) => clip.id === a))!;
    const moved = apply(next.timeline, {
      op: 'move',
      clips: [next.id],
      delta: 106_000 - 160_000,
      toTrack: track.id,
      alone: true,
    });
    const end = clipEnd(clipPlaces(moved).get(next.id)!.clip, moved.clockRate);
    const { guides, dragBy, span } = setUp(moved, [a, b], true);
    // The pressed edge comes within the snapping distance of where the pushed clip ends.
    dragBy(a, { edge: 'end' }, end - 106_000 + 30)();
    expect(guides.filter((ms) => ms !== null)).toEqual([]);
    expect(span(a)[1]).toBeCloseTo(end + 30, -2);
  });

  it('lengthens every clip of a new time line at once, linked ones staying together', () => {
    const timeline = newTimeline();
    const all = [...clipPlaces(timeline).keys()];
    const { dragBy, span } = setUp(timeline, all);
    const before = all.map((id) => span(id));
    dragBy('playfield-1', { edge: 'end' }, 1000)();
    for (const [n, id] of all.entries()) {
      const [start, end] = span(id);
      expect(end - start, id).toBe(before[n]![1] - before[n]![0] + 1000);
    }
    // The results card is one length along its track, its background three along its own.
    expect(span('background-results')[0]).toBe(span('results')[0]);
    expect(span('results-music')[0]).toBe(span('results')[0]);
  });
});
