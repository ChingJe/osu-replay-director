/**
 * The test-only way of running the application's windows without disturbing the person at the
 * machine. Automated runs on a desktop set `ORD_TEST_BACKGROUND_WINDOWS=1` (a packaged build
 * never reads it): windows open at their normal size, without the focus, have no taskbar button
 * (so the taskbar cannot flash), and keep rendering at full rate while they are covered by other
 * windows or not focused. On Windows they are also fully transparent and have no frame (see
 * `invisibleWindowOptions`). With a second screen that is large enough for the window, they sit
 * at its top-left corner and let the mouse through (see `ignoreMouseInsideScreen`): a frame of a
 * window placed entirely off every screen was seen for an instant at the top-left of the primary
 * screen, so a window kept inside a secondary screen keeps any such frame off the screen the
 * person works on. Otherwise (a single screen, or a secondary one smaller than the window) they
 * open just left of every screen. Full screen is the one thing that cannot stay out of the
 * person's way (the system puts a full screen window on the display nearest to it, and takes the
 * focus), so under the switch it is emulated: see `emulateFullScreen`.
 */
import type { BrowserWindow, BrowserWindowConstructorOptions } from 'electron';

type Env = Readonly<Record<string, string | undefined>>;

/** Whether windows are to stay in the background: only outside a packaged build, and only when asked. */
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

/** The gap kept between a background window and the nearest screen, when there is no second screen. */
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

/** Whether a background window of this size is placed inside a screen other than the primary one. */
export function placedInsideScreen(
  displays: readonly ScreenRect[],
  primary: ScreenRect,
  width: number,
  height: number,
): boolean {
  return secondaryScreen(displays, primary, width, height) !== undefined;
}

/**
 * Where a background window of `width` × `height` pixels is placed: at the top-left corner of the
 * first screen other than `primary` when there is one and the window fits in it, so that it never
 * appears over the programs the person works on; otherwise just left of every screen. Either way
 * it is an ordinary window that Chromium treats as visible (the far corner where Windows parks
 * minimized windows would not be). The page is rendered exactly as in a visible window, so pixel
 * checks measure the same as without the switch.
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
 * Chromium switches that keep a covered or unfocused window rendering at full rate: Windows'
 * occlusion tracking would otherwise treat a window behind others as hidden and stop its
 * animation frames. A window hidden on purpose stays hidden (and is not drawn), so the
 * `backgroundThrottling` web preference is left alone: turning it off makes a hidden window
 * behave as a shown one, which the resume-after-hidden behavior depends on. `disable-features`
 * takes one comma separated list, so `existing` (what the command line
 * already named) is kept.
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
 * Makes `window` keep a full screen state of its own instead of asking the system for one, so
 * that a test run never covers a display of the person at the machine. The window's methods and
 * events behave as the real ones do for the application (`setFullScreen`, `isFullScreen`, and
 * the `enter-full-screen` / `leave-full-screen` events); what is not covered is the system's
 * own full screen (the window's size and position, hiding the taskbar), which the Linux runs on
 * a virtual display still exercise for real. Also not emulated: `setSimpleFullScreen`, the
 * `fullScreen` property, `fullscreenable` and the page's HTML fullscreen API (the application
 * uses none of them).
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
