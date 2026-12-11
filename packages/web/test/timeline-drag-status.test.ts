/**
 * What the status line says while a drag of the timeline lasts and after it: what the drag shows
 * (the step, a hint of where a track would drop, the reason of a refusal) is gone when the drag is
 * taken back with Esc, and a drop that changes nothing leaves no hint behind.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { StudioProject } from '../src/project/project.ts';
import { fadeDrag } from '../src/studio/timeline/fade-drag.ts';
import { moveDrag } from '../src/studio/timeline/pointer.ts';
import type { PointerHost } from '../src/studio/timeline/pointer.ts';
import { reorderDrag } from '../src/studio/timeline/reorder.ts';
import type { ReorderMarks } from '../src/studio/timeline/view-model.ts';
import { FakeElement, installFakeDom } from './fake-dom.ts';
import { FACTS, newState, newTimeline } from './project-fixtures.ts';

beforeEach(() => installFakeDom());
afterEach(() => vi.unstubAllGlobals());

const at = (clientX: number, clientY = 0) =>
  ({ clientX, clientY, shiftKey: false, altKey: false }) as PointerEvent;

function setUp() {
  const project = {
    timeline: newTimeline(),
    inOut: { in: null, out: null },
  } as StudioProject;
  const state = newState(project);
  const host: PointerHost = {
    state,
    frameMs: () => 1000 / 60,
    facts: () => FACTS,
    pxPerMs: () => 0.1,
    snapping: () => false,
    playhead: () => 0,
    markers: () => [],
    timeAt: (x) => x / 0.1,
    laneAt: () => null,
    guide: () => undefined,
  };
  return { state, host };
}

describe('a drag taken back with Esc', () => {
  it('leaves nothing of the clip drag’s step in the status line', () => {
    const { state, host } = setUp();
    const drag = moveDrag(host, at(0), 'results', ['results'], false, false);
    drag.move(at(200));
    expect(state.status).not.toBeNull();
    drag.cancel();
    expect(state.status).toBeNull();
    expect(state.dragging).toBe(false);
  });

  it('leaves nothing of the fade drag’s step in the status line', () => {
    const { state, host } = setUp();
    const drag = fadeDrag(host, at(0), 'gameplay-audio-1', 'in');
    drag.move(at(100));
    expect(state.status).not.toBeNull();
    drag.cancel();
    expect(state.status).toBeNull();
  });

  it('leaves no reason of a refusal in the status line either', () => {
    const { state, host } = setUp();
    const drag = moveDrag(host, at(0), 'results', ['results'], false, false);
    // Before the start of the time line: refused all along.
    drag.move(at(-1e7));
    expect(state.status).not.toBeNull();
    drag.cancel();
    expect(state.status).toBeNull();
  });
});

describe('a drag that was refused all along', () => {
  it('keeps the reason in the status line when the pointer is let go', () => {
    const { state, host } = setUp();
    const drag = moveDrag(host, at(0), 'results', ['results'], false, false);
    drag.move(at(-1e7));
    const reason = state.status;
    expect(reason).not.toBeNull();
    expect(drag.finish(at(-1e7))).toBe(false);
    expect(state.status).toBe(reason);
  });
});

describe('the drag of a track header in the list', () => {
  /** The list of the two audio tracks, 40 px high each, and a drag of the second from its place. */
  function rows() {
    const marked: (ReorderMarks | null)[] = [];
    const { state } = setUp();
    const grid = new FakeElement('div');
    state.timeline.audio.forEach((track, index) => {
      const row = new FakeElement('div');
      row.className = 'tl-row';
      row.setAttribute('data-id', track.id);
      row.setAttribute('data-row', 'track');
      row.getBoundingClientRect = () => ({
        left: 0,
        right: 100,
        top: index * 40,
        bottom: index * 40 + 40,
        width: 100,
        height: 40,
      });
      grid.append(row);
    });
    const host = {
      state,
      grid,
      dropLine: new FakeElement('div'),
      mark: (marks: ReorderMarks | null) => marked.push(marks),
    };
    const second = state.timeline.audio[1]!.id;
    const drag = reorderDrag(host as never, at(0, 60), second, false);
    return { state, drag, marked };
  }

  it('says where it would drop, and nothing when dropped where it was', () => {
    const { state, drag } = rows();
    drag.move(at(0, 70));
    expect(state.status).toMatch(/stays where it is$/);
    expect(drag.finish(at(0, 70))).toBe(false);
    expect(state.status).toBeNull();
  });

  it('says what it did, not where it would drop, when dropped in another place', () => {
    const { state, drag } = rows();
    drag.move(at(0, 5));
    expect(state.status).toMatch(/^Drop outside groups/);
    expect(drag.finish(at(0, 5))).toBe(true);
    expect(state.status).not.toBeNull();
    expect(state.status).not.toMatch(/^Drop/);
  });

  it('says that it was cancelled, which stays', () => {
    const { state, drag } = rows();
    drag.move(at(0, 5));
    expect(state.status).toMatch(/^Drop outside groups/);
    drag.cancel();
    expect(state.status).toBe('Drag cancelled');
  });

  it('marks the dragged track once it moves, and clears the marks when it ends', () => {
    const { state, drag, marked } = rows();
    const second = state.timeline.audio[1]!.id;
    expect(marked).toEqual([]);
    drag.move(at(0, 5));
    expect(marked.at(-1)?.dragged).toEqual(new Set([second]));
    drag.finish(at(0, 5));
    expect(marked.at(-1)).toBeNull();
  });

  it('clears the marks when it is cancelled', () => {
    const { drag, marked } = rows();
    drag.move(at(0, 5));
    drag.cancel();
    expect(marked.at(-1)).toBeNull();
  });

  it('says nothing when it was not moved', () => {
    const { state, drag } = rows();
    state.say('Select a clip to move');
    expect(drag.finish(at(0, 60))).toBe(false);
    expect(state.status).toBe('Select a clip to move');
  });
});
