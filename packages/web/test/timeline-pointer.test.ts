/**
 * The timeline's drags and snapping: a drag that ends where it began commits nothing, the razor's
 * cut snaps to clip edges unless Shift is held, and the targets are kept between moves.
 */
import { describe, expect, it, vi } from 'vitest';
import { FACTS, newState, newTimeline } from './project-fixtures.ts';
import { SnapCache, flagDrag, moveDrag, snapAt, trimDrag } from '../src/studio/timeline/pointer.ts';
import type { Drag, PointerHost } from '../src/studio/timeline/pointer.ts';
import { HeldDrag } from '../src/studio/timeline/held-drag.ts';
import { rulerSteps } from '../src/studio/timeline/axis.ts';
import type { StudioProject } from '../src/project/project.ts';

const PX_PER_MS = 0.1;

function setUp() {
  const project = {
    timeline: newTimeline(),
    inOut: { in: null, out: null },
  } as StudioProject;
  const state = newState(project);
  const guides: (number | null)[] = [];
  const counts = { markers: 0 };
  const host: PointerHost = {
    state,
    frameMs: () => 1000 / 60,
    facts: () => FACTS,
    pxPerMs: () => PX_PER_MS,
    snapping: () => true,
    playhead: () => 0,
    markers: () => {
      counts.markers++;
      return [];
    },
    timeAt: (x) => x / PX_PER_MS,
    laneAt: () => null,
    guide: (ms) => void guides.push(ms),
  };
  return { host, state, guides, counts };
}

const at = (clientX: number, shiftKey = false) =>
  ({ clientX, clientY: 0, shiftKey }) as PointerEvent;

describe('a drag of the timeline', () => {
  it('commits nothing when it ends where it began', () => {
    const { host, state } = setUp();
    const drag = moveDrag(host, at(500), 'results', ['results'], false, false);
    drag.move(at(600));
    expect(state.dragging).toBe(true);
    // Back to the start (past the 3 px threshold already): the project as it was.
    drag.move(at(500));
    expect(state.dragging).toBe(false);
    expect(drag.finish(at(500))).toBe(false);
    expect(state.undoLabel).toBeNull();
  });

  it('commits one step when it ends elsewhere, and a trim back to its edge commits none', () => {
    const { host, state } = setUp();
    const drag = moveDrag(host, at(500), 'results', ['results'], false, false);
    drag.move(at(700));
    expect(drag.finish(at(700))).toBe(true);
    expect(state.undoLabel).toContain('Move');
    const trim = trimDrag(host, at(500), ['results'], 'end', 25_000, false);
    trim.move(at(540));
    trim.move(at(500));
    expect(trim.finish(at(500))).toBe(false);
    expect(state.undoLabel).toContain('Move');
  });
});

describe('dragging the In or Out flag', () => {
  // Far from the clips' edges and the playhead: nothing to snap to but the flags themselves.
  const IN = 17_300;
  const flagAt = (out: number | null = null) => {
    const { host, state, guides } = setUp();
    state.setInOut({ in: IN, out });
    const told: string[] = [];
    state.subscribe((change) => told.push(change));
    return { state, guides, told, drag: flagDrag(host, at(IN * PX_PER_MS), 'in') };
  };

  it.each([3, 5, 7])(
    'follows the pointer from the first %i px, not held by its own place',
    (px) => {
      const { state, drag } = flagAt();
      for (let dx = 1; dx <= px; dx++) drag.move(at(IN * PX_PER_MS + dx));
      expect(drag.finish(at(IN * PX_PER_MS + px))).toBe(true);
      expect(Math.abs(state.project.inOut.in! - (IN + px / PX_PER_MS))).toBeLessThan(1000 / 60);
    },
  );

  it('still snaps to the other flag', () => {
    const { guides, drag } = flagAt(IN + 200);
    drag.move(at(IN * PX_PER_MS + 15));
    expect(guides.at(-1)).toBe(IN + 200);
  });

  it('changes and saves nothing on a click', () => {
    const { state, told, drag } = flagAt();
    drag.move(at(IN * PX_PER_MS + 2));
    expect(drag.finish(at(IN * PX_PER_MS + 2))).toBe(false);
    expect(state.project.inOut.in).toBe(IN);
    expect(told).toEqual([]);
  });
});

describe('a flag that is back where it was', () => {
  const IN = 17_300;
  it.each(['release', 'Esc'])('is shown there and saves nothing (%s)', (end) => {
    const { host, state } = setUp();
    state.setInOut({ in: IN, out: null });
    const told: string[] = [];
    state.subscribe((change) => told.push(change));
    const x = IN * PX_PER_MS;
    const drag = flagDrag(host, at(x), 'in');
    drag.move(at(x + 40));
    expect(state.project.inOut.in).not.toBe(IN);
    if (end === 'release') {
      drag.move(at(x));
      expect(drag.finish(at(x))).toBe(false);
    } else drag.cancel();
    expect(state.project.inOut.in).toBe(IN);
    expect(told).not.toContain('project');
    expect(told.at(-1)).toBe('selection');
  });
});

