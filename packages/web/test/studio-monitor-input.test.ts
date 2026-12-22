/**
 * The pointer on the monitor, with the page faked by event targets: a drag that loses its pointer
 * (the capture is taken, the window loses the focus, no button-up ever comes) is taken back and
 * does not leave the monitor deaf to the next press.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { elementClipsOf } from '@ord/core/edit';
import { leaveHalfDone } from '../src/project/half-done.ts';
import { frameLines } from '../src/geometry/snapping.ts';
import { hitsAt } from '../src/studio/monitor/monitor-pick.ts';
import type { PickSurface } from '../src/studio/monitor/monitor-pick.ts';
import { MonitorInput } from '../src/studio/monitor/monitor-input.ts';
import type { FramingHandle } from '../src/studio/monitor/monitor-framing.ts';
import type { MonitorView } from '../src/studio/monitor/monitor-view.ts';
import { RowSelection } from '../src/studio/panel/row-selection.ts';
import type { RowPick } from '../src/studio/monitor/monitor-rows.ts';
import { newState, project, T, targetsOf } from './monitor-fixtures.ts';
import { newTimeline } from './project-fixtures.ts';
import { FACTS } from './project-fixtures.ts';

const SURFACE: PickSurface = { alphaAt: () => 1, textLines: () => null };

/** No clip shows rows: a click picks no row. */
const NO_ROWS = { selection: new RowSelection(), at: () => null };

/** A frame that records the pointer captures asked of it. */
class FakeFrame extends EventTarget {
  captures = 0;
  /** What `closest` finds: the parts of the selection's drawing the pointer is on, by selector. */
  parts: Record<string, { dataset: Record<string, string> }> = {};
  private held = false;
  focus(): void {}
  closest(selector: string): { dataset: Record<string, string> } | null {
    return this.parts[selector] ?? null;
  }
  contains(node: unknown): boolean {
    return node === this;
  }
  setPointerCapture(): void {
    this.captures++;
    this.held = true;
  }
  hasPointerCapture(): boolean {
    return this.held;
  }
  releasePointerCapture(): void {
    this.held = false;
  }
  /** The browser's own end of a capture: it tells the frame. */
  lose(): void {
    this.held = false;
    this.dispatchEvent(new Event('lostpointercapture'));
  }
}

function pointer(type: string, x: number, y: number, buttons = 1): Event {
  return Object.assign(new Event(type, { cancelable: true }), {
    pointerId: 1,
    button: 0,
    buttons,
    clientX: x,
    clientY: y,
    altKey: false,
    ctrlKey: false,
    metaKey: false,
  });
}

/** An input over the default project, and a spot on its front-most clip. */
function monitorWithClip() {
  const timeline = newTimeline(undefined, FACTS);
  const state = newState(project(timeline));
  const frame = new FakeFrame();
  const backdrop = new FakeFrame();
  const view = {
    frame,
    backdrop,
    point: (event: { clientX: number; clientY: number }) => ({
      x: event.clientX,
      y: event.clientY,
    }),
    showGuides: () => {},
    showHover: () => {},
  } as unknown as MonitorView;
  const targets = targetsOf(timeline);
  const input = new MonitorInput({
    state,
    view,
    targets: () => targets,
    surface: SURFACE,
    playhead: () => T,
    frame: () => frameLines('horizontal', 'off'),
    rows: NO_ROWS,
  });
  // A spot at the middle of the front-most clip that can be picked.
  const spot = targets
    .map((target) => {
      const xs = target.quad.map((corner) => corner.x);
      const ys = target.quad.map((corner) => corner.y);
      return {
        x: (Math.min(...xs) + Math.max(...xs)) / 2,
        y: (Math.min(...ys) + Math.max(...ys)) / 2,
      };
    })
    .find((point) => hitsAt(targets, point, SURFACE).length > 0)!;
  const press = () => frame.dispatchEvent(pointer('pointerdown', spot.x, spot.y));
  const drag = () => frame.dispatchEvent(pointer('pointermove', spot.x + 30, spot.y + 20));
  return {
    state,
    frame,
    backdrop,
    spot,
    input,
    press,
    drag,
    up: () => frame.dispatchEvent(pointer('pointerup', spot.x + 30, spot.y + 20, 0)),
  };
}

