import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { holdWhilePressed } from '../src/ui/press-hold.ts';

/** A pointer event of `type` with the buttons held. */
function pointer(type: string, buttons = 0): Event {
  return Object.assign(new Event(type), { buttons });
}

/** A pointer press that began on `target`, which answers `closest` for `matching` only. */
function pressOn(target: string): Event {
  const element = { closest: (selector: string) => (selector === target ? element : null) };
  return Object.defineProperty(pointer('pointerdown', 1), 'target', { value: element });
}

let doc: EventTarget;
let win: EventTarget;
let root: EventTarget;

beforeEach(() => {
  vi.useFakeTimers();
  doc = new EventTarget();
  win = new EventTarget();
  root = new EventTarget();
  vi.stubGlobal('document', doc);
  vi.stubGlobal('window', win);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** A hold on `root` and what it was told. */
function hold() {
  const released = vi.fn();
  return { press: holdWhilePressed(root as HTMLElement, released), released };
}

describe('holding a panel while the pointer button is down inside it', () => {
  it('holds from the press until after the release, then says so once', () => {
    const { press, released } = hold();
    expect(press.held()).toBe(false);
    root.dispatchEvent(pointer('pointerdown', 1));
    expect(press.held()).toBe(true);
    doc.dispatchEvent(pointer('pointerup'));
    // The click of this press comes next, in a task of its own: nothing is drawn before it.
    expect(press.held()).toBe(true);
    expect(released).not.toHaveBeenCalled();
    vi.runAllTimers();
    expect(press.held()).toBe(false);
    expect(released).toHaveBeenCalledTimes(1);
  });

  it('does not hold for a press that began outside the panel', () => {
    const { press, released } = hold();
    doc.dispatchEvent(pointer('pointerdown', 1));
    expect(press.held()).toBe(false);
    doc.dispatchEvent(pointer('pointerup'));
    vi.runAllTimers();
    expect(released).not.toHaveBeenCalled();
  });

  it('ends on a cancelled press, on a move with no button down and when the window loses focus', () => {
    for (const end of [
      () => doc.dispatchEvent(pointer('pointercancel')),
      () => doc.dispatchEvent(pointer('pointermove', 0)),
      () => win.dispatchEvent(new Event('blur')),
    ]) {
      const { press, released } = hold();
      root.dispatchEvent(pointer('pointerdown', 1));
      doc.dispatchEvent(pointer('pointermove', 1));
      expect(press.held()).toBe(true);
      end();
      vi.runAllTimers();
      expect(press.held()).toBe(false);
      expect(released).toHaveBeenCalledTimes(1);
    }
  });

  it('holds again for the next press, and does not say it was released while that one is down', () => {
    const { press, released } = hold();
    root.dispatchEvent(pointer('pointerdown', 1));
    doc.dispatchEvent(pointer('pointerup'));
    root.dispatchEvent(pointer('pointerdown', 1));
    vi.runAllTimers();
    expect(press.held()).toBe(true);
    expect(released).not.toHaveBeenCalled();
    doc.dispatchEvent(pointer('pointerup'));
    vi.runAllTimers();
    expect(press.held()).toBe(false);
    expect(released).toHaveBeenCalledTimes(1);
  });

  it('keeps holding after the release until the timer ran, so a click that comes later is not drawn over', () => {
    const { press, released } = hold();
    root.dispatchEvent(pointer('pointerdown', 1));
    doc.dispatchEvent(pointer('pointerup'));
    vi.advanceTimersByTime(0);
    expect(released).toHaveBeenCalledTimes(1);
    expect(press.held()).toBe(false);
    // Before the timer: still held, however many events come.
    root.dispatchEvent(pointer('pointerdown', 1));
    doc.dispatchEvent(pointer('pointerup'));
    doc.dispatchEvent(pointer('pointermove', 0));
    expect(press.held()).toBe(true);
    expect(released).toHaveBeenCalledTimes(1);
  });

  it('tells where the press began, and a second pointer put down meanwhile does not change it', () => {
    const { press } = hold();
    expect(press.heldOn('.button')).toBe(false);
    root.dispatchEvent(pressOn('.button'));
    expect(press.heldOn('.button')).toBe(true);
    expect(press.heldOn('.grip')).toBe(false);
    // A second finger on the grip while the first is down: the press is still the first one's.
    root.dispatchEvent(pressOn('.grip'));
    expect(press.heldOn('.button')).toBe(true);
    expect(press.heldOn('.grip')).toBe(false);
    doc.dispatchEvent(pointer('pointerup'));
    vi.runAllTimers();
    expect(press.heldOn('.button')).toBe(false);
    // The next press tells its own place.
    root.dispatchEvent(pressOn('.grip'));
    expect(press.heldOn('.grip')).toBe(true);
    expect(press.heldOn('.button')).toBe(false);
  });
});
