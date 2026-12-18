// End-to-end check that Electron's and Chromium's own keys do nothing in a normal run (no reload,
// no closing of the window, no zoom, no developer tools: Ctrl+Shift+I belongs to the page's
// shortcuts), and that the developer tools exist only with --devtools, open with F12 and start
// the console with the warning about pasting. A pinch gesture does not scale the page either.
import type { Page } from 'playwright';
import { afterEach, describe, expect, it } from 'vitest';
import { launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { quietFor, spacedBy } from './timing.ts';

let launched: LaunchedApp | null = null;

afterEach(async () => {
  await launched?.close();
  launched = null;
});

/** What the main process says about the window: its zoom, its developer tools, how many there are. */
async function windowState(app: LaunchedApp): Promise<{
  windows: number;
  zoom: number;
  devTools: boolean;
  menu: boolean;
}> {
  return app.app.evaluate(({ BrowserWindow, Menu }) => {
    const windows = BrowserWindow.getAllWindows().filter((window) => !window.isDestroyed());
    const main = windows.find((window) => window.isVisible()) ?? windows[0]!;
    return {
      windows: windows.length,
      zoom: main.webContents.getZoomFactor(),
      devTools: main.webContents.isDevToolsOpened(),
      menu: Menu.getApplicationMenu() !== null,
    };
  });
}

/** The pause after a key, for the app to have handled it before the next one. */
const KEY_GAP_MS = 150;
/**
 * How long the window is watched for something that must not happen, such as developer tools
 * that open (a longer time is only safer).
 */
const QUIET_MS = 2000;

/** Presses `chords` on the page. */
async function pressAll(page: Page, chords: string[]): Promise<void> {
  for (const chord of chords) {
    await page.keyboard.press(chord);
    await spacedBy(KEY_GAP_MS);
  }
}

/**
 * Presses a key the way the system delivers it, through the window's input handling in the main
 * process (where Electron's menu accelerators and `before-input-event` see it); the page's own
 * `keyboard` goes straight to the page.
 */
async function nativeKey(
  app: LaunchedApp,
  keyCode: string,
  modifiers: string[] = [],
): Promise<void> {
  await app.app.evaluate(
    ({ BrowserWindow }, { code, mods }) => {
      const windows = BrowserWindow.getAllWindows().filter((window) => !window.isDestroyed());
      const main = windows.find((window) => window.isVisible()) ?? windows[0]!;
      const modifiers = mods as ('control' | 'shift' | 'alt' | 'meta')[];
      main.webContents.sendInputEvent({ type: 'keyDown', keyCode: code, modifiers });
      main.webContents.sendInputEvent({ type: 'keyUp', keyCode: code, modifiers });
    },
    { code: keyCode, mods: modifiers },
  );
  await spacedBy(KEY_GAP_MS);
}

/** Sets how far a pinch may scale the main window's page (Electron's own limits are 1 and 1). */
async function setPinchLimits(app: LaunchedApp, min: number, max: number): Promise<void> {
  await app.app.evaluate(
    async ({ BrowserWindow }, { low, high }) => {
      const windows = BrowserWindow.getAllWindows().filter((window) => !window.isDestroyed());
      const main = windows.find((window) => window.isVisible()) ?? windows[0]!;
      await main.webContents.setVisualZoomLevelLimits(low, high);
    },
    { low: min, high: max },
  );
}

describe('the window’s keys in a normal run', () => {
  it('leave reloading, closing, zooming, the menu bar and the developer tools alone', async () => {
    launched = await launchApp();
    const { page } = launched;
    await page.waitForSelector('#beatmap-sets');
    // A mark on the page's window, which a reload would take away.
    await page.evaluate(() => {
      (window as unknown as { __kept: boolean }).__kept = true;
    });
    const before = await windowState(launched);
    expect(before.zoom).toBe(1);
    expect(before.devTools).toBe(false);
    await pressAll(page, [
      'Control+Shift+KeyI',
      'F12',
      'Control+KeyR',
      'Control+Shift+KeyR',
      'F5',
      'Control+KeyW',
      'Control+Equal',
      'Control+Shift+Equal',
      'Control+Minus',
      'Control+Digit0',
      'Alt',
      'Alt+ArrowLeft',
      'Alt+ArrowRight',
    ]);
    // F12 opens the developer tools of a development run; this is not one.
    await nativeKey(launched, 'F12');
    // Opening the tools takes a moment when they do open.
    await quietFor(QUIET_MS);
    expect((await windowState(launched)).devTools).toBe(false);
    for (const [key, mods] of [
      ['I', ['control', 'shift']],
      ['R', ['control']],
      ['R', ['control', 'shift']],
      ['W', ['control']],
      ['=', ['control']],
      ['-', ['control']],
      ['0', ['control']],
      ['Left', ['alt']],
      ['Right', ['alt']],
    ] as const) {
      await nativeKey(launched, key, [...mods]);
    }
    await quietFor(QUIET_MS);
    expect(await page.evaluate(() => (window as unknown as { __kept?: boolean }).__kept)).toBe(
      true,
    );
    const after = await windowState(launched);
    expect(after).toEqual(before);
    expect(after.windows).toBe(1);
    expect(after.zoom).toBe(1);
    expect(after.devTools).toBe(false);
    // No menu bar to show.
    expect(after.menu).toBe(false);
  });
});

describe('a pinch gesture in a normal run', () => {
  it('leaves the page at its normal scale', async () => {
    launched = await launchApp();
    const { page } = launched;
    await page.waitForSelector('#beatmap-sets');
    const scale = (): Promise<number> => page.evaluate(() => window.visualViewport?.scale ?? 1);
    expect(await scale()).toBe(1);
    const session = await page.context().newCDPSession(page);
    const pinch = (): Promise<unknown> =>
      session.send('Input.synthesizePinchGesture', { x: 400, y: 300, scaleFactor: 2.5 });
    await pinch();
    await quietFor(KEY_GAP_MS);
    expect(await scale()).toBe(1);
    expect((await windowState(launched)).zoom).toBe(1);
    // The same gesture does scale the page once zooming is allowed, so the check above cannot
    // pass merely because the gesture never reaches the page.
    await setPinchLimits(launched, 1, 3);
    await pinch();
    await expect.poll(scale, { timeout: 10_000 }).toBeGreaterThan(1);
  });
});

describe('the developer tools', () => {
  it('open with F12 and --devtools, start with the warning, and never with Ctrl+Shift+I', async () => {
    launched = await launchApp(undefined, undefined, ['--devtools']);
    const { page } = launched;
    await page.waitForSelector('#beatmap-sets');
    const logged: string[] = [];
    page.on('console', (message) => logged.push(message.text()));
    await nativeKey(launched, 'I', ['control', 'shift']);
    await quietFor(QUIET_MS);
    expect((await windowState(launched)).devTools).toBe(false);
    await nativeKey(launched, 'F12');
    await expect
      .poll(async () => (await windowState(launched!)).devTools, { timeout: 10_000 })
      .toBe(true);
    // Both lines are logged by the page a moment apart: wait for both, then check their order.
    await expect
      .poll(
        () =>
          logged.some((line) => line.includes('Stop!')) &&
          logged.some((line) => line.includes('scam')),
        { timeout: 10_000 },
      )
      .toBe(true);
    expect(logged.findIndex((line) => line.includes('Stop!'))).toBeLessThan(
      logged.findIndex((line) => line.includes('scam')),
    );
    await nativeKey(launched, 'F12');
    await expect
      .poll(async () => (await windowState(launched!)).devTools, { timeout: 10_000 })
      .toBe(false);
  });
});