describe('a drag on the monitor that loses its pointer', () => {
  const win = new EventTarget();

  beforeEach(() => {
    vi.stubGlobal('window', win);
    vi.stubGlobal('document', new EventTarget());
    vi.stubGlobal('requestAnimationFrame', () => 1);
    vi.stubGlobal('cancelAnimationFrame', () => {});
  });
  afterEach(() => vi.unstubAllGlobals());

  it('is taken back when the capture is lost, and the next press starts a drag', () => {
    const { state, frame, input, press, drag } = monitorWithClip();
    press();
    drag();
    expect(state.dragging).toBe(true);
    frame.lose();
    expect(state.dragging).toBe(false);
    expect(input.dragging).toBe(false);
    press();
    expect(frame.captures).toBe(2);
  });

  it('is taken back when the window loses the focus', () => {
    const { state, frame, press, drag } = monitorWithClip();
    press();
    drag();
    expect(state.dragging).toBe(true);
    win.dispatchEvent(new Event('blur'));
    expect(state.dragging).toBe(false);
    press();
    expect(frame.captures).toBe(2);
  });

  it('keeps a drag that ended with its button-up, the lost capture after it included', () => {
    const { state, frame, press, drag, up } = monitorWithClip();
    const cancel = vi.spyOn(state, 'cancel');
    press();
    drag();
    up();
    expect(state.dragging).toBe(false);
    const label = state.undoLabel;
    expect(label).not.toBeNull();
    const moved = JSON.stringify(state.timeline);
    // The browser tells of the capture it releases after the button-up: nothing is taken back.
    frame.lose();
    expect(cancel).not.toHaveBeenCalled();
    expect(state.undoLabel).toBe(label);
    expect(JSON.stringify(state.timeline)).toBe(moved);
  });
});

describe('a press on the monitor when what it was made for goes', () => {
  beforeEach(() => {
    vi.stubGlobal('window', new EventTarget());
    vi.stubGlobal('document', new EventTarget());
    vi.stubGlobal('requestAnimationFrame', () => 1);
    vi.stubGlobal('cancelAnimationFrame', () => {});
  });
  afterEach(() => vi.unstubAllGlobals());

  it('moves nothing of another version opened before the pointer moved', () => {
    const { state, press, drag, up } = monitorWithClip();
    press();
    state.reset(project(newTimeline(undefined, FACTS)));
    drag();
    up();
    expect(state.dragging).toBe(false);
    expect(state.undoLabel).toBeNull();
  });

  it('ends a drag when another version is opened under it', () => {
    const { state, frame, input, press, drag } = monitorWithClip();
    press();
    drag();
    state.reset(project(newTimeline(undefined, FACTS)));
    expect(input.dragging).toBe(false);
    drag();
    expect(state.dragging).toBe(false);
    press();
    expect(frame.captures).toBe(2);
  });

  it('takes the drag back when the screen is taken down', () => {
    const { state, press, drag } = monitorWithClip();
    press();
    drag();
    leaveHalfDone();
    expect(state.dragging).toBe(false);
    expect(state.undoLabel).toBeNull();
  });
});

