/**
 * The test-only way of running the application's windows without disturbing the person at the
 * machine. Automated runs on a desktop set `ORD_TEST_BACKGROUND_WINDOWS=1` (a packaged build
 * never reads it): windows open at their normal size but far outside the screens, without the focus,
 * have no taskbar button (so the taskbar cannot flash), and keep rendering at full rate while
 * they are covered by other windows or not focused.
 */
import type { BrowserWindow, BrowserWindowConstructorOptions } from 'electron';

type Env = Readonly<Record<string, string | undefined>>;

/** Whether windows are to stay in the background: only outside a packaged build, and only when asked. */
export function backgroundWindowsRequested(packaged: boolean, env: Env): boolean {
  return !packaged && env.ORD_TEST_BACKGROUND_WINDOWS === '1';
}

/**
 * Where a background window is placed: far outside every screen, so that it never appears over
 * the person's own programs. The page is rendered exactly as in a visible window (nothing about
 * its compositing changes), so pixel checks measure the same as without the switch.
 */
export const BACKGROUND_POSITION = -32_000;

/** The window options that keep a window out of the taskbar and off the screens when `background` is set. */
export function backgroundWindowOptions(background: boolean): BrowserWindowConstructorOptions {
  return background ? { skipTaskbar: true, x: BACKGROUND_POSITION, y: BACKGROUND_POSITION } : {};
}

/** Shows `window` when it is ready: with the focus, or without it when `background` is set. */
export function showWhenReady(window: BrowserWindow, background: boolean): void {
  window.once('ready-to-show', () => (background ? window.showInactive() : window.show()));
}

/**
 * Chromium switches that keep a covered or unfocused window rendering at full rate: Windows'
 * occlusion tracking would otherwise treat a window behind others as hidden and stop its
 * animation frames. A window hidden on purpose stays hidden (and is not drawn), so the
 * `backgroundThrottling` web preference is left alone: turning it off makes a hidden window
 * behave as a shown one, which the resume-after-hidden behavior depends on. `disable-features`
 * takes one comma separated list, so `existing` (what the
 * command line already named) is kept.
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
