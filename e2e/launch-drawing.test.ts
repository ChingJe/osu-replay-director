// Checks of `launchDrawing`, which makes a launch again when the window of the app never draws a
// frame (see its comment), with fake apps: no Electron is started or asked for.
import type { ElectronApplication, Page } from 'playwright';
import { describe, expect, it, vi } from 'vitest';
import { appLaunch, frameHasPassed, launchDrawing } from './launch.ts';

const electronExecutable = vi.hoisted(() => vi.fn(() => 'the-executable'));
vi.mock('./electron-env.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./electron-env.ts')>()),
  electronExecutable,
}));
// Read before any test: Vitest clears the calls of a mock before each one.
const askedAtLoad = electronExecutable.mock.calls.length;

/** A fake launch whose n-th app draws (or not) as `draws[n]` says; `closed` counts the closes. */
function fakeLaunches(
  draws: readonly boolean[],
  options: { firstWindowFails?: boolean; closeHangs?: boolean } = {},
) {
  const state = { launched: 0, closed: 0, killed: 0 };
  const launch = async (): Promise<ElectronApplication> => {
    const willDraw = draws[state.launched++] ?? false;
    const page = {
      waitForFunction: () => (willDraw ? Promise.resolve() : Promise.reject(new Error('Timeout'))),
    } as unknown as Page;
    return {
      firstWindow: async () => {
        if (options.firstWindowFails) throw new Error('no window');
        return page;
      },
      close: () => {
        state.closed += 1;
        // A wedged app: the close never comes back.
        return options.closeHangs ? new Promise<void>(() => {}) : Promise.resolve();
      },
      process: () => ({
        pid: undefined,
        kill: () => {
          state.killed += 1;
        },
      }),
    } as unknown as ElectronApplication;
  };
  return { state, launch };
}

describe('appLaunch', () => {
  it('asks for the executable of Electron only when it is read, not when loaded', () => {
    expect(askedAtLoad).toBe(0);
    expect(appLaunch.executablePath).toBe('the-executable');
  });
});

describe('launchDrawing', () => {
  it('keeps the first app when its window draws a frame', async () => {
    const { state, launch } = fakeLaunches([true]);
    const { app } = await launchDrawing(launch);
    expect(state).toEqual({ launched: 1, closed: 0, killed: 0 });
    expect(app).toBeDefined();
  });

  it('closes an app whose window never draws and gives the next one', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const { state, launch } = fakeLaunches([false, false, true]);
      await launchDrawing(launch);
      expect(state).toEqual({ launched: 3, closed: 2, killed: 0 });
      expect(warn).toHaveBeenCalledTimes(2);
    } finally {
      warn.mockRestore();
    }
  });

  it('gives up with the reason when no launch draws, with every app closed', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const { state, launch } = fakeLaunches([false, false, false, true]);
      await expect(launchDrawing(launch)).rejects.toThrow(/drew no frame/);
      expect(state).toEqual({ launched: 3, closed: 3, killed: 0 });
    } finally {
      warn.mockRestore();
    }
  });
});

describe('launchDrawing, when an app goes wrong in another way', () => {
  it('closes the app of a window that cannot be found, and does not launch again', async () => {
    const { state, launch } = fakeLaunches([true], { firstWindowFails: true });
    await expect(launchDrawing(launch)).rejects.toThrow('no window');
    expect(state).toEqual({ launched: 1, closed: 1, killed: 0 });
  });

  it('kills an app that does not close before it launches the next', async () => {
    vi.useFakeTimers();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const { state, launch } = fakeLaunches([false, true], { closeHangs: true });
      const launching = launchDrawing(launch);
      await vi.advanceTimersByTimeAsync(30_000);
      await launching;
      expect(state).toEqual({ launched: 2, closed: 1, killed: 1 });
    } finally {
      warn.mockRestore();
      vi.useRealTimers();
    }
  });
});

describe('frameHasPassed', () => {
  it('answers false until the frame it asked for has come, and true after', () => {
    const asked: Array<() => void> = [];
    vi.stubGlobal('requestAnimationFrame', (callback: () => void) => asked.push(callback));
    try {
      expect(frameHasPassed()).toBe(false);
      // Asked for one frame only, however often it is called before that frame.
      expect(frameHasPassed()).toBe(false);
      expect(asked).toHaveLength(1);
      asked[0]!();
      expect(frameHasPassed()).toBe(true);
    } finally {
      vi.unstubAllGlobals();
      const state = globalThis as unknown as { __frameAsked?: boolean; __framePassed?: boolean };
      delete state.__frameAsked;
      delete state.__framePassed;
    }
  });
});
