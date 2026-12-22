/**
 * Settings that could not be read are not changes waiting to be written: telling which files
 * nothing uses goes on as ever (the main process reads the settings file on disk itself).
 */
import { describe, expect, it, vi } from 'vitest';
import { removeUnusedAssets } from '../src/project/asset-keep.ts';
import { initPrefs, prefsBlocked } from '../src/prefs/prefs-store.ts';
import { settleSaves } from '../src/project/save-guard.ts';

describe('the files the page keeps while the settings are not loaded', () => {
  it('are told as ever when only the settings could not be read: nothing of the user’s is unwritten', async () => {
    const calls: string[] = [];
    (globalThis as unknown as { window: unknown }).window = {
      ord: {
        invoke: async (channel: string) => {
          calls.push(channel);
          if (channel === 'settings.read') {
            return { ok: false, error: { code: 'INTERNAL', message: 'busy' } };
          }
          if (channel === 'assets.removeUnused') return { ok: true, value: { removed: 2 } };
          if (channel === 'assets.list') return { ok: true, value: [] };
          return { ok: true, value: null };
        },
      },
      addEventListener: () => {},
    };
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await initPrefs();
    expect(prefsBlocked()).toBe(true);
    // The main process still scans the settings file on disk, so the keep needs nothing more.
    expect(await settleSaves()).toBe(true);
    expect(await removeUnusedAssets([])).toMatchObject({ moved: 2, problem: null });
    expect(calls).toContain('assets.removeUnused');
  });
});
