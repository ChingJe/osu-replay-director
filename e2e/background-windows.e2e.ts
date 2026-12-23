// With ORD_TEST_BACKGROUND_WINDOWS=1 (what Windows test runs set) the app's window is shown
// without the focus, inside a screen other than the primary one when there is one (else off every
// screen), and renders like a normal one.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { launchApp } from './launch.ts';
import { untilValue } from './timing.ts';
import type { LaunchedApp } from './launch.ts';

let launched: LaunchedApp;

beforeAll(async () => {
  launched = await launchApp(undefined, () => ({ ORD_TEST_BACKGROUND_WINDOWS: '1' }));
});

afterAll(async () => {
  await launched?.close();
});

describe('a window in the background', () => {
  it('is shown to the app yet away from the primary screen and without the focus', async () => {
    // The window is shown as soon as the app has made it, a moment after the launch.
    const read = () =>
      launched.app.evaluate(({ BrowserWindow, screen }) => {
        const window = BrowserWindow.getAllWindows()[0]!;
        const bounds = window.getBounds();
        const overlaps = (d: Electron.Rectangle): boolean =>
          bounds.x < d.x + d.width &&
          bounds.x + bounds.width > d.x &&
          bounds.y < d.y + d.height &&
          bounds.y + bounds.height > d.y;
        const contained = (d: Electron.Rectangle): boolean =>
          bounds.x >= d.x &&
          bounds.y >= d.y &&
          bounds.x + bounds.width <= d.x + d.width &&
          bounds.y + bounds.height <= d.y + d.height;
        const primary = screen.getPrimaryDisplay().bounds;
        const others = screen
          .getAllDisplays()
          .map((display) => display.bounds)
          .filter((d) => d.x !== primary.x || d.y !== primary.y);
        const intersects = overlaps(primary);
        const insideOther = others.some(contained);
        const anyScreen = others.some(overlaps) || intersects;
        return {
          visible: window.isVisible(),
          minimized: window.isMinimized(),
          intersects,
          insideOther,
          anyScreen,
          others: others.length,
          focused: window.isFocused(),
        };
      });
    const state = await untilValue(read, (value) => value.visible);
    expect(state.visible).toBe(true);
    expect(state.minimized).toBe(false);
    // Never over the primary screen; inside another screen when one exists, else off every screen.
    expect(state.intersects).toBe(false);
    if (state.others > 0) expect(state.insideOther || !state.anyScreen).toBe(true);
    else expect(state.anyScreen).toBe(false);
    // Without a window manager (the virtual display) nothing defines what "focused" means.
    if (process.platform === 'win32') expect(state.focused).toBe(false);
  });

  it.skipIf(process.platform !== 'win32')(
    'has no frame on Windows and the content of the framed window',
    async () => {
      const size = await launched.app.evaluate(({ BrowserWindow }) => {
        const window = BrowserWindow.getAllWindows()[0]!;
        return { window: window.getSize(), content: window.getContentSize() };
      });
      expect(size).toEqual({ window: [1264, 761], content: [1264, 761] });
    },
  );

  // Electron implements window opacity on Windows only (of the two platforms tested), so the
  // assertion discriminates there; the unit tests of the options guard the other platforms.
  it.skipIf(process.platform !== 'win32')(
    'is fully transparent on Windows, so that no frame of it can ever be seen',
    async () => {
      const opacity = await launched.app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows().map((window) => window.getOpacity()),
      );
      expect(opacity.length).toBeGreaterThan(0);
      expect(opacity.every((value) => value === 0)).toBe(true);
    },
  );

  it('is visible to its page', async () => {
    expect(await launched.page.evaluate(() => document.visibilityState)).toBe('visible');
  });

  it('keeps drawing frames', async () => {
    const frames = await launched.page.evaluate(
      () =>
        new Promise<number>((resolve) => {
          let count = 0;
          const tick = (): void => {
            count += 1;
            if (count >= 30) resolve(count);
            else requestAnimationFrame(tick);
          };
          requestAnimationFrame(tick);
        }),
    );
    expect(frames).toBe(30);
  });
});
