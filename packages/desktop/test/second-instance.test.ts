import { describe, expect, it } from 'vitest';
import { centredOn, createSecondInstance } from '../src/windows/second-instance.ts';
import type { NoWindowReason, WindowToRaise } from '../src/windows/second-instance.ts';

/** A window that records what it is asked to do. */
const SCREEN = { x: 0, y: 0, width: 1920, height: 1080 };

function fakeWindow(state: {
  visible: boolean;
  minimized: boolean;
  destroyed?: boolean;
  bounds?: { x: number; y: number; width: number; height: number };
}) {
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
    getBounds: () => state.bounds ?? { x: 100, y: 100, width: 1280, height: 800 },
    setPosition: (x, y) => void calls.push(`setPosition ${x},${y}`),
    moveTop: () => void calls.push('moveTop'),
    focus: () => void calls.push('focus'),
  };
  return { window, calls };
}

function setup(
  background: boolean,
  initial: { visible: boolean; minimized: boolean; bounds?: typeof SCREEN } | null,
  reason: NoWindowReason = 'starting',
) {
  const lines: string[] = [];
  const restarts: string[] = [];
  const made = initial === null ? null : fakeWindow({ ...initial });
  let current: WindowToRaise | null = made?.window ?? null;
  const second = createSecondInstance({
    mainWindow: () => current,
    leavingBecause: () => (reason === 'starting' ? null : reason),
    restartWhenEnded: () => void restarts.push('restart'),
    screens: () => ({ all: [SCREEN], primary: SCREEN }),
    background,
    log: (line) => void lines.push(line),
  });
  return {
    second,
    lines,
    restarts,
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
      leavingBecause: () => null,
      restartWhenEnded: () => undefined,
      screens: () => ({ all: [SCREEN], primary: SCREEN }),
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

  it('moves a window that is on no screen onto the main screen before showing it', () => {
    const away = { x: -2000, y: 0, width: 1280, height: 800 };
    const { second, calls, lines } = setup(false, {
      visible: true,
      minimized: false,
      bounds: away,
    });
    second.requested([]);
    expect(calls).toEqual(['setPosition 320,140', 'moveTop', 'focus']);
    expect(lines[0]).toContain('moved onto the main screen');
  });

  it('does not move a window that overlaps a screen, even partly', () => {
    const partly = { x: -1000, y: 0, width: 1280, height: 800 };
    const { second, calls } = setup(false, { visible: true, minimized: false, bounds: partly });
    second.requested([]);
    expect(calls).toEqual(['moveTop', 'focus']);
  });

  it('asks for a restart once when the instance is ending, and says it does not show a window', () => {
    const { second, restarts, lines } = setup(false, null, 'ending');
    second.requested([]);
    second.requested([]);
    expect(restarts).toEqual(['restart']);
    expect(lines[0]).toContain('this instance is ending');
    expect(lines[0]).toContain('starts again when it has ended');
    expect(lines[0]).not.toContain('is shown');
    expect(lines[1]).toContain('already restarts');
  });

  it('asks for a restart when the instance is a command-line run', () => {
    const { second, restarts, lines } = setup(false, null, 'command-line');
    second.requested([]);
    expect(restarts).toEqual(['restart']);
    expect(lines[0]).toContain('command-line run');
  });

  it('does not ask for a restart while the window exists or is being made', () => {
    const shown = setup(false, { visible: true, minimized: false }, 'starting');
    shown.second.requested([]);
    const starting = setup(false, null, 'starting');
    starting.second.requested([]);
    expect(shown.restarts).toEqual([]);
    expect(starting.restarts).toEqual([]);
  });
});

describe('a second instance while the instance is leaving', () => {
  it('asks for a restart instead of raising a window that is about to go', () => {
    const { second, calls, restarts, lines } = setup(
      false,
      { visible: true, minimized: true },
      'ending',
    );
    second.requested([]);
    expect(calls).toEqual([]);
    expect(restarts).toEqual(['restart']);
    expect(lines[0]).toContain('this instance is ending');
  });
});

describe('centredOn', () => {
  it('centres a window on the screen and never above or left of its corner', () => {
    expect(centredOn(SCREEN, { x: 0, y: 0, width: 1280, height: 800 })).toEqual({ x: 320, y: 140 });
    expect(centredOn(SCREEN, { x: 0, y: 0, width: 4000, height: 3000 })).toEqual({ x: 0, y: 0 });
  });
});
