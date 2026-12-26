/** Writing the prefs while the library folder, where the portable half is kept, does not answer. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { StoredSettings } from '@ord/core';
import { flushPrefs, initPrefs, loadPrefs, savePrefs } from '../src/prefs/prefs-store.ts';
import { settleSaves } from '../src/project/save-guard.ts';
import { onSaveProblem, saveProblem, setSaveProblem } from '../src/save-problems.ts';

const NONE: StoredSettings = { portable: null, machine: null, notices: [] };

interface Answer {
  ok: boolean;
  value?: unknown;
  error?: { code: string; message: string };
}

const WRITTEN: Answer = { ok: true, value: null };
const failed = (message: string): Answer => ({ ok: false, error: { code: 'NO_SPACE', message } });

/** A page whose library folder answers a write only when `answer` is called. */
async function slowPage() {
  const machine: Array<Record<string, unknown>> = [];
  const portable: Array<Record<string, unknown>> = [];
  const waiting: Array<(answer: Answer) => void> = [];
  const state: { machine: Answer | Promise<Answer> } = { machine: WRITTEN };
  const hidden: Array<() => void> = [];
  (globalThis as unknown as { window: unknown }).window = {
    ord: {
      invoke: async (channel: string, request: { settings: Record<string, unknown> }) => {
        if (channel === 'settings.read') return { ok: true, value: NONE };
        if (channel === 'settings.writePortable') {
          portable.push(request.settings);
          return new Promise<Answer>((resolve) => waiting.push(resolve));
        }
        machine.push(request.settings);
        return state.machine;
      },
    },
    addEventListener: (_event: string, listener: () => void) => hidden.push(listener),
  };
  await initPrefs();
  return {
    machine,
    portable,
    waiting,
    state,
    hide: () => {
      for (const listener of hidden) listener();
    },
    answer: (answer: Answer) => waiting.shift()!(answer),
  };
}

const volume = (master: number) => ({ master, music: 2, effects: 3, listen: 4 });

let stuck: Awaited<ReturnType<typeof slowPage>>;

beforeEach(async () => {
  vi.useFakeTimers();
  setSaveProblem('prefs', null);
  stuck = await slowPage();
});

afterEach(async () => {
  // The writes under way end, so that those of the next test are not behind them.
  const ended = flushPrefs();
  for (let turn = 0; turn < 5; turn++) {
    for (const answer of stuck.waiting.splice(0)) answer(WRITTEN);
    await vi.advanceTimersByTimeAsync(0);
  }
  await ended;
  vi.useRealTimers();
  delete (globalThis as unknown as { window?: unknown }).window;
});

describe('the prefs while the library folder does not answer', () => {
  it('writes this computer’s settings without waiting for the portable ones', async () => {
    savePrefs({ ...loadPrefs(), skinId: 'builtin:neon', volume: volume(1) });
    await vi.advanceTimersByTimeAsync(1000);
    expect(stuck.waiting).toHaveLength(1);
    expect(stuck.machine).toEqual([{ volume: volume(1) }]);
  });

  it('keeps this computer’s settings when the app is closed right after a change', async () => {
    savePrefs({ ...loadPrefs(), skinId: 'builtin:neon' });
    await vi.advanceTimersByTimeAsync(1000);
    savePrefs({ ...loadPrefs(), volume: volume(5) });
    const settled = settleSaves();
    await vi.advanceTimersByTimeAsync(0);
    expect(stuck.machine).toEqual([{ volume: volume(5) }]);
    // The portable half is still not written: closing says so.
    await vi.advanceTimersByTimeAsync(5000);
    expect(await settled).toBe(false);
  });

  it('keeps this computer’s settings when the page goes away right after a change', async () => {
    savePrefs({ ...loadPrefs(), skinId: 'builtin:neon', volume: volume(6) });
    stuck.hide();
    await vi.advanceTimersByTimeAsync(0);
    savePrefs({ ...loadPrefs(), volume: volume(7) });
    stuck.hide();
    await vi.advanceTimersByTimeAsync(0);
    expect(stuck.machine).toEqual([{ volume: volume(6) }, { volume: volume(7) }]);
  });

  it('writes a half once at a time, and what it holds by then last', async () => {
    for (const skinId of ['builtin:neon', 'builtin:classic', 'stable:Plain']) {
      savePrefs({ ...loadPrefs(), skinId });
      void flushPrefs();
      await vi.advanceTimersByTimeAsync(0);
    }
    expect(stuck.portable.map((settings) => settings.skinId)).toEqual(['builtin:neon']);
    stuck.answer(WRITTEN);
    await vi.advanceTimersByTimeAsync(0);
    expect(stuck.portable.map((settings) => settings.skinId)).toEqual([
      'builtin:neon',
      'stable:Plain',
    ]);
  });

  it('is not settled before this computer’s settings are written', async () => {
    let written!: (answer: Answer) => void;
    stuck.state.machine = new Promise((resolve) => (written = resolve));
    savePrefs({ ...loadPrefs(), volume: volume(9) });
    let settled: boolean | undefined;
    void settleSaves().then((saved) => (settled = saved));
    await vi.advanceTimersByTimeAsync(1000);
    expect(settled).toBeUndefined();
    written(WRITTEN);
    await vi.advanceTimersByTimeAsync(0);
    expect(settled).toBe(true);
  });

  it('shows the portable problem once when both halves fail, until both are written', async () => {
    const shown: Array<string | undefined> = [];
    const stop = onSaveProblem(() => shown.push(saveProblem()?.detail));
    savePrefs({ ...loadPrefs(), skinId: 'builtin:neon', volume: volume(8) });
    stuck.state.machine = failed('settings folder');
    const flushed = flushPrefs();
    await vi.advanceTimersByTimeAsync(0);
    // The library folder may never answer: what is known by now is told.
    expect(shown).toEqual([expect.stringMatching(/settings folder/)]);
    stuck.answer(failed('library folder'));
    await flushed;
    expect(shown.slice(1)).toEqual([expect.stringMatching(/library folder/)]);

    stuck.state.machine = WRITTEN;
    const again = flushPrefs();
    await vi.advanceTimersByTimeAsync(0);
    // This computer's half is written, the portable one is not yet: the same problem, not told anew.
    expect(shown).toHaveLength(2);
    expect(saveProblem()?.detail).toMatch(/library folder/);
    stuck.answer(WRITTEN);
    await again;
    expect(saveProblem()).toBeNull();
    stop();
  });
});
