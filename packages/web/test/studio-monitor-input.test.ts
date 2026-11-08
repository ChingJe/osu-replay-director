/**
 * The pointer on the monitor, with the page faked by event targets: a drag that loses its pointer
 * (the capture is taken, the window loses the focus, no button-up ever comes) is taken back and
 * does not leave the monitor deaf to the next press.
 */
import { defaultLayout } from '@ord/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { hitsAt } from '../src/studio/monitor/monitor-pick.ts';
import type { PickSurface } from '../src/studio/monitor/monitor-pick.ts';
import { MonitorInput } from '../src/studio/monitor/monitor-input.ts';
import type { MonitorView } from '../src/studio/monitor/monitor-view.ts';
import { newState, project, T, targetsOf } from './monitor-fixtures.ts';
import { newTimeline } from './project-fixtures.ts';
import { FACTS } from './project-fixtures.ts';

const SURFACE: PickSurface = { alphaAt: () => 1, textLines: () => null };

/** A frame that records the pointer captures asked of it. */
class FakeFrame extends EventTarget {
  captures = 0;
  private held = false;
  focus(): void {}
  closest(): null {
    return null;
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

describe('a drag on the monitor that loses its pointer', () => {
  const win = new EventTarget();

  beforeEach(() => {
    vi.stubGlobal('window', win);
    vi.stubGlobal('document', new EventTarget());
    vi.stubGlobal('requestAnimationFrame', () => 1);
    vi.stubGlobal('cancelAnimationFrame', () => {});
  });
  afterEach(() => vi.unstubAllGlobals());

  /** An input over the default project, and a spot on its front-most clip. */
  function setup() {
    const layout = defaultLayout();
    const timeline = newTimeline(layout, FACTS);
    const state = newState(project(layout, timeline));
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
    const targets = targetsOf(layout, timeline);
    const input = new MonitorInput({
      state,
      view,
      targets: () => targets,
      surface: SURFACE,
      playhead: () => T,
      group: () => null,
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

  it('is taken back when the capture is lost, and the next press starts a drag', () => {
    const { state, frame, input, press, drag } = setup();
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
    const { state, frame, press, drag } = setup();
    press();
    drag();
    expect(state.dragging).toBe(true);
    win.dispatchEvent(new Event('blur'));
    expect(state.dragging).toBe(false);
    press();
    expect(frame.captures).toBe(2);
  });

  it('keeps a drag that ended with its button-up, the lost capture after it included', () => {
    const { state, frame, press, drag, up } = setup();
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
    const layout = defaultLayout();
    const timeline = newTimeline(layout, FACTS);
    const state = newState(project(layout, timeline));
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
      targets: () => targetsOf(layout, timeline),
      surface: SURFACE,
      playhead: () => T,
      group: () => null,
    });
    state.selectElement('element-2');
    state.select({ clips: ['results'] });
    return { state, backdrop, input };
  }

  const press = (backdrop: FakeFrame, x = 5, y = 5, extra: object = {}) =>
    backdrop.dispatchEvent(Object.assign(pointer('pointerdown', x, y), extra));
  const release = (x: number, y: number) => win.dispatchEvent(pointer('pointerup', x, y, 0));

  it('selects nothing: no element, no clip, not even the project’s other selections', () => {
    const { state, backdrop } = setup();
    press(backdrop);
    expect(state.hasSelection).toBe(true);
    release(6, 5);
    expect(state.element).toBeNull();
    expect(state.hasSelection).toBe(false);
    expect(state.lastSelected).toBeNull();
  });

  it('leaves the selection to a press that goes on to drag', () => {
    const { state, backdrop } = setup();
    press(backdrop);
    release(40, 30);
    expect(state.element).toBe('element-2');
    expect(state.selected.clips).toEqual(['results']);
  });

  it('keeps the selection with Ctrl held, as a click on nothing in the picture does', () => {
    const { state, backdrop } = setup();
    press(backdrop, 5, 5, { ctrlKey: true });
    release(5, 5);
    expect(state.selected.clips).toEqual(['results']);
  });
});
