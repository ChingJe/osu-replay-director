/**
 * What the Layouts tab does to the project after something it waited for (the list of the skins, an
 * import, a layout preset being saved): to the version it was asked in and no other, and not in
 * the middle of a drag.
 */
import { DEFAULT_PRESET_TRACKS } from '../../../test-support/default-preset-tracks.ts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { builtinSceneLooks } from '@ord/core';
import type { StoredLayoutPreset } from '@ord/core';
import { quietFor } from '../../../test-support/timing.ts';
import type { ImportChoice } from '../src/layout-presets-ui/import-dialog.ts';
import { LayoutPresetLibrary } from '../src/layout-presets/layout-preset-library.ts';
import { newLayoutPreset } from '../src/layout-presets/layout-preset-look.ts';
import type { StudioState } from '../src/project/studio-state.ts';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import { LayoutsTab } from '../src/studio/layout-presets/layouts-tab.ts';
import { loadProject, newState, projectMemory } from './project-fixtures.ts';

const asks = vi.hoisted(() => ({
  apply: vi.fn<(stored: StoredLayoutPreset, run: (parts: string[]) => void) => void>(),
}));
vi.mock('../src/layout-presets-ui/layout-preset-dialogs.ts', async (original) => ({
  ...(await original<object>()),
  openApplyDialog: asks.apply,
}));

const MINE: StoredLayoutPreset = {
  id: '7',
  modifiedAt: 0,
  layoutPreset: newLayoutPreset('Mine', { tracks: DEFAULT_PRESET_TRACKS }, '1.0.0', null),
};
const project = () => loadProject('replay:1', builtinSceneLooks(), projectMemory());

interface Actions {
  applyBuiltin(id: string, name: string): void;
  applyLayoutPreset(stored: StoredLayoutPreset): Promise<void>;
  applyDialog(stored: StoredLayoutPreset): void;
  saveTo(stored: StoredLayoutPreset): Promise<void>;
  saveAsNew(): Promise<void>;
  runImport(token: string, sha256: string, choice: ImportChoice): Promise<void>;
}

/** The tab over a project; `meanwhile` runs at the first question to the main process after `begin`. */
function setUp(meanwhile: (state: StudioState) => void, storing = true) {
  const state = newState(project());
  let begun = false;
  const ord = {
    invoke: async (channel: string) => {
      if (begun) {
        begun = false;
        meanwhile(state);
      }
      if (channel === 'layoutPresets.import') {
        return {
          ok: true,
          value: { layoutPreset: MINE.layoutPreset, stored: storing ? MINE : null },
        };
      }
      return { ok: true, value: channel === 'layoutPresets.save' ? MINE : [] };
    },
    on: () => () => {},
  };
  (globalThis as unknown as { window: unknown }).window = { ord, addEventListener: () => {} };
  const toast = vi.fn();
  const library = new LayoutPresetLibrary();
  library.refresh = async () => {};
  const tab = new LayoutsTab({
    state,
    bins: { isOpen: () => true, setOpen: () => {} },
    layoutPresets: library,
    prefs: () => DEFAULT_PREFS,
    applyPrefs: () => {},
    toast,
    changed: () => {},
  }) as unknown as Actions;
  return { state, tab, toast, begin: () => (begun = true) };
}

const CHOICE = { parts: ['tracks'], name: 'Mine', stylePacks: [], apply: true } as never;
const WAYS: Record<string, (tab: Actions) => Promise<void> | void> = {
  'a click on its row': (tab) => tab.applyLayoutPreset(MINE),
  'the dialog for some of its parts': (tab) => {
    tab.applyDialog(MINE);
    asks.apply.mock.calls[0]![1](['tracks']);
  },
  'an import': (tab) => tab.runImport('t', 'a'.repeat(64), CHOICE),
};

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  asks.apply.mockReset();
});
afterEach(() => {
  vi.restoreAllMocks();
  delete (globalThis as unknown as { window?: unknown }).window;
});

describe('a layout preset applied by', () => {
  it.each(Object.entries(WAYS))(
    '%s changes nothing of another version opened meanwhile, and says so',
    async (name, way) => {
      const other = project();
      const what = name === 'an import' ? 'imported but not applied' : 'not applied';
      const { state, tab, toast, begin } = setUp((now) => now.reset(other));
      begin();
      await way(tab);
      await vi.waitFor(() =>
        expect(toast.mock.calls).toEqual([
          [`Mine was ${what}: another version was opened.`, 'warning'],
        ]),
      );
      expect(state.committed).toBe(other);
    },
  );

  it.each(Object.entries(WAYS))('%s waits for the drag in progress', async (_name, way) => {
    const { state, tab, begin } = setUp((now) =>
      now.preview({ skipIntro: !now.project.skipIntro }),
    );
    begin();
    void way(tab);
    await quietFor(250);
    expect(state.dragging).toBe(true);
    expect(state.undoLabel).toBeNull();
    state.cancel();
    await vi.waitFor(() => expect(state.undoLabel).toMatch(/^Apply .*Mine$/));
  });

  it('an import that is not kept changes nothing of another version either', async () => {
    const other = project();
    const { state, tab, toast, begin } = setUp((now) => now.reset(other), false);
    begin();
    await tab.runImport('t', 'a'.repeat(64), CHOICE);
    expect(toast).toHaveBeenCalledWith(expect.stringMatching(/not applied/), 'warning');
    expect(state.committed).toBe(other);
  });
});

describe('a layout preset saved to', () => {
  it('is not given to another version opened meanwhile', async () => {
    const other = project();
    const { state, tab, toast, begin } = setUp((now) => now.reset(other));
    // The look saved has other cards than the version opened.
    tab.applyBuiltin('builtin:showcase', 'Showcase');
    expect(state.committed.scenes).not.toEqual(other.scenes);
    const { tracks, scenes } = { tracks: DEFAULT_PRESET_TRACKS, scenes: other.scenes };
    begin();
    await tab.saveTo({
      ...MINE,
      layoutPreset: newLayoutPreset('Mine', { tracks, scenes }, '1.0.0', null),
    });
    expect(toast).toHaveBeenCalledWith('Saved to Mine', 'success');
    expect(state.committed).toBe(other);
  });

  it.each([
    ['in place of it', (tab: Actions) => tab.saveTo(MINE)],
    ['as a new one', (tab: Actions) => tab.saveAsNew()],
  ])('is not made of another version opened before the look was read (%s)', async (_name, save) => {
    const { state, tab, toast } = setUp(() => {});
    const invoke = vi.spyOn(window.ord!, 'invoke');
    // The list of the skins is still being read.
    const saved = save(tab);
    state.reset(project());
    await saved;
    expect(toast.mock.calls).toEqual([
      ['Nothing was saved: another version was opened.', 'warning'],
    ]);
    expect(invoke).not.toHaveBeenCalled();
  });
});
