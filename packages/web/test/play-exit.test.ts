/** Leaving the playback: asks made while a leave is under way are taken in by it. */
import { describe, expect, it, vi } from 'vitest';
vi.mock('../src/window-full-screen.ts', () => ({ windowFullScreen: () => ({ isOn: false }) }));

import { nextTurn } from '../../../test-support/timing.ts';
import { createPlayContext } from '../src/play/playback-context.ts';

function contextWith(canLeave: () => Promise<boolean>) {
  const dispose = vi.fn();
  const onExit = vi.fn();
  const ctx = createPlayContext({
    options: { master: {}, canLeave, onExit } as never,
    project: {} as never,
    startSeed: {} as never,
    controller: { current: undefined, speed: 1 } as never,
    music: {} as never,
    chrome: { stage: {} } as never,
    signal: new AbortController().signal,
    resume: null,
    wanted: () => ({}) as never,
    applyPrefs: () => {},
    changeAuto: () => {},
    dragAuto: () => {},
    changeAutoMods: () => {},
    modsUndo: () => null,
    syncLook: () => {},
    skins: {} as never,
    skinOf: () => null,
    dispose,
  });
  return { ctx, dispose, onExit };
}

describe('leaving the playback', () => {
  it('leaves once when it is asked twice before the saves are settled', async () => {
    const settles: ((leave: boolean) => void)[] = [];
    const { ctx, dispose, onExit } = contextWith(
      () => new Promise<boolean>((resolve) => settles.push(resolve)),
    );
    ctx.exit();
    ctx.exit();
    for (const settle of settles) settle(true);
    await Promise.resolve();
    await Promise.resolve();
    expect(dispose).toHaveBeenCalledTimes(1);
    expect(onExit).toHaveBeenCalledTimes(1);
  });

  it('can be asked again after the user chose to stay', async () => {
    const answers = [false, true];
    const { ctx, dispose, onExit } = contextWith(() => Promise.resolve(answers.shift()!));
    ctx.exit();
    await Promise.resolve();
    await Promise.resolve();
    expect(onExit).not.toHaveBeenCalled();
    ctx.exit();
    await Promise.resolve();
    await Promise.resolve();
    expect(dispose).toHaveBeenCalledTimes(1);
    expect(onExit).toHaveBeenCalledTimes(1);
  });

  it('can be asked again after the saves could not be settled', async () => {
    const answers = [Promise.reject(new Error('write failed')), Promise.resolve(true)];
    const { ctx, onExit } = contextWith(() => answers.shift()!);
    const unhandled: unknown[] = [];
    const note = (reason: unknown): void => void unhandled.push(reason);
    process.on('unhandledRejection', note);
    ctx.exit();
    await nextTurn();
    process.off('unhandledRejection', note);
    ctx.exit();
    await Promise.resolve();
    await Promise.resolve();
    expect(onExit).toHaveBeenCalledTimes(1);
  });

  it('does not leave again once it has left, and goes on with the latest named target', async () => {
    const settles: ((leave: boolean) => void)[] = [];
    const { ctx, dispose, onExit } = contextWith(
      () => new Promise<boolean>((resolve) => settles.push(resolve)),
    );
    const play = { id: 'play' } as never;
    ctx.exit(play);
    ctx.exit();
    for (const settle of settles) settle(true);
    await Promise.resolve();
    await Promise.resolve();
    ctx.exit();
    await Promise.resolve();
    await Promise.resolve();
    expect(dispose).toHaveBeenCalledTimes(1);
    expect(onExit).toHaveBeenCalledTimes(1);
    expect(onExit).toHaveBeenCalledWith(play, undefined);
  });
});
