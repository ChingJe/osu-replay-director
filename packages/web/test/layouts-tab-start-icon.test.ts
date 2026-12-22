/**
 * The mark on the row of the layout preset that new projects start from, in the Layouts tab: one
 * icon on one row (a built-in or the user's), none for the default look or a layout preset that is
 * gone, after the "Modified" tag; it moves when the start changes (applying with the switch on,
 * the settings' list), and saving or reverting never moves it.
 */
import { DEFAULT_PRESET_TRACKS } from '../../../test-support/default-preset-tracks.ts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { builtinSceneLooks } from '@ord/core';
import type { StoredLayoutPreset } from '@ord/core';
import type { ElementClip } from '@ord/core/edit';
import { LayoutPresetLibrary } from '../src/layout-presets/layout-preset-library.ts';
import { newLayoutPreset } from '../src/layout-presets/layout-preset-look.ts';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import {
  forgetLayoutPreset,
  importPortableSettings,
  initPrefs,
  rememberLayoutPreset,
  setFollowsAppliedLayoutPreset,
} from '../src/prefs/prefs-store.ts';
import { LayoutsTab } from '../src/studio/layout-presets/layouts-tab.ts';
import { allOf, installFakeDom } from './fake-dom.ts';
import type { FakeElement } from './fake-dom.ts';
import { loadProject, newState, projectMemory } from './project-fixtures.ts';

const asks = vi.hoisted(() => ({
  apply: vi.fn<(stored: StoredLayoutPreset, run: (parts: string[]) => void) => void>(),
}));
vi.mock('../src/layout-presets-ui/layout-preset-dialogs.ts', async (original) => ({
  ...(await original<object>()),
  openApplyDialog: asks.apply,
}));
vi.mock('../src/layout-presets-ui/save-look.ts', () => ({
  chooseLookToSave: async (input: { now: unknown }) => ({
    name: 'Brand new',
    parts: input.now,
    files: [],
  }),
}));

const TIP = 'New projects start from this layout preset. Change it in Settings › Playback.';
const SCENES = builtinSceneLooks();

const mine = (id: string, name: string): StoredLayoutPreset => ({
  id,
  modifiedAt: 0,
  layoutPreset: newLayoutPreset(name, { tracks: DEFAULT_PRESET_TRACKS }, '1.0.0', null),
});

function page(): void {
  const ord = {
    invoke: async (channel: string, request: { id?: string | null }) => {
      if (channel === 'layoutPresets.save') {
        return { ok: true, value: mine(request.id ?? '9', 'Saved') };
      }
      if (channel === 'app.info') return { ok: true, value: { version: '1.0.0' } };
      return { ok: true, value: [] };
    },
    on: () => () => {},
  };
  (globalThis as unknown as { window: unknown }).window = { ord, addEventListener: () => {} };
}

interface Actions {
  render(): FakeElement[];
  applyBuiltin(id: string, name: string): void;
  applyLayoutPreset(stored: StoredLayoutPreset): Promise<void>;
  applyDialog(stored: StoredLayoutPreset): void;
  revertBuiltin(id: string, name: string): void;
  revertLayoutPreset(stored: StoredLayoutPreset): Promise<void>;
  saveTo(stored: StoredLayoutPreset): Promise<void>;
  saveAsNew(): Promise<void>;
}

function tab(presets: StoredLayoutPreset[] = [mine('7', 'Mine A'), mine('8', 'Mine B')]) {
  const library = new LayoutPresetLibrary();
  library.layoutPresets = presets;
  library.refresh = async () => {};
  const changed = vi.fn();
  const state = newState(loadProject('replay:1', SCENES, projectMemory()));
  const actions = new LayoutsTab({
    state,
    bins: { isOpen: () => true, setOpen: () => {} },
    skinPictures: () => Promise.reject(new Error('no skins in this test')),
    statusChanged: () => {},
    layoutPresets: library,
    prefs: () => DEFAULT_PREFS,
    applyPrefs: () => {},
    toast: () => {},
    changed,
  }) as unknown as Actions & { dispose(): void };
  return { actions, changed, state, library };
}

