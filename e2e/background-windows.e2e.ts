// With ORD_TEST_BACKGROUND_WINDOWS=1 (what Windows test runs set) the app's window is shown
// without the focus and far outside the screens, and renders like a normal one.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { launchApp, until } from './launch.ts';
import type { LaunchedApp } from './launch.ts';

let launched: LaunchedApp;

beforeAll(async () => {
  launched = await launchApp(undefined, () => ({ ORD_TEST_BACKGROUND_WINDOWS: '1' }));
});

afterAll(async () => {
  await launched?.close();
});

describe('a window in the background', () => {
  it('is shown to the app yet off every screen and without the focus', async () => {
    // The window is shown a moment after the launch (when its page is ready to show).
    const read = () =>
      launched.app.evaluate(({ BrowserWindow, screen }) => {
        const window = BrowserWindow.getAllWindows()[0]!;
        const bounds = window.getBounds();
        const intersects = screen.getAllDisplays().some((display) => {
          const d = display.bounds;
          return (
            bounds.x < d.x + d.width &&
            bounds.x + bounds.width > d.x &&
            bounds.y < d.y + d.height &&
            bounds.y + bounds.height > d.y
          );
        });
        return {
          visible: window.isVisible(),
          minimized: window.isMinimized(),
          intersects,
          focused: window.isFocused(),
        };
      });
    const state = await until(read, (value) => value.visible);
    expect(state.visible).toBe(true);
    expect(state.minimized).toBe(false);
    expect(state.intersects).toBe(false);
    // Without a window manager (the virtual display) nothing defines what "focused" means.
    if (process.platform === 'win32') expect(state.focused).toBe(false);
  });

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
