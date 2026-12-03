/**
 * Which built-in or saved layout preset the Layouts tab remembers as the one new projects start from: the one
 * applied (also by Revert), saved to, or saved as; not a layout preset that has no tracks.
 */
import { DEFAULT_PRESET_TRACKS } from '../../../test-support/default-preset-tracks.ts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { builtinSceneLooks, newThumbnailDesign } from '@ord/core';
import type { LayoutPresetParts, StoredLayoutPreset } from '@ord/core';
import { LayoutPresetLibrary } from '../src/layout-presets/layout-preset-library.ts';
import { newLayoutPreset } from '../src/layout-presets/layout-preset-look.ts';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import { forgetLayoutPreset, selectedLayoutPreset } from '../src/prefs/prefs-store.ts';
import { LayoutsTab } from '../src/studio/layout-presets/layouts-tab.ts';
import { loadProject, newState, projectMemory } from './project-fixtures.ts';

// The dialog that asks which tracks to save needs a page: the whole of the look is chosen here.
vi.mock('../src/layout-presets-ui/save-look.ts', () => ({
  chooseLookToSave: async (input: { now: LayoutPresetParts }) => ({
    name: 'Mine',
    parts: input.now,
    files: [],
  }),
}));

const SCENES = builtinSceneLooks();

function layoutPresetOf(id: string, name: string, parts: LayoutPresetParts): StoredLayoutPreset {
  return { id, modifiedAt: 0, layoutPreset: newLayoutPreset(name, parts, '1.0.0', null) };
}

/** A page with a bridge that answers what the tab asks. */
function page(): { saved: unknown[] } {
  const saved: unknown[] = [];
  const answers: Record<string, unknown> = {
    'app.info': { version: '1.0.0' },
    'library.listSkins': [],
    'assets.list': [],
    'layoutPresets.list': [],
    'settings.writePortable': null,
    'settings.writeMachine': null,
  };
  const ord = {
    invoke: async (channel: string, request: unknown) => {
      if (channel === 'layoutPresets.save') {
        saved.push(request);
        return { ok: true, value: layoutPresetOf('7', 'Saved', {}) };
      }
      if (!(channel in answers)) throw new Error(`unexpected call ${channel}`);
      return { ok: true, value: answers[channel] };
    },
    on: () => () => {},
  };
  (globalThis as unknown as { window: unknown }).window = { ord };
  return { saved };
}

afterEach(() => {
  forgetLayoutPreset();
  delete (globalThis as unknown as { window?: unknown }).window;
});

/** The tab's actions, which the buttons of the panel call. */
interface Actions {
  applyBuiltin(id: string, name: string): void;
  applyLayoutPreset(stored: StoredLayoutPreset): Promise<void>;
  saveTo(stored: StoredLayoutPreset): Promise<void>;
}

function tab(): Actions {
  const state = newState(loadProject('replay:1', SCENES, projectMemory()));
  return new LayoutsTab({
    state,
    bins: { isOpen: () => true, setOpen: () => {} },
    layoutPresets: new LayoutPresetLibrary(),
    prefs: () => DEFAULT_PREFS,
    applyPrefs: () => {},
    toast: vi.fn(),
    changed: () => {},
  }) as unknown as Actions;
}

describe('the preset new projects start from', () => {
  it('is the built-in preset applied', () => {
    page();
    tab().applyBuiltin('builtin:showcase', 'Showcase');
    expect(selectedLayoutPreset()).toEqual({ id: 'builtin:showcase', name: 'Showcase' });
  });

  it('is the layout preset applied, which is also what Revert does', async () => {
    page();
    await tab().applyLayoutPreset(layoutPresetOf('7', 'Mine', { tracks: DEFAULT_PRESET_TRACKS }));
    expect(selectedLayoutPreset()).toEqual({ id: 'layoutPreset:7', name: 'Mine' });
  });

  it('is not a layout preset without tracks, whose look no project starts from', async () => {
    page();
    await tab().applyLayoutPreset(
      layoutPresetOf('8', 'Thumbnail', { thumb: newThumbnailDesign() }),
    );
    expect(selectedLayoutPreset()).toBeNull();
  });

  it('is the layout preset the look is saved to', async () => {
    const { saved } = page();
    await tab().saveTo(layoutPresetOf('7', 'Mine', { tracks: DEFAULT_PRESET_TRACKS }));
    expect(saved).toHaveLength(1);
    expect(selectedLayoutPreset()).toEqual({ id: 'layoutPreset:7', name: 'Mine' });
  });

  it('is not changed by a layout preset that could not be saved to', async () => {
    page();
    const failing = tab();
    (globalThis as unknown as { window: { ord: { invoke: unknown } } }).window.ord.invoke = async (
      channel: string,
    ) =>
      channel === 'layoutPresets.save'
        ? { ok: false, error: { code: 'BAD_REQUEST', message: 'no' } }
        : { ok: true, value: [] };
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await failing.saveTo(layoutPresetOf('7', 'Mine', { tracks: DEFAULT_PRESET_TRACKS }));
    expect(selectedLayoutPreset()).toBeNull();
  });
});
