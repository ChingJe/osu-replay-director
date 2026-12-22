/**
 * Deleting a layout preset from the Layouts tab: the files only it used are offered for removal
 * once it is gone (and only those), nothing is asked when it freed none or when they could not be
 * checked, and a failure is told as what it was.
 */
import { DEFAULT_PRESET_TRACKS } from '../../../test-support/default-preset-tracks.ts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { builtinSceneLooks } from '@ord/core';
import type { StoredLayoutPreset } from '@ord/core';
import { LayoutPresetLibrary } from '../src/layout-presets/layout-preset-library.ts';
import { newLayoutPreset } from '../src/layout-presets/layout-preset-look.ts';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import { LayoutsTab } from '../src/studio/layout-presets/layouts-tab.ts';
import { loadProject, newState, projectMemory } from './project-fixtures.ts';

const asks = vi.hoisted(() => ({
  deleteLayout: vi.fn<(name: string) => Promise<boolean>>(),
  unused: vi.fn<(files: { sha256: string }[]) => Promise<boolean>>(),
}));

vi.mock('../src/layout-presets-ui/layout-preset-dialogs.ts', async (original) => ({
  ...(await original<object>()),
  confirmLayoutPresetDelete: asks.deleteLayout,
}));
vi.mock('../src/studio/media-library/confirm.ts', () => ({
  confirmUnused: asks.unused,
}));

const SCENES = builtinSceneLooks();
const unused = (...names: string[]) => ({
  files: names.map((sha256) => ({ sha256, name: sha256, bytes: 1, linked: false })),
  kept: [],
});

/** What the main process does with the calls of the delete, in the order they come. */
interface Script {
  /** The answers of `assets.unused`, one for each call; an Error is thrown. */
  unusedAnswers: (ReturnType<typeof unused> | Error)[];
  deleteFails?: boolean;
  stays?: { sha256: string; inUse: boolean }[];
  used?: string[];
  removed: string[][];
  calls: string[];
}

function page(script: Script): void {
  const ord = {
    invoke: async (channel: string, request: { only?: string[] | null }) => {
      script.calls.push(channel);
      const fail = (message: string) => ({ ok: false, error: { code: 'BAD_REQUEST', message } });
      if (channel === 'assets.unused') {
        const answer = script.unusedAnswers.shift();
        if (answer === undefined || answer instanceof Error) {
          return fail(answer?.message ?? 'no answer');
        }
        return { ok: true, value: answer };
      }
      if (channel === 'assets.removeUnused') {
        script.removed.push(request.only ?? []);
        const failed = script.stays ?? [];
        const kept = (script.used ?? []).map((sha256) => ({ sha256, reason: 'used' }));
        const removed = request.only!.length - failed.length - kept.length;
        return { ok: true, value: { removed, failed, kept } };
      }
      if (channel === 'layoutPresets.delete') {
        return script.deleteFails
          ? fail('The layout preset cannot be deleted.')
          : { ok: true, value: null };
      }
      if (channel === 'settings.writePortable' || channel === 'settings.writeMachine') {
        return { ok: true, value: null };
      }
      return { ok: true, value: [] };
    },
    on: () => () => {},
  };
  (globalThis as unknown as { window: unknown }).window = { ord, addEventListener: () => {} };
}

const stored: StoredLayoutPreset = {
  id: '7',
  modifiedAt: 0,
  layoutPreset: newLayoutPreset('Mine', { tracks: DEFAULT_PRESET_TRACKS }, '1.0.0', null),
};

function setup(script: Partial<Script>, refresh?: () => Promise<void>) {
  const full: Script = { unusedAnswers: [], removed: [], calls: [], ...script };
  page(full);
  const toast = vi.fn();
  const layoutPresets = new LayoutPresetLibrary();
  if (refresh !== undefined) layoutPresets.refresh = refresh;
  const tab = new LayoutsTab({
    state: newState(loadProject('replay:1', SCENES, projectMemory())),
    bins: { isOpen: () => true, setOpen: () => {} },
    skinPictures: () => Promise.reject(new Error('no skins in this test')),
    statusChanged: () => {},
    layoutPresets,
    prefs: () => DEFAULT_PREFS,
    applyPrefs: () => {},
    toast,
    changed: () => {},
  }) as unknown as { remove(stored: StoredLayoutPreset): Promise<void> };
  return { tab, toast, script: full };
}

const messages = (toast: ReturnType<typeof vi.fn>): string[] =>
  toast.mock.calls.map((call) => String(call[0]));