describe('a zoom of a picture by the wheel that is not yet kept', () => {
  const win = new EventTarget();

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('window', win);
    vi.stubGlobal('document', new EventTarget());
    vi.stubGlobal('requestAnimationFrame', () => 1);
    vi.stubGlobal('cancelAnimationFrame', () => {});
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const AVATAR = { sha256: 'a'.repeat(64), type: 'png', name: 'a.png' } as const;

  /** The clip each outlined picture is of. */
  const OF = { avatar: 'results', cover: 'player-card' } as const;

  /** The monitor with a picture of each of two cards outlined; the wheel turns over one. */
  function zooming() {
    const monitor = monitorWithClip();
    const picture = { asset: AVATAR, frame: { x: 0, y: 0, scale: 1 } };
    const fields = ['avatar', 'cover'] as const;
    monitor.input.setFrames(
      fields.map((field) => ({ clipId: OF[field], field, ...picture }) as unknown as FramingHandle),
      fields.map((field) => ({ clipId: OF[field], field, picture })),
    );
    const wheel = (field: 'avatar' | 'cover' = 'avatar'): void => {
      monitor.frame.parts['[data-framing]'] = {
        dataset: { framing: field, framingClip: OF[field] },
      };
      monitor.frame.dispatchEvent(
        Object.assign(new Event('wheel', { cancelable: true }), { deltaY: -200, ctrlKey: false }),
      );
      delete monitor.frame.parts['[data-framing]'];
    };
    const scaleOf = (field: 'avatar' | 'cover' = 'avatar'): number | undefined => {
      const clip = monitor.state.committed.timeline.video
        .flatMap((track) => track.clips)
        .find((entry) => entry.id === OF[field]);
      return clip?.kind === 'scene' ? clip.player?.[field]?.frame.scale : undefined;
    };
    return { ...monitor, wheel, scaleOf };
  }

  it('is kept when the picture is clicked before the wheel is still', () => {
    const { state, frame, wheel, scaleOf, press, up } = zooming();
    wheel();
    press();
    up();
    frame.lose();
    vi.runAllTimers();
    expect(state.dragging).toBe(false);
    expect(scaleOf()).toBeGreaterThan(1);
  });

  it('is kept when the window loses the focus', () => {
    const { state, wheel, scaleOf } = zooming();
    wheel();
    win.dispatchEvent(new Event('blur'));
    expect(state.dragging).toBe(false);
    expect(scaleOf()).toBeGreaterThan(1);
  });

  it('is kept when the wheel turns on over another picture', () => {
    const { wheel, scaleOf } = zooming();
    wheel('avatar');
    wheel('cover');
    vi.runAllTimers();
    expect(scaleOf('avatar')).toBeGreaterThan(1);
    expect(scaleOf('cover')).toBeGreaterThan(1);
  });

  it('is kept when the screen is taken down', () => {
    const { state, wheel, scaleOf } = zooming();
    wheel();
    leaveHalfDone();
    expect(state.dragging).toBe(false);
    expect(scaleOf()).toBeGreaterThan(1);
  });

  it('is taken back by Esc', () => {
    const { state, input, wheel } = zooming();
    wheel();
    expect(input.cancel()).toBe(true);
    vi.runAllTimers();
    expect(state.dragging).toBe(false);
    expect(state.undoLabel).toBeNull();
  });

  it('is forgotten when another version is opened', () => {
    const { state, input, wheel } = zooming();
    wheel();
    state.reset(project(newTimeline(undefined, FACTS)));
    expect(input.cancel()).toBe(false);
    vi.runAllTimers();
    expect(state.undoLabel).toBeNull();
  });
});

describe('a click on the black around the picture', () => {
  const win = new EventTarget();

  beforeEach(() => {
    vi.stubGlobal('window', win);
    vi.stubGlobal('document', new EventTarget());
    vi.stubGlobal('requestAnimationFrame', () => 1);
    vi.stubGlobal('cancelAnimationFrame', () => {});
  });
  afterEach(() => vi.unstubAllGlobals());

  function setup() {
    const timeline = newTimeline(undefined, FACTS);
    const state = newState(project(timeline));
    const backdrop = new FakeFrame();
    const view = {
      frame: new FakeFrame(),
      backdrop,
      point: (event: { clientX: number; clientY: number }) => ({
        x: event.clientX,
        y: event.clientY,
      }),
      showGuides: () => {},
      showHover: () => {},
    } as unknown as MonitorView;
    const input = new MonitorInput({
      state,
      view,
      targets: () => targetsOf(timeline),
      surface: SURFACE,
      playhead: () => T,
      frame: () => frameLines('horizontal', 'off'),
      rows: NO_ROWS,
    });
    state.select({ clips: ['results'] });
    return { state, backdrop, input };
  }

  const press = (backdrop: FakeFrame, x = 5, y = 5, extra: object = {}) =>
    backdrop.dispatchEvent(Object.assign(pointer('pointerdown', x, y), extra));
  const release = (x: number, y: number) => win.dispatchEvent(pointer('pointerup', x, y, 0));

  it('selects nothing: no clip, not even the project’s other selections', () => {
    const { state, backdrop } = setup();
    press(backdrop);
    expect(state.hasSelection).toBe(true);
    release(6, 5);
    expect(state.hasSelection).toBe(false);
  });

  it('leaves the selection to a press that goes on to drag', () => {
    const { state, backdrop } = setup();
    press(backdrop);
    release(40, 30);
    expect(state.selected.clips).toEqual(['results']);
  });

  it('keeps the selection with Ctrl held, as a click on nothing in the picture does', () => {
    const { state, backdrop } = setup();
    press(backdrop, 5, 5, { ctrlKey: true });
    release(5, 5);
    expect(state.selected.clips).toEqual(['results']);
  });
});

