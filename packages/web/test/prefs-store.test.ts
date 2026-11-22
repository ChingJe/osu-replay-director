/** Where each pref is kept, and how the prefs are read at start and written back. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import {
  flushPrefs,
  forgetLayoutPreset,
  initPrefs,
  loadPrefs,
  prefsBlocked,
  rememberLayoutPreset,
  savePrefs,
  selectedLayoutPreset,
} from '../src/prefs/prefs-store.ts';
import { joinPrefs, splitPrefs } from '../src/prefs/prefs-split.ts';
import type { StoredSettings } from '@ord/core';
import { saveProblem, setSaveProblem, shownProblem } from '../src/save-problems.ts';

describe('the two halves of the prefs', () => {
  const { portable, machine } = splitPrefs(DEFAULT_PREFS);
  const keys = (value: unknown): string[] => Object.keys(value as object).sort();

  it('keep what goes with the user apart from what belongs to this computer', () => {
    expect(keys(portable)).toEqual(
      [
        'appearance',
        'auto',
        'export',
        'keymap',
        'media',
        'playback',
        'shortcuts',
        'showHit300',
        'skinId',
      ].sort(),
    );
    expect(keys(machine)).toEqual([
      'export',
      'library',
      'performance',
      'playback',
      'songSelect',
      'studio',
      'updateCheck',
      'volume',
    ]);
  });

  it('put the encoder, the output folder and the audio offset on this computer only', () => {
    expect(keys((portable.export as Record<string, unknown>).video)).not.toContain('encoder');
    expect(keys((portable.export as Record<string, unknown>).output)).toEqual(['fileNameTemplate']);
    expect(keys(portable.playback)).not.toContain('audioOffsetMs');
    expect(machine.export).toEqual({
      video: { encoder: DEFAULT_PREFS.export.video.encoder },
      output: { folder: null },
    });
    expect(machine.playback).toEqual({ audioOffsetMs: 0 });
  });

  it('keep the range fade of the export dialog with the user', () => {
    expect((portable.export as Record<string, unknown>).rangeFade).toEqual({
      enabled: false,
      ms: 1000,
    });
    expect(machine.export).not.toHaveProperty('rangeFade');
  });

  it('are put together again, the computer’s over the portable', () => {
    expect(joinPrefs({ a: { x: 1, y: 2 } }, { a: { y: 3 } })).toEqual({ a: { x: 1, y: 3 } });
    expect(joinPrefs('text', 5)).toBe(5);
    expect(joinPrefs(undefined, undefined)).toEqual({});
  });

  it('never take the output folder from the portable half', () => {
    const traveled = { export: { output: { folder: '/elsewhere', fileNameTemplate: '{title}' } } };
    expect(joinPrefs(traveled, {})).toEqual({
      export: { output: { fileNameTemplate: '{title}' } },
    });
    expect(joinPrefs(traveled, { export: { output: { folder: '/mine' } } })).toEqual({
      export: { output: { fileNameTemplate: '{title}', folder: '/mine' } },
    });
  });

  it('ignore keys that would reach the prototype of the result', () => {
    const hostile = JSON.parse(
      '{"__proto__":{"polluted":1},"a":{"constructor":{"x":1},"prototype":{"y":2},"ok":1}}',
    );
    const joined = joinPrefs(hostile, hostile) as Record<string, unknown>;
    expect(Object.getPrototypeOf(joined)).toBe(Object.prototype);
    expect(joined.polluted).toBeUndefined();
    expect(joined).toEqual({ a: { ok: 1 } });
    expect(Object.keys(joinPrefs({}, hostile) as object)).toEqual(['a']);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
});

/** A page whose main process keeps the settings; `fail` makes its writes fail. */
function page(initial: StoredSettings) {
  const writes: Array<{ channel: string; settings: Record<string, unknown> }> = [];
  const state = { fail: false };
  const ord = {
    invoke: async (channel: string, request: { settings: Record<string, unknown> }) => {
      if (channel === 'settings.read') return { ok: true, value: initial };
      writes.push({ channel, settings: request.settings });
      if (state.fail) return { ok: false, error: { code: 'INTERNAL', message: 'disk full' } };
      return { ok: true, value: null };
    },
    on: () => () => {},
  };
  const listeners: Array<() => void> = [];
  (globalThis as unknown as { window: unknown }).window = {
    ord,
    addEventListener: (_event: string, listener: () => void) => listeners.push(listener),
  };
  return { writes, state, listeners };
}

