import { EventEmitter } from 'node:events';
import type { BrowserWindow } from 'electron';
import { describe, expect, it } from 'vitest';
import {
  backgroundPosition,
  backgroundSwitches,
  backgroundWindowOptions,
  backgroundWindowsRequested,
  emulateFullScreen,
  ignoreMouseInsideScreen,
  invisibleWindowOptions,
  placedInsideScreen,
  showNow,
} from '../src/windows/background-windows.ts';

describe('backgroundWindowsRequested', () => {
  it('needs the variable', () => {
    expect(backgroundWindowsRequested(false, {})).toBe(false);
    expect(backgroundWindowsRequested(false, { ORD_TEST_BACKGROUND_WINDOWS: '0' })).toBe(false);
    expect(backgroundWindowsRequested(false, { ORD_TEST_BACKGROUND_WINDOWS: '1' })).toBe(true);
  });

  it('is ignored by a packaged build', () => {
    expect(backgroundWindowsRequested(true, { ORD_TEST_BACKGROUND_WINDOWS: '1' })).toBe(false);
  });
});

describe('showNow', () => {
  /** A window that records how it was shown. */
  function recording(): { window: BrowserWindow; shown: string[] } {
    const shown: string[] = [];
    const window = {
      show: () => shown.push('show'),
      showInactive: () => shown.push('showInactive'),
    } as unknown as BrowserWindow;
    return { window, shown };
  }

  it('shows the window with the focus, at once', () => {
    const { window, shown } = recording();
    showNow(window, false);
    expect(shown).toEqual(['show']);
  });

  it('shows a test window without the focus, so that it never takes it from the person at the machine', () => {
    const { window, shown } = recording();
    showNow(window, true);
    expect(shown).toEqual(['showInactive']);
  });
});

describe('backgroundPosition', () => {
  const primary = { x: 0, y: 0, width: 1920, height: 1080 };
  const inside = (pos: { x: number; y: number }, screen: typeof primary, width = 1280) =>
    pos.x >= screen.x &&
    pos.x + width <= screen.x + screen.width &&
    pos.y >= screen.y &&
    pos.y <= screen.y + screen.height;

  it('is inside a second screen at the left of the primary one', () => {
    const second = { x: -1920, y: 0, width: 1920, height: 1080 };
    const pos = backgroundPosition([primary, second], primary, 1280, 800);
    expect(inside(pos, second)).toBe(true);
    expect(pos).toEqual({ x: -1920, y: 0 });
  });

  it('is inside a second screen at the right, above or below', () => {
    for (const second of [
      { x: 1920, y: 0, width: 1920, height: 1080 },
      { x: 0, y: -1080, width: 1920, height: 1080 },
      { x: 0, y: 1080, width: 1920, height: 1080 },
    ]) {
      const pos = backgroundPosition([primary, second], primary, 1280, 800);
      expect(inside(pos, second)).toBe(true);
      expect(pos).toEqual({ x: second.x, y: second.y });
    }
  });

  it('is inside the first non-primary screen of three, in the order given', () => {
    const left = { x: -1920, y: 0, width: 1920, height: 1080 };
    const right = { x: 1920, y: 0, width: 1920, height: 1080 };
    expect(backgroundPosition([left, primary, right], primary, 1280, 800)).toEqual({
      x: -1920,
      y: 0,
    });
    expect(backgroundPosition([primary, right, left], primary, 1280, 800)).toEqual({
      x: 1920,
      y: 0,
    });
  });

  it('falls back to left of every screen when the second screen is smaller than the window', () => {
    const small = { x: -1024, y: 0, width: 1024, height: 768 };
    const { x } = backgroundPosition([primary, small], primary, 1280, 800);
    expect(x + 1280).toBeLessThan(small.x);
  });

  it('uses a second screen of exactly the window size', () => {
    const exact = { x: -1280, y: 0, width: 1280, height: 800 };
    expect(backgroundPosition([primary, exact], primary, 1280, 800)).toEqual({ x: -1280, y: 0 });
  });

  it('is left of every screen when there is only one', () => {
    const { x, y } = backgroundPosition([primary], primary, 1280, 800);
    expect(x + 1280).toBeLessThan(0);
    expect(y).toBe(0);
  });
});

describe('placedInsideScreen', () => {
  const primary = { x: 0, y: 0, width: 1920, height: 1080 };
  it('is true only when a screen other than the primary one exists', () => {
    expect(placedInsideScreen([primary], primary, 1280, 800)).toBe(false);
    expect(placedInsideScreen([primary, { ...primary, x: -1920 }], primary, 1280, 800)).toBe(true);
    expect(
      placedInsideScreen([primary, { ...primary, x: -1024, width: 1024 }], primary, 1280, 800),
    ).toBe(false);
  });
});