describe('a press on the selection’s own drawing', () => {
  const win = new EventTarget();

  beforeEach(() => {
    vi.stubGlobal('window', win);
    vi.stubGlobal('document', new EventTarget());
    vi.stubGlobal('requestAnimationFrame', () => 1);
    vi.stubGlobal('cancelAnimationFrame', () => {});
  });
  afterEach(() => vi.unstubAllGlobals());

  /** A spot with at least two clips under it, the one behind selected, and the one in front of it. */
  function setup() {
    const timeline = newTimeline(undefined, FACTS);
    const state = newState(project(timeline));
    const frame = new FakeFrame();
    const view = {
      frame,
      backdrop: new FakeFrame(),
      point: (event: { clientX: number; clientY: number }) => ({
        x: event.clientX,
        y: event.clientY,
      }),
      showGuides: () => {},
      showHover: () => {},
    } as unknown as MonitorView;
    const targets = targetsOf(timeline);
    const input = new MonitorInput({
      state,
      view,
      targets: () => targets,
      surface: SURFACE,
      playhead: () => T,
      frame: () => frameLines('horizontal', 'off'),
      rows: NO_ROWS,
    });
    let found: { x: number; y: number; hits: ReturnType<typeof hitsAt> } | null = null;
    for (const target of targets) {
      const xs = target.quad.map((corner) => corner.x);
      const ys = target.quad.map((corner) => corner.y);
      const point = {
        x: (Math.min(...xs) + Math.max(...xs)) / 2,
        y: (Math.min(...ys) + Math.max(...ys)) / 2,
      };
      const hits = hitsAt(targets, point, SURFACE);
      if (hits.length >= 2) {
        found = { ...point, hits };
        break;
      }
    }
    if (found === null) throw new Error('no spot with two clips under it');
    const front = found.hits[0]!.clipId;
    const behind = found.hits.at(-1)!.clipId;
    state.select({ clips: [behind] });
    return { state, frame, input, spot: found, front, behind };
  }

  it('goes to a handle of the selected clip, not to the clip drawn above it', () => {
    const { state, frame, input, spot, front, behind } = setup();
    frame.parts['[data-handle]'] = { dataset: { handle: 'se' } };
    frame.parts['[data-box]'] = { dataset: { box: 'single' } };
    frame.dispatchEvent(pointer('pointerdown', spot.x, spot.y));
    frame.dispatchEvent(pointer('pointermove', spot.x + 30, spot.y + 20));
    expect(state.dragging).toBe(true);
    expect(state.selected.clips).toEqual([behind]);
    expect(state.selected.clips).not.toContain(front);
    input.dispose();
  });

  it('sizes the clip the handle’s box belongs to when a linked sound is selected with it', () => {
    const { state, frame, input } = setup();
    const target = targetsOf(state.timeline).find((entry) => entry.kind === 'element')!;
    // A link is selected whole: the sound comes first and is not on the picture.
    state.select({ clips: ['a-sound', target.clipId] });
    frame.parts['[data-handle]'] = { dataset: { handle: 'size' } };
    frame.parts['[data-box]'] = { dataset: { box: 'single' } };
    frame.parts['[data-monitor-clip]'] = { dataset: { monitorClip: target.clipId } };
    const corner = target.quad[2];
    frame.dispatchEvent(pointer('pointerdown', corner.x, corner.y));
    frame.dispatchEvent(pointer('pointermove', corner.x + 30, corner.y + 20));
    expect(state.dragging).toBe(true);
    const sized = elementClipsOf(state.timeline).find((clip) => clip.id === target.clipId)!;
    expect(sized.transform.rect).not.toBeNull();
    input.dispose();
  });

  it('goes to the shared box of several clips, not to the clip drawn above it', () => {
    const { state, frame, input, spot, front, behind } = setup();
    state.select({ clips: [behind, front === 'results' ? 'background-results' : 'results'] });
    const selected = state.selected.clips;
    frame.parts['[data-box]'] = { dataset: { box: 'multi' } };
    frame.dispatchEvent(pointer('pointerdown', spot.x, spot.y));
    frame.dispatchEvent(pointer('pointermove', spot.x + 30, spot.y + 20));
    expect(state.dragging).toBe(true);
    expect(state.selected.clips).toEqual(selected);
    input.dispose();
  });

  it('works out the outline again when the selection changes under a still pointer', () => {
    const { state, frame, input, spot, front } = setup();
    const frames: (() => void)[] = [];
    vi.stubGlobal('requestAnimationFrame', (callback: () => void) => frames.push(callback));
    frame.dispatchEvent(pointer('pointermove', spot.x, spot.y, 0));
    expect(frames).toHaveLength(1);
    frames.shift()!();
    // No move of the pointer: only another clip is selected.
    state.select({ clips: [front] });
    expect(frames).toHaveLength(1);
    input.dispose();
  });

  it('picks the front-most clip when the press is on neither', () => {
    const { state, frame, input, spot, front } = setup();
    frame.dispatchEvent(pointer('pointerdown', spot.x, spot.y));
    expect(state.selected.clips).toEqual([front]);
    input.dispose();
  });
});