const NONE: StoredSettings = { portable: null, machine: null, notices: [] };

beforeEach(() => {
  vi.useFakeTimers();
  for (const source of ['prefs', 'projects', 'prefs-read'] as const) setSaveProblem(source, null);
});

afterEach(() => {
  vi.useRealTimers();
  delete (globalThis as unknown as { window?: unknown }).window;
});

describe('the prefs at start', () => {
  it('are the defaults when nothing is stored, and the stored ones when something is', async () => {
    page(NONE);
    expect(await initPrefs()).toEqual([]);
    expect(loadPrefs()).toEqual(DEFAULT_PREFS);
    expect(selectedLayoutPreset()).toBeNull();
    const { portable, machine } = splitPrefs({
      ...DEFAULT_PREFS,
      skinId: 'builtin:neon',
      volume: { master: 10, music: 20, effects: 30, listen: 40 },
    });
    page({
      portable: { ...portable, selectedLayoutPreset: { id: 'layoutPreset:7', name: 'Mine' } },
      machine,
      notices: ['x'],
    });
    expect(await initPrefs()).toEqual(['x']);
    expect(loadPrefs().skinId).toBe('builtin:neon');
    expect(loadPrefs().volume).toEqual({ master: 10, music: 20, effects: 30, listen: 40 });
    expect(selectedLayoutPreset()).toEqual({ id: 'layoutPreset:7', name: 'Mine' });
  });

  it('take no preset that is not a choice', async () => {
    for (const choice of [5, 'x', { id: 3, name: 'x' }, { id: '', name: 'x' }, { id: 'a' }]) {
      page({ portable: { selectedLayoutPreset: choice }, machine: null, notices: [] });
      await initPrefs();
      expect(selectedLayoutPreset()).toBeNull();
    }
  });

  it('are the defaults, told, when the settings cannot be read, and need no bridge in a browser', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    (globalThis as unknown as { window: unknown }).window = {
      ord: { invoke: async () => ({ ok: false, error: { code: 'INTERNAL', message: 'no' } }) },
      addEventListener: () => {},
    };
    expect(await initPrefs()).toHaveLength(1);
    expect(loadPrefs()).toEqual(DEFAULT_PREFS);
    (globalThis as unknown as { window: unknown }).window = {};
    expect(await initPrefs()).toEqual([]);
  });
});

