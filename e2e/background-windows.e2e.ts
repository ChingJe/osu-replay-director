// With ORD_TEST_BACKGROUND_WINDOWS=1 (what Windows test runs set) the app's window is shown
// without the focus and far outside the screens, and renders like a normal one.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';

let launched: LaunchedApp;

beforeAll(async () => {
  launched = await launchApp(undefined, () => ({ ORD_TEST_BACKGROUND_WINDOWS: '1' }));
});

afterAll(async () => {
  await launched?.close();
});

describe('a window in the background', () => {
  it('is shown to the app yet off the screens and without the focus', async () => {
    const state = await launched.app.evaluate(({ BrowserWindow }) => {
      const window = BrowserWindow.getAllWindows()[0]!;
      return {
        visible: window.isVisible(),
        opacity: window.getOpacity(),
        focused: window.isFocused(),
      };
    });
    expect(state.visible).toBe(true);
    expect(state.x).toBeLessThan(-10_000);
    expect(state.focused).toBe(false);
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