describe('backgroundWindowOptions', () => {
  const primary = { x: 0, y: 0, width: 1920, height: 1080 };
  const displays = [primary];

  it('skips the taskbar and the screens only in the background', () => {
    expect(backgroundWindowOptions(true, displays, primary, 800, 600)).toMatchObject({
      skipTaskbar: true,
    });
    expect(backgroundWindowOptions(true, displays, primary, 800, 600).x).toBeLessThan(-800);
    expect(backgroundWindowOptions(false, displays, primary, 800, 600)).toEqual({});
  });

  it('is placed inside a second screen when there is one', () => {
    const second = { x: -1920, y: 0, width: 1920, height: 1080 };
    expect(backgroundWindowOptions(true, [primary, second], primary, 800, 600)).toMatchObject({
      x: -1920,
      y: 0,
    });
  });

  it('adds nothing on any platform when windows are not in the background', () => {
    for (const platform of ['win32', 'linux'] as const)
      expect(backgroundWindowOptions(false, displays, primary, 800, 600, platform)).toEqual({});
  });

  it('is fully transparent on Windows only', () => {
    expect(backgroundWindowOptions(true, displays, primary, 800, 600, 'win32').opacity).toBe(0);
    expect(backgroundWindowOptions(true, displays, primary, 800, 600, 'linux')).not.toHaveProperty(
      'opacity',
    );
  });
});

describe('ignoreMouseInsideScreen', () => {
  const primary = { x: 0, y: 0, width: 1920, height: 1080 };
  const second = { x: -1920, y: 0, width: 1920, height: 1080 };
  function recording(): { window: BrowserWindow; calls: boolean[] } {
    const calls: boolean[] = [];
    const window = {
      setIgnoreMouseEvents: (ignore: boolean) => calls.push(ignore),
    } as unknown as BrowserWindow;
    return { window, calls };
  }

  it('lets the mouse through a background window that sits inside a screen', () => {
    const { window, calls } = recording();
    ignoreMouseInsideScreen(window, true, [primary, second], primary, 1280, 800);
    expect(calls).toEqual([true]);
  });

  it('leaves a window alone when the second screen is too small for it', () => {
    const { window, calls } = recording();
    const small = { x: -1024, y: 0, width: 1024, height: 768 };
    ignoreMouseInsideScreen(window, true, [primary, small], primary, 1280, 800);
    expect(calls).toEqual([]);
  });

  it('leaves a window left of the only screen alone', () => {
    const { window, calls } = recording();
    ignoreMouseInsideScreen(window, true, [primary], primary, 1280, 800);
    expect(calls).toEqual([]);
  });

  it('never touches a window when background mode is off', () => {
    const { window, calls } = recording();
    ignoreMouseInsideScreen(window, false, [primary, second], primary, 1280, 800);
    expect(calls).toEqual([]);
  });
});

describe('invisibleWindowOptions', () => {
  it('makes a background window on Windows transparent and frameless, sized as its content', () => {
    expect(invisibleWindowOptions(true, 1280, 800, 'win32')).toEqual({
      opacity: 0,
      frame: false,
      thickFrame: false,
      width: 1264,
      height: 761,
    });
  });

  it('changes nothing of the windows a person uses, nor of any window elsewhere', () => {
    expect(invisibleWindowOptions(false, 1280, 800, 'win32')).toEqual({});
    expect(invisibleWindowOptions(true, 1280, 800, 'linux')).toEqual({});
    expect(invisibleWindowOptions(true, 1280, 800, 'darwin')).toEqual({});
  });
});

describe('backgroundSwitches', () => {
  it('names the occlusion feature', () => {
    expect(backgroundSwitches('')[0]).toEqual(['disable-features', 'CalculateNativeWinOcclusion']);
  });

  it('keeps the features already disabled and does not repeat itself', () => {
    expect(backgroundSwitches('A,B')[0]).toEqual([
      'disable-features',
      'A,B,CalculateNativeWinOcclusion',
    ]);
    expect(backgroundSwitches('CalculateNativeWinOcclusion')[0]).toEqual([
      'disable-features',
      'CalculateNativeWinOcclusion',
    ]);
  });
});

describe('emulateFullScreen', () => {
  function fakeWindow(): { window: BrowserWindow; events: string[] } {
    const emitter = new EventEmitter();
    const events: string[] = [];
    emitter.on('enter-full-screen', () => events.push('enter'));
    emitter.on('leave-full-screen', () => events.push('leave'));
    Object.assign(emitter, { isDestroyed: () => false });
    return { window: emitter as unknown as BrowserWindow, events };
  }
  const settle = () => new Promise((resolve) => setImmediate(resolve));

  it('keeps its own state and tells the listeners after the call, once per change', async () => {
    const { window, events } = fakeWindow();
    emulateFullScreen(window);
    expect(window.isFullScreen()).toBe(false);
    window.setFullScreen(true);
    window.setFullScreen(true);
    expect(window.isFullScreen()).toBe(true);
    expect(events).toEqual([]);
    await settle();
    expect(events).toEqual(['enter']);
    window.setFullScreen(false);
    await settle();
    expect(window.isFullScreen()).toBe(false);
    expect(events).toEqual(['enter', 'leave']);
  });

  it('emits one event per change, in order, when the state changes twice in one tick', async () => {
    const { window, events } = fakeWindow();
    emulateFullScreen(window);
    window.setFullScreen(true);
    window.setFullScreen(false);
    await settle();
    expect(events).toEqual(['enter', 'leave']);
  });
});
