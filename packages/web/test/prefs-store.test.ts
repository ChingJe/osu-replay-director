/** Where each pref is kept, and how the prefs are read at start and written back. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_PREFS, parsePrefs } from '../src/prefs/prefs.ts';
import {
  flushPrefs,
  followsAppliedLayoutPreset,
  forgetLayoutPreset,
  importPortableSettings,
  initPrefs,
  loadPrefs,
  portableSettings,
  prefsBlocked,
  rememberAppliedLayoutPreset,
  rememberLayoutPreset,
  savePrefs,
  selectedLayoutPreset,
  setFollowsAppliedLayoutPreset,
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
      'apiRefreshMs',
      'export',
      'exportNotices',
      'hideWebsiteDataBadge',
      'library',
      'performance',
      'playback',
      'songSelect',
      'studio',
      'tutorials',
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

/**
 * A page whose main process keeps the settings; `fail` makes its writes fail, `failing` those of
 * one channel.
 */
function page(initial: StoredSettings) {
  const writes: Array<{ channel: string; settings: Record<string, unknown> }> = [];
  const state = { fail: false, failing: '' };
  const ord = {
    invoke: async (channel: string, request: { settings: Record<string, unknown> }) => {
      if (channel === 'settings.read') return { ok: true, value: initial };
      writes.push({ channel, settings: request.settings });
      if (state.fail || channel === state.failing) {
        return { ok: false, error: { code: 'NO_SPACE', message: 'disk full' } };
      }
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

  it('writes this computer’s settings although the portable ones cannot be written', async () => {
    const { writes, state } = page(NONE);
    await initPrefs();
    state.failing = 'settings.writePortable';
    savePrefs({
      ...loadPrefs(),
      skinId: 'builtin:neon',
      volume: { master: 1, music: 2, effects: 3, listen: 4 },
    });
    await flushPrefs();
    expect(writes.map((write) => write.channel)).toEqual([
      'settings.writePortable',
      'settings.writeMachine',
    ]);
    expect(saveProblem()?.detail).toMatch(/could not be saved.*disk full/);
    // Only the half that was not written is tried again.
    state.failing = '';
    writes.length = 0;
    await flushPrefs();
    expect(writes.map((write) => write.channel)).toEqual(['settings.writePortable']);
    expect(saveProblem()).toBeNull();
  });

  it('writes back the settings a released version stored in the form it stored them', async () => {
    const portable = {
      skinId: 'builtin:neon',
      showHit300: true,
      selectedLayoutPreset: { id: 'layoutPreset:7', name: 'Mine' },
    };
    const volume = { master: 10, music: 20, effects: 30, listen: 40 };
    const { writes } = page({ portable, machine: { volume }, notices: [] });
    await initPrefs();
    expect(loadPrefs()).toMatchObject({ skinId: 'builtin:neon', showHit300: true, volume });
    expect(followsAppliedLayoutPreset()).toBe(true);
    await flushPrefs();
    expect(writes).toEqual([]);
    savePrefs({
      ...loadPrefs(),
      keymap: 'resolve',
      volume: { ...volume, master: 11 },
    });
    await flushPrefs();
    expect(writes).toEqual([
      { channel: 'settings.writePortable', settings: { ...portable, keymap: 'resolve' } },
      { channel: 'settings.writeMachine', settings: { volume: { ...volume, master: 11 } } },
    ]);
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

describe('frames in flight to ffmpeg, which released versions kept as a setting', () => {
  const released = { ffmpegFramesInFlight: 8, ffmpegThreads: 4 };

  it('are read without a problem from this computer’s file, not used, and not written back', async () => {
    const { writes } = page({ portable: null, machine: { performance: released }, notices: [] });
    expect(await initPrefs()).toEqual([]);
    expect(saveProblem()).toBeNull();
    expect(loadPrefs().performance).not.toHaveProperty('ffmpegFramesInFlight');
    expect(loadPrefs().performance.ffmpegThreads).toBe(4);
    savePrefs({ ...loadPrefs(), volume: { ...DEFAULT_PREFS.volume, master: 11 } });
    await flushPrefs();
    expect(writes).toEqual([
      {
        channel: 'settings.writeMachine',
        settings: { performance: { ffmpegThreads: 4 }, volume: { master: 11 } },
      },
    ]);
  });

  it('are taken from no imported settings file, and go into no exported one', async () => {
    page(NONE);
    await initPrefs();
    const imported = importPortableSettings({
      skinId: 'builtin:neon',
      performance: released,
    });
    expect(imported.skinId).toBe('builtin:neon');
    expect(imported.performance).toEqual(DEFAULT_PREFS.performance);
    expect(imported.performance).not.toHaveProperty('ffmpegFramesInFlight');
    savePrefs(imported);
    expect(JSON.stringify(portableSettings())).not.toContain('ffmpegFramesInFlight');
  });
});

describe('settings that could not be read', () => {
  it('are not replaced by the defaults: nothing is written, and the page says so until it loads again', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const NEWER =
      'The settings file was made by a newer version of osu-replay-director. Update the app to open it.';
    const writes: string[] = [];
    (globalThis as unknown as { window: unknown }).window = {
      ord: {
        invoke: async (channel: string) => {
          writes.push(channel);
          return { ok: false, error: { code: 'INVALID_ARCHIVE', message: NEWER } };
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
    expect(shownProblem()?.detail).toMatch(
      /^The settings file was made by a newer version of osu-replay-director\. .* The defaults are used, and nothing is written/,
    );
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

/** What a settings file of v0.1.0 held of the layout preset new projects start from: a key, and no switch. */
const OLD_FILE: StoredSettings = {
  portable: {
    skinId: 'builtin:neon',
    selectedLayoutPreset: { id: 'layoutPreset:7', name: 'Mine' },
  },
  machine: null,
  notices: [],
};

describe('the switch that follows an applied layout preset', () => {
  it('is on when the settings file has no value for it (a file of v0.1.0 has none)', async () => {
    page(OLD_FILE);
    await initPrefs();
    expect(followsAppliedLayoutPreset()).toBe(true);
  });

  it('is on when the value stored is not a boolean, and off only when it is false', async () => {
    for (const value of ['false', 0, null, 'no', {}]) {
      page({ portable: { followAppliedLayoutPreset: value }, machine: null, notices: [] });
      await initPrefs();
      expect(followsAppliedLayoutPreset(), String(value)).toBe(true);
    }
    page({ portable: { followAppliedLayoutPreset: false }, machine: null, notices: [] });
    await initPrefs();
    expect(followsAppliedLayoutPreset()).toBe(false);
  });

  it('leaves the layout preset stored in a file without the switch as the one new projects start from', async () => {
    page(OLD_FILE);
    await initPrefs();
    expect(selectedLayoutPreset()).toEqual({ id: 'layoutPreset:7', name: 'Mine' });
  });

  it('writes nothing, and the same settings, for a file read and left as it was', async () => {
    const { writes } = page(OLD_FILE);
    await initPrefs();
    await flushPrefs();
    expect(writes).toEqual([]);
    expect(portableSettings()).toEqual(OLD_FILE.portable);
  });

  it('is not among the portable settings while it is on', async () => {
    const { writes } = page(NONE);
    await initPrefs();
    rememberLayoutPreset({ id: 'builtin:showcase', name: 'Showcase' });
    setFollowsAppliedLayoutPreset(false);
    setFollowsAppliedLayoutPreset(true);
    await flushPrefs();
    expect(portableSettings()).not.toHaveProperty('followAppliedLayoutPreset');
    expect(writes).toHaveLength(1);
    expect(writes[0]!.settings).not.toHaveProperty('followAppliedLayoutPreset');
  });

  it('is among the portable settings as false while it is off, and an import of them turns it off', async () => {
    const { writes } = page(NONE);
    await initPrefs();
    setFollowsAppliedLayoutPreset(false);
    await flushPrefs();
    expect(writes).toHaveLength(1);
    expect(writes[0]).toMatchObject({
      channel: 'settings.writePortable',
      settings: { followAppliedLayoutPreset: false },
    });
    const exported = portableSettings();
    // Into settings that are the defaults, the switch is off.
    await initPrefs();
    expect(followsAppliedLayoutPreset()).toBe(true);
    importPortableSettings(exported);
    expect(followsAppliedLayoutPreset()).toBe(false);
    // And a file without it turns it on again, as it replaces the portable half.
    importPortableSettings({});
    expect(followsAppliedLayoutPreset()).toBe(true);
  });

  it('decides whether an applied layout preset becomes the one new projects start from', async () => {
    page(NONE);
    await initPrefs();
    rememberAppliedLayoutPreset({ id: 'builtin:showcase', name: 'Showcase' });
    expect(selectedLayoutPreset()).toEqual({ id: 'builtin:showcase', name: 'Showcase' });
    setFollowsAppliedLayoutPreset(false);
    rememberAppliedLayoutPreset({ id: 'builtin:no-hud', name: 'No HUD' });
    expect(selectedLayoutPreset()).toEqual({ id: 'builtin:showcase', name: 'Showcase' });
    // The list in the settings chooses whatever the switch says.
    rememberLayoutPreset({ id: 'builtin:no-hud', name: 'No HUD' });
    expect(selectedLayoutPreset()).toEqual({ id: 'builtin:no-hud', name: 'No HUD' });
  });
});

describe('the layout preset new vertical versions start from', () => {
  const TALL = { id: 'layoutPreset:8', name: 'Tall sample' };
  const vertical = () => selectedLayoutPreset('vertical');

  it('is none for a settings file without it, whose other choice and text stay', async () => {
    const { writes } = page(OLD_FILE);
    await initPrefs();
    expect(vertical()).toBeNull();
    expect(selectedLayoutPreset()).toEqual({ id: 'layoutPreset:7', name: 'Mine' });
    await flushPrefs();
    expect(writes).toEqual([]);
  });

  it('is kept beside the other one, which it never changes', async () => {
    const { writes } = page(OLD_FILE);
    await initPrefs();
    rememberLayoutPreset(TALL, 'vertical');
    await flushPrefs();
    expect(writes).toEqual([
      {
        channel: 'settings.writePortable',
        settings: { ...OLD_FILE.portable, selectedVerticalLayoutPreset: TALL },
      },
    ]);
    page({ portable: writes[0]!.settings as never, machine: null, notices: [] });
    await initPrefs();
    expect([selectedLayoutPreset()?.name, vertical()]).toEqual(['Mine', TALL]);
    forgetLayoutPreset();
    expect(vertical()).toEqual(TALL);
    forgetLayoutPreset('vertical');
    expect(portableSettings()).toEqual({ skinId: 'builtin:neon' });
  });

  it('goes with an export, and an import without it takes it away', async () => {
    page(NONE);
    await initPrefs();
    rememberLayoutPreset(TALL, 'vertical');
    const exported = portableSettings();
    importPortableSettings({});
    expect(vertical()).toBeNull();
    importPortableSettings(exported);
    expect(vertical()).toEqual(TALL);
  });

  it('counts as not stored when nobody can read it, and leaves the rest', async () => {
    for (const value of [
      5,
      'x',
      null,
      [],
      { id: 3, name: 'x' },
      { id: '', name: 'x' },
      { id: 'a' },
    ]) {
      const portable = { ...OLD_FILE.portable, selectedVerticalLayoutPreset: value };
      page({ portable, machine: null, notices: [] });
      await initPrefs();
      expect(vertical(), JSON.stringify(value)).toBeNull();
      expect(selectedLayoutPreset()?.name).toBe('Mine');
      expect(loadPrefs().skinId).toBe('builtin:neon');
    }
  });

  it('is a value the settings themselves do not know, as in a version without it', () => {
    const portable = { ...OLD_FILE.portable, selectedVerticalLayoutPreset: TALL };
    expect(parsePrefs(joinPrefs(portable, null))).toEqual(
      parsePrefs(joinPrefs(OLD_FILE.portable, null)),
    );
  });
});

describe('the layout preset new comparisons start from', () => {
  const PAIR = { id: 'builtin:riso-of-two', name: 'Riso' };
  const comparison = () => selectedLayoutPreset('comparison');

  it('is none for a settings file without it, which is not written again', async () => {
    const { writes } = page(OLD_FILE);
    await initPrefs();
    expect(comparison()).toBeNull();
    await flushPrefs();
    expect(writes).toEqual([]);
    expect(portableSettings()).toEqual(OLD_FILE.portable);
  });

  it('is kept under a key of its own, beside the others, and goes with an export', async () => {
    const { writes } = page(OLD_FILE);
    await initPrefs();
    rememberLayoutPreset(PAIR, 'comparison');
    await flushPrefs();
    expect(writes).toEqual([
      {
        channel: 'settings.writePortable',
        settings: { ...OLD_FILE.portable, selectedComparisonLayoutPreset: PAIR },
      },
    ]);
    page({ portable: writes[0]!.settings as never, machine: null, notices: [] });
    await initPrefs();
    expect([selectedLayoutPreset()?.name, selectedLayoutPreset('vertical'), comparison()]).toEqual([
      'Mine',
      null,
      PAIR,
    ]);
    const exported = portableSettings();
    importPortableSettings({});
    expect(comparison()).toBeNull();
    importPortableSettings(exported);
    expect(comparison()).toEqual(PAIR);
    forgetLayoutPreset('comparison');
    expect(portableSettings()).toEqual(OLD_FILE.portable);
  });
});