describe('a drag under way when another version is opened', () => {
  const FLAGS = { in: 17_300, out: null };
  type Begin = (host: PointerHost) => { drag: Drag; x: number };
  const move: Begin = (host) => ({
    drag: moveDrag(host, at(500), 'results', ['results'], false, false),
    x: 500,
  });
  const cases: [string, Begin, number[]][] = [
    [
      'of a flag',
      (host) => ({ drag: flagDrag(host, at(FLAGS.in * PX_PER_MS), 'in'), x: 1730 }),
      [30],
    ],
    ['of a clip pressed and not moved yet', move, []],
    ['of a clip that is back where it began', move, [100, 0]],
    ['of a clip', move, [100]],
  ];
  it.each(cases)('changes nothing of it: %s', (_name, begin, moves) => {
    for (const end of ['release', 'Esc'] as const) {
      const { host, state } = setUp();
      state.setInOut(FLAGS);
      const dropped = vi.fn();
      const held = new HeldDrag(state, dropped);
      const { drag, x } = begin(host);
      held.set(drag);
      for (const dx of moves) held.current?.move(at(x + dx));
      const other = { timeline: newTimeline(), inOut: { in: 5000, out: 9000 } } as StudioProject;
      state.reset(other);
      expect(dropped).toHaveBeenCalledTimes(1);
      const told: string[] = [];
      state.subscribe((change) => told.push(change));
      held.current?.move(at(x + 200));
      if (end === 'release') held.take()?.finish(at(x + 200));
      else held.take()?.cancel();
      expect(state.project).toBe(other);
      expect(state.undoLabel).toBeNull();
      expect(told).toEqual([]);
    }
  });

  it('goes on when the same version is only read again', () => {
    const { host, state } = setUp();
    const held = new HeldDrag(state, vi.fn());
    held.set(move(host).drag);
    state.reset(state.committed, true);
    expect(held.current).not.toBeNull();
  });

  it.each(cases)('is taken back when the screen is taken down: %s', (_name, begin, moves) => {
    const { host, state } = setUp();
    state.setInOut(FLAGS);
    const before = state.committed;
    const dropped = vi.fn();
    const held = new HeldDrag(state, dropped);
    const { drag, x } = begin(host);
    held.set(drag);
    for (const dx of moves) held.current?.move(at(x + dx));
    held.dispose();
    expect(held.current).toBeNull();
    expect(state.dragging).toBe(false);
    expect(state.project).toEqual(before);
    expect(state.undoLabel).toBeNull();
    state.reset({ ...state.committed });
    expect(dropped).not.toHaveBeenCalled();
  });
});

describe('the time a pointer is at', () => {
  // A clip edge of the main track: the beatmap card starts at 5 s.
  it('snaps to a clip edge, unless Shift is held; the razor cuts there', () => {
    const { host, guides } = setUp();
    expect(snapAt(host, 5010 * PX_PER_MS, false)).toBe(5000);
    expect(guides.at(-1)).toBe(5000);
    const free = snapAt(host, 5010 * PX_PER_MS, true);
    expect(free).not.toBe(5000);
    expect(free).toBeCloseTo(5016.67, 1);
    expect(guides.at(-1)).toBeNull();
  });

  it('keeps its targets in a cache until it is cleared', () => {
    const { host, counts } = setUp();
    const cache = new SnapCache();
    snapAt(host, 100, false, undefined, cache);
    snapAt(host, 200, false, undefined, cache);
    expect(counts.markers).toBe(1);
    cache.clear();
    snapAt(host, 300, false, undefined, cache);
    expect(counts.markers).toBe(2);
    // Without a cache the targets are made each time.
    snapAt(host, 300, false);
    expect(counts.markers).toBe(3);
  });
});

describe('the ruler', () => {
  it('has finer ticks the more it is zoomed in, and coarser the more it is out', () => {
    const out = rulerSteps(0.01);
    const near = rulerSteps(0.5);
    const frames = rulerSteps(1.5);
    expect(near.step).toBeLessThan(out.step);
    expect(frames.step).toBeLessThanOrEqual(10);
    expect(near.label).toBeGreaterThanOrEqual(near.step);
    // A tick is never closer than 8 px.
    for (const pxPerMs of [0.002, 0.01, 0.1, 0.5, 1.5]) {
      expect(rulerSteps(pxPerMs).step * pxPerMs).toBeGreaterThanOrEqual(8);
    }
  });
});