describe('writing the prefs', () => {
  it('writes a run of changes once, a moment after the last, and only the half that changed', async () => {
    const { writes } = page(NONE);
    await initPrefs();
    savePrefs({ ...loadPrefs(), volume: { master: 1, music: 2, effects: 3, listen: 7 } });
    savePrefs({ ...loadPrefs(), volume: { master: 4, music: 5, effects: 6, listen: 8 } });
    expect(writes).toEqual([]);
    await vi.advanceTimersByTimeAsync(1000);
    expect(writes.map((write) => write.channel)).toEqual(['settings.writeMachine']);
    expect(writes[0]!.settings.volume).toEqual({ master: 4, music: 5, effects: 6, listen: 8 });
    savePrefs({ ...loadPrefs(), skinId: 'builtin:neon' });
    await vi.advanceTimersByTimeAsync(1000);
    expect(writes.map((write) => write.channel)).toEqual([
      'settings.writeMachine',
      'settings.writePortable',
    ]);
    // Nothing changed: nothing is written.
    savePrefs({ ...loadPrefs() });
    await flushPrefs();
    expect(writes).toHaveLength(2);
  });

  it('keeps the chosen preset with the portable settings', async () => {
    const { writes } = page(NONE);
    await initPrefs();
    rememberLayoutPreset({ id: 'builtin:showcase', name: 'Showcase' });
    await flushPrefs();
    expect(writes).toHaveLength(1);
    expect(writes[0]).toMatchObject({
      channel: 'settings.writePortable',
      settings: { selectedLayoutPreset: { id: 'builtin:showcase', name: 'Showcase' } },
    });
    forgetLayoutPreset();
    await flushPrefs();
    expect(writes[1]!.settings).not.toHaveProperty('selectedLayoutPreset');
  });

  it('writes at once when asked to, and when the page is hidden', async () => {
    const { writes, listeners } = page(NONE);
    await initPrefs();
    savePrefs({ ...loadPrefs(), showHit300: true });
    for (const listener of listeners) listener();
    await vi.advanceTimersByTimeAsync(0);
    expect(writes).toHaveLength(1);
    savePrefs({ ...loadPrefs(), showHit300: false });
    await flushPrefs();
    expect(writes).toHaveLength(2);
  });

  it('shows a failed write for as long as it lasts, keeps the prefs, and writes them again with the next change', async () => {
    const { writes, state } = page(NONE);
    await initPrefs();
    state.fail = true;
    savePrefs({ ...loadPrefs(), showHit300: true });
    await flushPrefs();
    savePrefs({ ...loadPrefs(), skinId: 'builtin:neon' });
    await flushPrefs();
    expect(saveProblem()?.short).toMatch(/^Not saved — /);
    // And for as long as it lasts, the page shows it, with the details.
    expect(saveProblem()?.detail).toMatch(/could not be saved.*disk full/);
    expect(loadPrefs().showHit300).toBe(true);
    state.fail = false;
    writes.length = 0;
    savePrefs({ ...loadPrefs(), keymap: 'resolve' });
    await flushPrefs();
    expect(saveProblem()).toBeNull();
    // The portable half holds all three changes.
    expect(writes).toHaveLength(1);
    expect(writes[0]!.settings).toMatchObject({
      showHit300: true,
      skinId: 'builtin:neon',
      keymap: 'resolve',
    });
    // Shown again by a failure after a success.
    state.fail = true;
    savePrefs({ ...loadPrefs(), keymap: 'premiere' });
    await flushPrefs();
    expect(saveProblem()).not.toBeNull();
  });
});

describe('settings that could not be read', () => {
  it('are not replaced by the defaults: nothing is written, and the page says so until it loads again', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const writes: string[] = [];
    (globalThis as unknown as { window: unknown }).window = {
      ord: {
        invoke: async (channel: string) => {
          writes.push(channel);
          return { ok: false, error: { code: 'INTERNAL', message: 'busy' } };
        },
      },
      addEventListener: () => {},
    };
    expect(await initPrefs()).toHaveLength(1);
    expect(prefsBlocked()).toBe(true);
    // Not changes waiting for a write: nothing of the user's is lost by closing, so it is not
    // among what blocks leaving, switching library or cleaning, but the page shows it.
    expect(saveProblem()).toBeNull();
    expect(shownProblem()?.short).toMatch(/^Settings not loaded/);
    // The first change of a preference writes nothing over the stored settings.
    writes.length = 0;
    savePrefs({ ...loadPrefs(), showHit300: true });
    await flushPrefs();
    expect(writes).toEqual([]);
    expect(saveProblem()).toBeNull();
    expect(shownProblem()).not.toBeNull();
    // A later load that works unblocks and clears it.
    page(NONE);
    await initPrefs();
    expect(prefsBlocked()).toBe(false);
    expect(shownProblem()).toBeNull();
  });

  it('are read by the render window without a change of any file', async () => {
    const calls: unknown[] = [];
    (globalThis as unknown as { window: unknown }).window = {
      ord: {
        invoke: async (channel: string, request: unknown) => {
          calls.push([channel, request]);
          return { ok: true, value: NONE };
        },
      },
      addEventListener: () => {},
    };
    await initPrefs({ peek: true });
    expect(calls).toEqual([['settings.read', { peek: true }]]);
  });
});