describe('a click on a row of a leaderboard on the monitor', () => {
  const win = new EventTarget();

  beforeEach(() => {
    vi.stubGlobal('window', win);
    vi.stubGlobal('document', new EventTarget());
    vi.stubGlobal('requestAnimationFrame', () => 1);
    vi.stubGlobal('cancelAnimationFrame', () => {});
  });
  afterEach(() => vi.unstubAllGlobals());

  const ORDER = ['s:1', 's:2', 's:3', 's:4'] as const;

  /** The input over a clip that draws four rows: the pointer's x says which one it is on (0 to 3), none from 9 on. */
  function setup() {
    const timeline = newTimeline(undefined, FACTS);
    const state = newState(project(timeline));
    const frame = new FakeFrame();
    const view = {
      frame,
      backdrop: new FakeFrame(),
      point: (event: { clientX: number; clientY: number }) => ({
        x: event.clientX,
        y: event.clientY,
      }),
      showGuides: () => {},
      showHover: () => {},
    } as unknown as MonitorView;
    const targets = targetsOf(timeline);
    const selection = new RowSelection();
    const spot = targets
      .map((target) => {
        const xs = target.quad.map((corner) => corner.x);
        const ys = target.quad.map((corner) => corner.y);
        return {
          x: (Math.min(...xs) + Math.max(...xs)) / 2,
          y: (Math.min(...ys) + Math.max(...ys)) / 2,
        };
      })
      .find((point) => hitsAt(targets, point, SURFACE).length > 0)!;
    const clip = hitsAt(targets, spot, SURFACE)[0]!.clipId;
    const input = new MonitorInput({
      state,
      view,
      targets: () => targets,
      surface: SURFACE,
      playhead: () => T,
      frame: () => frameLines('horizontal', 'off'),
      rows: {
        selection,
        at: (target): RowPick | null =>
          target.clipId === clip && rowOf !== null ? { id: ORDER[rowOf]!, order: ORDER } : null,
      },
    });
    let rowOf: number | null = 0;
    const click = (row: number | null, extra: object = {}) => {
      rowOf = row;
      frame.dispatchEvent(Object.assign(pointer('pointerdown', spot.x, spot.y), extra));
      frame.dispatchEvent(pointer('pointerup', spot.x, spot.y, 0));
    };
    return { state, selection, input, clip, click };
  }

  it('selects the clip and the row, and a second click on another row moves the row only', () => {
    const { state, selection, input, clip, click } = setup();
    click(1);
    expect(state.selected.clips).toEqual([clip]);
    expect(selection.rowsFor([clip])).toEqual(['s:2']);
    click(3);
    expect(state.selected.clips).toEqual([clip]);
    expect(selection.rowsFor([clip])).toEqual(['s:4']);
    input.dispose();
  });

  it('adds and takes off rows with Ctrl, and extends to a row with Shift, as the list does', () => {
    const { state, selection, input, clip, click } = setup();
    click(0);
    click(2, { ctrlKey: true });
    expect(selection.rowsFor([clip])).toEqual(['s:1', 's:3']);
    // The clip stays selected: Ctrl on a row of a selected leaderboard is about rows.
    expect(state.selected.clips).toEqual([clip]);
    click(0, { ctrlKey: true });
    expect(selection.rowsFor([clip])).toEqual(['s:3']);
    click(0, { shiftKey: true });
    expect(selection.rowsFor([clip])).toEqual(['s:3', 's:2', 's:1']);
    click(1, { ctrlKey: true });
    expect(selection.goesTo([clip])).toBeNull();
    click(2);
    expect(selection.goesTo([clip])).toBe('s:3');
    input.dispose();
  });

  it('selects no row when the click is on none (the clip is still selected)', () => {
    const { state, selection, input, clip, click } = setup();
    click(null);
    expect(state.selected.clips).toEqual([clip]);
    expect(selection.rowsFor([clip])).toEqual([]);
    input.dispose();
  });
});