/** The `data-layout-preset` of every row that has the mark, in the order of the list. */
function marked(actions: Actions): string[] {
  const rows = actions.render().flatMap((node) => allOf(node, '[data-layout-preset]'));
  return rows
    .filter((row) => allOf(row, '.studio-layout-preset__start').length > 0)
    .map((row) => row.getAttribute('data-layout-preset')!);
}

beforeEach(() => {
  installFakeDom();
  page();
  setFollowsAppliedLayoutPreset(true);
  asks.apply.mockReset();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  forgetLayoutPreset();
  setFollowsAppliedLayoutPreset(true);
  delete (globalThis as unknown as { window?: unknown }).window;
});

describe('the mark on the row new projects start from', () => {
  it('is on the one built-in row chosen, with the tip and the label', () => {
    rememberLayoutPreset({ id: 'builtin:showcase', name: 'Showcase' });
    const { actions } = tab();
    expect(marked(actions)).toEqual(['builtin:showcase']);
    const mark = actions
      .render()
      .flatMap((node) => allOf(node, '.studio-layout-preset__start'))[0]!;
    expect(mark.getAttribute('data-tip')).toBe(TIP);
    expect(mark.getAttribute('aria-label')).toBe(TIP);
    expect(mark.getAttribute('role')).toBe('img');
    expect(allOf(mark, '[data-icon="file-plus"]')).toHaveLength(1);
  });

  it('is on the one row of the user chosen', () => {
    rememberLayoutPreset({ id: 'layoutPreset:8', name: 'Mine B' });
    expect(marked(tab().actions)).toEqual(['layoutPreset:8']);
  });

  it('is on no row for the default look', () => {
    forgetLayoutPreset();
    expect(marked(tab().actions)).toEqual([]);
  });

  it('is on no row when the one chosen was deleted or cannot be read', () => {
    rememberLayoutPreset({ id: 'layoutPreset:99', name: 'Gone' });
    const { actions, library } = tab();
    expect(marked(actions)).toEqual([]);
    // Deleting the one that has the mark leaves the list without any.
    rememberLayoutPreset({ id: 'layoutPreset:7', name: 'Mine A' });
    expect(marked(actions)).toEqual(['layoutPreset:7']);
    library.layoutPresets = library.layoutPresets.filter((entry) => entry.id !== '7');
    expect(marked(actions)).toEqual([]);
  });

  it('is after the Modified tag, inside the name', () => {
    rememberLayoutPreset({ id: 'layoutPreset:7', name: 'Mine A' });
    const { actions, state } = tab();
    state.commit({ layoutPresetId: 'layoutPreset:7' }, 'start');
    const timeline = structuredClone(state.project.timeline);
    const moved = timeline.video
      .flatMap((track) => track.clips)
      .find(
        (clip): clip is ElementClip => clip.kind === 'element' && clip.transform.rect !== null,
      )!;
    moved.transform.rect = { ...moved.transform.rect!, x: moved.transform.rect!.x + 40 };
    state.commit({ timeline }, 'edit');
    const name = actions
      .render()
      .flatMap((node) =>
        allOf(node, '[data-layout-preset="layoutPreset:7"] .studio-layout-preset__name'),
      )[0]!;
    expect(name.children.map((child) => child.className)).toEqual([
      'studio-modified-badge',
      'studio-layout-preset__start',
    ]);
  });

  it('moves to the row applied while the switch is on, and stays while it is off', async () => {
    rememberLayoutPreset({ id: 'layoutPreset:7', name: 'Mine A' });
    const { actions } = tab();
    await actions.applyLayoutPreset(mine('8', 'Mine B'));
    expect(marked(actions)).toEqual(['layoutPreset:8']);
    actions.applyBuiltin('builtin:showcase', 'Showcase');
    expect(marked(actions)).toEqual(['builtin:showcase']);
    setFollowsAppliedLayoutPreset(false);
    await actions.applyLayoutPreset(mine('7', 'Mine A'));
    actions.applyBuiltin('builtin:no-hud', 'No HUD');
    expect(marked(actions)).toEqual(['builtin:showcase']);
  });

  it('is drawn again when the start changes (applying, or the list in the settings)', async () => {
    const { actions, changed } = tab();
    changed.mockClear();
    rememberLayoutPreset({ id: 'builtin:no-hud', name: 'No HUD' });
    expect(changed).toHaveBeenCalledTimes(1);
    expect(marked(actions)).toEqual(['builtin:no-hud']);
    forgetLayoutPreset();
    expect(changed).toHaveBeenCalledTimes(2);
    expect(marked(actions)).toEqual([]);
    actions.applyBuiltin('builtin:showcase', 'Showcase');
    // The apply commits the project (a redraw) and then changes the start (one more).
    expect(changed.mock.calls.length).toBeGreaterThanOrEqual(3);
    expect(marked(actions)).toEqual(['builtin:showcase']);
  });

  it('moves when settings are imported or read', async () => {
    const { actions, changed } = tab();
    changed.mockClear();
    importPortableSettings({ selectedLayoutPreset: { id: 'layoutPreset:8', name: 'Mine B' } });
    expect(changed).toHaveBeenCalledTimes(1);
    expect(marked(actions)).toEqual(['layoutPreset:8']);
    importPortableSettings({});
    expect(marked(actions)).toEqual([]);
    (globalThis as unknown as { window: { ord: { invoke: unknown } } }).window.ord.invoke =
      async () => ({
        ok: true,
        value: {
          portable: { selectedLayoutPreset: { id: 'layoutPreset:7', name: 'Mine A' } },
          machine: {},
          notices: [],
        },
      });
    changed.mockClear();
    await initPrefs({ peek: true });
    expect(changed).toHaveBeenCalled();
    expect(marked(actions)).toEqual(['layoutPreset:7']);
  });

  it('moves with Apply… when every part is ticked while the switch is on, and stays when it is off', async () => {
    const target = mine('8', 'Mine B');
    rememberLayoutPreset({ id: 'layoutPreset:7', name: 'Mine A' });
    const { actions, state } = tab();
    asks.apply.mockImplementation((entry, run) => run(Object.keys(entry.layoutPreset.parts)));
    setFollowsAppliedLayoutPreset(false);
    actions.applyDialog(target);
    // The project is made with it (the apply ran); the start did not move.
    await vi.waitFor(() => expect(state.project.layoutPresetId).toBe('layoutPreset:8'));
    expect(marked(actions)).toEqual(['layoutPreset:7']);
    setFollowsAppliedLayoutPreset(true);
    actions.applyDialog(mine('7', 'Mine A'));
    await vi.waitFor(() => expect(state.project.layoutPresetId).toBe('layoutPreset:7'));
    actions.applyDialog(target);
    await vi.waitFor(() => expect(marked(actions)).toEqual(['layoutPreset:8']));
  });

  it('stops listening once the tab is disposed', () => {
    const { actions, changed } = tab();
    (actions as unknown as { dispose(): void }).dispose();
    changed.mockClear();
    rememberLayoutPreset({ id: 'builtin:no-hud', name: 'No HUD' });
    expect(changed).not.toHaveBeenCalled();
  });

  const START = { id: 'layoutPreset:8', name: 'Mine B' };
  const STAYING: Readonly<Record<string, (actions: Actions) => Promise<void> | void>> = {
    'Save to layout preset': (actions) => actions.saveTo(mine('7', 'Mine A')),
    'Save current as layout preset…': (actions) => actions.saveAsNew(),
    'Revert to a layout preset of the user': (actions) =>
      actions.revertLayoutPreset(mine('7', 'Mine A')),
    'Revert to a built-in layout preset': (actions) =>
      actions.revertBuiltin('builtin:showcase', 'Showcase'),
  };
  for (const [name, run] of Object.entries(STAYING)) {
    it(`does not move on ${name}`, async () => {
      rememberLayoutPreset(START);
      const { actions } = tab();
      await run(actions);
      expect(marked(actions)).toEqual(['layoutPreset:8']);
    });
  }
});
