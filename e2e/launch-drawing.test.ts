// Checks of `launchDrawing`, which makes a launch again when the window of the app never draws a
// frame (see its comment), with fake apps: no Electron is started.
import type { ElectronApplication, Page } from 'playwright';
import { describe, expect, it, vi } from 'vitest';
import { frameHasPassed, launchDrawing } from './launch.ts';

/** A fake launch whose n-th app draws (or not) as `draws[n]` says; `closed` counts the closes. */
function fakeLaunches(draws: readonly boolean[]) {
  const state = { launched: 0, closed: 0 };
  const launch = async (): Promise<ElectronApplication> => {
    const willDraw = draws[state.launched++] ?? false;
    const page = {
      waitForFunction: () => (willDraw ? Promise.resolve() : Promise.reject(new Error('Timeout'))),
    } as unknown as Page;
    return {
      firstWindow: async () => page,
      close: async () => {
        state.closed += 1;
      },
    } as unknown as ElectronApplication;
  };
  return { state, launch };
}

describe('launchDrawing', () => {
  it('keeps the first app when its window draws a frame', async () => {
    const { state, launch } = fakeLaunches([true]);
    const { app } = await launchDrawing(launch);
    expect(state).toEqual({ launched: 1, closed: 0 });
    expect(app).toBeDefined();
  });

  it('closes an app whose window never draws and gives the next one', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const { state, launch } = fakeLaunches([false, false, true]);
      await launchDrawing(launch);
      expect(state).toEqual({ launched: 3, closed: 2 });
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
      expect(state).toEqual({ launched: 3, closed: 3 });
    } finally {
      warn.mockRestore();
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
