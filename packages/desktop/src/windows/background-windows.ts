// Test runs on a desktop (`ORD_TEST_BACKGROUND_WINDOWS=1`, never read by a packaged build) keep the
// application's windows out of the way of the person at the machine.
import type { BrowserWindow, BrowserWindowConstructorOptions } from 'electron';

type Env = Readonly<Record<string, string | undefined>>;

export function backgroundWindowsRequested(packaged: boolean, env: Env): boolean {
  return !packaged && env.ORD_TEST_BACKGROUND_WINDOWS === '1';
}

/** A rectangle of the desktop, in screen coordinates. */
export interface ScreenRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

const OUTSIDE_MARGIN = 200;

/**
 * The first screen that is not the primary one, in the order the system lists them, when the
 * whole window fits inside it (a smaller one would let the window spill onto its neighbours).
 */
function secondaryScreen(
  displays: readonly ScreenRect[],
  primary: ScreenRect,
  width: number,
  height: number,
): ScreenRect | undefined {
  const second = displays.find(
    (display) =>
      display.x !== primary.x ||
      display.y !== primary.y ||
      display.width !== primary.width ||
      display.height !== primary.height,
  );
  return second && second.width >= width && second.height >= height ? second : undefined;
}

export function placedInsideScreen(
  displays: readonly ScreenRect[],
  primary: ScreenRect,
  width: number,
  height: number,
): boolean {
  return secondaryScreen(displays, primary, width, height) !== undefined;
}

/**
 * Inside a second screen, since a frame of a window placed off every screen was seen for an
 * instant at the top-left of the primary one; otherwise just left of every screen. Not the far
 * corner where Windows parks minimized windows, which Chromium would treat as not visible.
 */
export function backgroundPosition(
  displays: readonly ScreenRect[],
  primary: ScreenRect,
  width: number,
  height: number,
): { x: number; y: number } {
  const second = secondaryScreen(displays, primary, width, height);
  if (second) return { x: second.x, y: second.y };
  const left = Math.min(...displays.map((display) => display.x));
  const top = Math.min(...displays.map((display) => display.y));
  return { x: left - width - OUTSIDE_MARGIN, y: top };
}

/** What a window's frame adds around its content on Windows at 100% scale, without a menu bar. */
const WINDOWS_FRAME = { width: 16, height: 39 };

/**
 * On Windows, alpha 0 from creation (Chromium may fit a new window to a display for an instant) and
 * no frame, whose shadow and opening animation Windows 11 may draw in the wrong place.
 * `width` × `height` is the size with a frame; the content keeps the size it has inside one.
 */
export function invisibleWindowOptions(
  background: boolean,
  width: number,
  height: number,
  platform: NodeJS.Platform = process.platform,
): BrowserWindowConstructorOptions {
  return background && platform === 'win32'
    ? {
        opacity: 0,
        frame: false,
        thickFrame: false,
        width: width - WINDOWS_FRAME.width,
        height: height - WINDOWS_FRAME.height,
      }
    : {};
}

/**
 * The window options that keep a window out of the taskbar and away from the primary screen
 * when `background` is set; `displays` are the screens' bounds. Spread them after the window's
 * own `width` and `height`, which they may replace.
 */
export function backgroundWindowOptions(
  background: boolean,
  displays: readonly ScreenRect[],
  primary: ScreenRect,
  width: number,
  height: number,
  platform: NodeJS.Platform = process.platform,
): BrowserWindowConstructorOptions {
  return background
    ? {
        skipTaskbar: true,
        ...backgroundPosition(displays, primary, width, height),
        ...invisibleWindowOptions(background, width, height, platform),
      }
    : {};
}

/**
 * Makes a background window that sits inside a screen ignore the mouse, so that it never takes a
 * click from the person at the machine. Does nothing when `background` is off or the window is
 * left of the only screen. Call it before the window is shown.
 */
export function ignoreMouseInsideScreen(
  window: BrowserWindow,
  background: boolean,
  displays: readonly ScreenRect[],
  primary: ScreenRect,
  width: number,
  height: number,
): void {
  if (background && placedInsideScreen(displays, primary, width, height))
    window.setIgnoreMouseEvents(true);
}

/**
 * Shows `window` now, as soon as it is made (its page draws a loading screen until the interface
 * is ready): with the focus, or without it when `background` is set.
 */
export function showNow(window: BrowserWindow, background: boolean): void {
  if (background) window.showInactive();
  else window.show();
}

/**
 * Windows' occlusion tracking would treat a covered window as hidden and stop its animation frames.
 * `backgroundThrottling` stays on, so that a window hidden on purpose behaves as hidden, which the
 * resume-after-hidden behaviour depends on. `disable-features` takes one list: `existing` is kept.
 */
export function backgroundSwitches(existing: string): Array<[string, string]> {
  const features = [...existing.split(',').filter(Boolean), 'CalculateNativeWinOcclusion'];
  return [
    ['disable-features', [...new Set(features)].join(',')],
    ['disable-renderer-backgrounding', ''],
    ['disable-background-timer-throttling', ''],
    ['disable-backgrounding-occluded-windows', ''],
  ];
}

/**
 * The system puts a full screen window on the display nearest to it and takes the focus, so the
 * window keeps a state of its own: only `setFullScreen`, `isFullScreen` and the enter and leave
 * events are emulated, the only full screen calls the application makes.
 */
export function emulateFullScreen(window: BrowserWindow): void {
  let on = false;
  window.setFullScreen = (next: boolean): void => {
    if (next === on) return;
    on = next;
    // The real events come after the system has changed the window, never inside the call. The
    // state is captured here so that two changes in one tick each emit their own event, in order.
    setImmediate(() => {
      if (!window.isDestroyed()) window.emit(next ? 'enter-full-screen' : 'leave-full-screen');
    });
  };
  window.isFullScreen = (): boolean => on;
}
