import { EventEmitter } from 'node:events';
import type { BrowserWindow } from 'electron';
import { describe, expect, it } from 'vitest';
import {
  backgroundSwitches,
  backgroundWindowOptions,
  backgroundWindowsRequested,
  emulateFullScreen,
  invisibleWindowOptions,
  positionOutside,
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

describe('positionOutside', () => {
  const displays = [
    { x: 0, y: 0, width: 1920, height: 1080 },
    { x: -1280, y: 100, width: 1280, height: 1024 },
  ];

  it('is left of the union of the screens', () => {
    const { x, y } = positionOutside(displays, 1280);
    expect(x + 1280).toBeLessThan(-1280);
    expect(y).toBe(0);
  });
});

describe('backgroundWindowOptions', () => {
  const displays = [{ x: 0, y: 0, width: 1920, height: 1080 }];

  it('skips the taskbar and the screens only in the background', () => {
    expect(backgroundWindowOptions(true, displays, 800)).toMatchObject({ skipTaskbar: true });
    expect(backgroundWindowOptions(true, displays, 800).x).toBeLessThan(-800);
    expect(backgroundWindowOptions(false, displays, 800)).toEqual({});
  });

  it('is fully transparent on Windows only', () => {
    expect(backgroundWindowOptions(true, displays, 800, 'win32').opacity).toBe(0);
    expect(backgroundWindowOptions(true, displays, 800, 'linux')).not.toHaveProperty('opacity');
  });
});

describe('invisibleWindowOptions', () => {
  it('makes a window transparent from its creation, only for a background window on Windows', () => {
    expect(invisibleWindowOptions(true, 'win32')).toEqual({ opacity: 0 });
    expect(invisibleWindowOptions(false, 'win32')).toEqual({});
    expect(invisibleWindowOptions(true, 'linux')).toEqual({});
    expect(invisibleWindowOptions(true, 'darwin')).toEqual({});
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
