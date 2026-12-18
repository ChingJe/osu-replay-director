import { describe, expect, it } from 'vitest';
import { createSecondInstance } from '../src/windows/second-instance.ts';
import type { WindowToRaise } from '../src/windows/second-instance.ts';

/** A window that records what it is asked to do. */
function fakeWindow(state: { visible: boolean; minimized: boolean; destroyed?: boolean }) {
  const calls: string[] = [];
  const window: WindowToRaise = {
    isDestroyed: () => state.destroyed === true,
    isVisible: () => state.visible,
    isMinimized: () => state.minimized,
    show: () => {
      state.visible = true;
      calls.push('show');
    },
    showInactive: () => {
      state.visible = true;
      calls.push('showInactive');
    },
    restore: () => {
      state.minimized = false;
      calls.push('restore');
    },
    moveTop: () => void calls.push('moveTop'),
    focus: () => void calls.push('focus'),
  };
  return { window, calls };
}

function setup(background: boolean, initial: { visible: boolean; minimized: boolean } | null) {
  const lines: string[] = [];
  const made = initial === null ? null : fakeWindow({ ...initial });
  let current: WindowToRaise | null = made?.window ?? null;
  const second = createSecondInstance({
    mainWindow: () => current,
    background,
    log: (line) => void lines.push(line),
  });
  return {
    second,
    lines,
    calls: made?.calls ?? [],
    makeWindow(state: { visible: boolean; minimized: boolean }) {
      const next = fakeWindow(state);
      current = next.window;
      return next.calls;
    },
  };
}

describe('a second instance', () => {
  it('restores a minimized window, shows a hidden one and brings it forward', () => {
    const { second, calls, lines } = setup(false, { visible: false, minimized: true });
    second.requested([]);
    expect(calls).toEqual(['restore', 'show', 'moveTop', 'focus']);
    expect(lines).toEqual([
      'Second instance started: the window was restored, shown, brought forward',
    ]);
  });

  it('brings a window that is only behind others forward, and says so', () => {
    const { second, calls, lines } = setup(false, { visible: true, minimized: false });
    second.requested([]);
    expect(calls).toEqual(['moveTop', 'focus']);
    expect(lines).toEqual(['Second instance started: the window was brought forward']);
  });

  it('remembers the request while there is no window and shows the window once it exists', () => {
    const { second, lines, makeWindow } = setup(false, null);
    second.requested([]);
    expect(lines).toEqual([
      'Second instance started: there is no window yet, it is shown once it exists',
    ]);
    const calls = makeWindow({ visible: false, minimized: false });
    second.windowCreated();
    expect(calls).toEqual(['show', 'moveTop', 'focus']);
    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain('Window made after a second instance started');
    // The request is used up: a later window is not touched.
    const later = makeWindow({ visible: false, minimized: false });
    second.windowCreated();
    expect(later).toEqual([]);
  });

  it('does nothing when the window is made and nobody asked', () => {
    const { second, lines, makeWindow } = setup(false, null);
    const calls = makeWindow({ visible: false, minimized: false });
    second.windowCreated();
    expect(calls).toEqual([]);
    expect(lines).toEqual([]);
  });

  it('counts a destroyed window as no window', () => {
    const lines: string[] = [];
    const { window } = fakeWindow({ visible: true, minimized: false, destroyed: true });
    const second = createSecondInstance({
      mainWindow: () => window,
      background: false,
      log: (line) => void lines.push(line),
    });
    second.requested([]);
    expect(lines[0]).toContain('there is no window yet');
  });

  it('shows a hidden window without the focus in a test run that keeps windows in the background', () => {
    const { second, calls, lines } = setup(true, { visible: false, minimized: false });
    second.requested([]);
    expect(calls).toEqual(['showInactive']);
    expect(lines).toEqual(['Second instance started: the window was shown without the focus']);
  });

  it('leaves a shown window alone in a test run that keeps windows in the background', () => {
    const { second, calls, lines } = setup(true, { visible: true, minimized: true });
    second.requested([]);
    expect(calls).toEqual([]);
    expect(lines[0]).toContain('left as it is');
  });

  it('does not touch the window for a second instance that only exports', () => {
    const { second, calls, lines } = setup(false, { visible: false, minimized: true });
    second.requested(['--export', 'a.osr']);
    expect(calls).toEqual([]);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('--export');
  });
});