beforeEach(() => {
  asks.deleteLayout.mockReset().mockResolvedValue(true);
  asks.unused.mockReset().mockResolvedValue(true);
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
  delete (globalThis as unknown as { window?: unknown }).window;
});

describe('deleting a layout preset', () => {
  it('asks nothing, and deletes nothing, when the user backs out', async () => {
    const { tab, script } = setup({});
    asks.deleteLayout.mockResolvedValue(false);
    await tab.remove(stored);
    expect(script.calls).not.toContain('layoutPresets.delete');
    expect(asks.unused).not.toHaveBeenCalled();
  });

  it('offers only the files the delete freed, and removes just those the user confirmed', async () => {
    const { tab, toast, script } = setup({
      unusedAnswers: [unused('a'), unused('a', 'b')],
    });
    await tab.remove(stored);
    expect(messages(toast)).toEqual(['Deleted Mine']);
    expect(asks.unused).toHaveBeenCalledTimes(1);
    expect(asks.unused.mock.calls[0]![0]!.map((file) => file.sha256)).toEqual(['b']);
    expect(script.removed).toEqual([['b']]);
  });

  it('says how many could not go to the trash, with why the first did not', async () => {
    const { tab, toast } = setup({
      unusedAnswers: [unused(), unused('b', 'c', 'd')],
      stays: [
        { sha256: 'c', inUse: false },
        { sha256: 'd', inUse: true },
      ],
    });
    await tab.remove(stored);
    expect(messages(toast)).toEqual([
      'Deleted Mine',
      'Moved 1 unused file to the trash. 2 files could not be moved. The first: Could not move “c” to the trash. It is kept.',
    ]);
    expect(toast.mock.calls[1]![1]).toBe('error');
  });

  it('says that a file something came to use stays', async () => {
    const { tab, toast } = setup({ unusedAnswers: [unused(), unused('b', 'c')], used: ['c'] });
    await tab.remove(stored);
    expect(toast.mock.calls.slice(1)).toEqual([
      ['Moved 1 unused file to the trash · 1 file is in use now and stays'],
    ]);
  });

  it('opens no dialog when the delete freed no file', async () => {
    const { tab, toast, script } = setup({ unusedAnswers: [unused('a'), unused('a')] });
    await tab.remove(stored);
    expect(asks.unused).not.toHaveBeenCalled();
    expect(script.removed).toEqual([]);
    expect(messages(toast)).toEqual(['Deleted Mine']);
  });

  it('removes nothing when the user declines the offer', async () => {
    asks.unused.mockResolvedValue(false);
    const { tab, script } = setup({ unusedAnswers: [unused(), unused('b')] });
    await tab.remove(stored);
    expect(asks.unused).toHaveBeenCalledTimes(1);
    expect(script.removed).toEqual([]);
  });

  it('makes no offer when the files could not be checked before, but still deletes', async () => {
    const { tab, toast, script } = setup({ unusedAnswers: [new Error('not saved'), unused('b')] });
    await tab.remove(stored);
    expect(script.calls).toContain('layoutPresets.delete');
    expect(asks.unused).not.toHaveBeenCalled();
    expect(messages(toast)).toEqual(['Deleted Mine']);
  });

  it('tells a failed delete as one, and offers no files', async () => {
    const { tab, toast } = setup({ unusedAnswers: [unused('a')], deleteFails: true });
    await tab.remove(stored);
    expect(messages(toast)).toEqual(['The layout preset cannot be deleted.']);
    expect(toast.mock.calls[0]![1]).toBe('error');
    expect(asks.unused).not.toHaveBeenCalled();
  });

  it('tells a check that failed afterwards as a delete that went through', async () => {
    const { tab, toast } = setup({ unusedAnswers: [unused('a'), new Error('disk full')] });
    await tab.remove(stored);
    const [done, trouble] = messages(toast);
    expect(done).toBe('Deleted Mine');
    expect(trouble).toBe('Mine was deleted, but its files could not be checked: disk full');
    expect(asks.unused).not.toHaveBeenCalled();
  });

  it('does not read a list that could not be refreshed as a failed delete, and goes on to the files', async () => {
    const { tab, toast, script } = setup({ unusedAnswers: [unused(), unused('b')] }, async () => {
      throw new Error('list unreadable');
    });
    await tab.remove(stored);
    const told = messages(toast);
    expect(told[0]).toBe('Deleted Mine');
    expect(told[1]).toContain('The list of layout presets could not be updated');
    expect(told.join('\n')).not.toMatch(/could not be deleted|failed/i);
    expect(script.removed).toEqual([['b']]);
  });
});
