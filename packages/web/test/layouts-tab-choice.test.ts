/**
 * Which built-in or saved layout preset new projects start from, as the Layouts tab changes it:
 * with the switch on (the default), applying a layout preset to a project as a whole makes it the
 * one (a click on its row, Apply… with every part, Import with Apply); nothing else does: not
 * saving, Save as new, Revert, a part of a layout preset, a layout preset without tracks, an
 * import not applied. With the switch off the tab never changes it. The list in the settings
 * changes it whatever the switch says.
 */
import { DEFAULT_PRESET_TRACKS } from '../../../test-support/default-preset-tracks.ts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { builtinSceneLooks, newThumbnailDesign } from '@ord/core';
import type { LayoutPresetParts, StoredLayoutPreset } from '@ord/core';
import type { ImportChoice } from '../src/layout-presets-ui/import-dialog.ts';
import { LayoutPresetLibrary } from '../src/layout-presets/layout-preset-library.ts';
import { newLayoutPreset } from '../src/layout-presets/layout-preset-look.ts';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import {
  forgetLayoutPreset,
  rememberLayoutPreset,
  selectedLayoutPreset,
  setFollowsAppliedLayoutPreset,
} from '../src/prefs/prefs-store.ts';
import type { SelectedLayoutPreset } from '../src/prefs/prefs-store.ts';
import { chooseStart, startChoiceOf } from '../src/settings/start-rows.ts';
import { LayoutsTab } from '../src/studio/layout-presets/layouts-tab.ts';
import { loadProject, newState, projectMemory } from './project-fixtures.ts';

const asks = vi.hoisted(() => ({
  apply: vi.fn<(stored: StoredLayoutPreset, run: (parts: string[]) => void) => void>(),
}));

vi.mock('../src/layout-presets-ui/layout-preset-dialogs.ts', async (original) => ({
  ...(await original<object>()),
  openApplyDialog: asks.apply,
}));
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

/** A layout preset with tracks, a look to start a project from. */
const withTracks = (id: string, name: string, extra: LayoutPresetParts = {}): StoredLayoutPreset =>
  layoutPresetOf(id, name, { tracks: DEFAULT_PRESET_TRACKS, ...extra });

/** What new projects start from before an action: not any layout preset the actions use. */
const START: SelectedLayoutPreset = { id: 'layoutPreset:1', name: 'Start' };

/** A page with a bridge that answers what the tab asks; `imported` is what an import writes. */
function page(imported: StoredLayoutPreset | null = null): void {
  const answers: Record<string, unknown> = {
    'app.info': { version: '1.0.0' },
    'library.listSkins': [],
    'library.unlistedSkins': [],
    'assets.list': [],
    'layoutPresets.list': [],
    'settings.writePortable': null,
    'settings.writeMachine': null,
  };
  const ord = {
    invoke: async (channel: string, request: { id?: string | null }) => {
      if (channel === 'layoutPresets.save') {
        return { ok: true, value: layoutPresetOf(request.id ?? '7', 'Saved', {}) };
      }
      if (channel === 'layoutPresets.import') {
        return { ok: true, value: { layoutPreset: imported!.layoutPreset, stored: imported } };
      }
      return { ok: true, value: channel in answers ? answers[channel] : [] };
    },
    on: () => () => {},
  };
  (globalThis as unknown as { window: unknown }).window = { ord, addEventListener: () => {} };
}

/** The tab's actions, which the buttons of the panel call. */
interface Actions {
  applyBuiltin(id: string, name: string): void;
  applyLayoutPreset(stored: StoredLayoutPreset): Promise<void>;
  applyDialog(stored: StoredLayoutPreset): void;
  revertBuiltin(id: string, name: string): void;
  revertLayoutPreset(stored: StoredLayoutPreset): Promise<void>;
  saveTo(stored: StoredLayoutPreset): Promise<void>;
  saveAsNew(): Promise<void>;
  runImport(token: string, sha256: string, choice: ImportChoice): Promise<void>;
}

/** The tab over a play of the default look, and the toasts it makes. */
function tab(): { actions: Actions; toast: ReturnType<typeof vi.fn> } {
  const toast = vi.fn();
  const library = new LayoutPresetLibrary();
  library.refresh = async () => {};
  const actions = new LayoutsTab({
    state: newState(loadProject('replay:1', SCENES, projectMemory())),
    bins: { isOpen: () => true, setOpen: () => {} },
    skinPictures: () => Promise.reject(new Error('no skins in this test')),
    statusChanged: () => {},
    layoutPresets: library,
    prefs: () => DEFAULT_PREFS,
    applyPrefs: () => {},
    toast,
    changed: () => {},
  }) as unknown as Actions;
  return { actions, toast };
}

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  asks.apply.mockReset();
  setFollowsAppliedLayoutPreset(true);
  rememberLayoutPreset(START);
});

afterEach(() => {
  vi.restoreAllMocks();
  forgetLayoutPreset();
  setFollowsAppliedLayoutPreset(true);
  delete (globalThis as unknown as { window?: unknown }).window;
});

/** A way of changing a project or a layout preset: what it makes of `actions`. */
type Way = (actions: Actions) => Promise<void> | void;

/** The ways a layout preset applied as a whole reaches a project, with the layout preset each applies. */
const APPLYING: Readonly<Record<string, () => { target: SelectedLayoutPreset; run: Way }>> = {
  'a click on the row of a layout preset of the user': () => ({
    target: { id: 'layoutPreset:7', name: 'Mine' },
    run: (actions) => actions.applyLayoutPreset(withTracks('7', 'Mine')),
  }),
  'a click on the row of a built-in layout preset': () => ({
    target: { id: 'builtin:showcase', name: 'Showcase' },
    run: (actions) => actions.applyBuiltin('builtin:showcase', 'Showcase'),
  }),
  'Apply… with every part': () => {
    asks.apply.mockImplementation((entry, run) => run(Object.keys(entry.layoutPreset.parts)));
    return {
      target: { id: 'layoutPreset:7', name: 'Mine' },
      run: (actions) => actions.applyDialog(withTracks('7', 'Mine', { scenes: { ...SCENES } })),
    };
  },
  'an import with Apply ticked': () => {
    const imported = withTracks('9', 'Imported');
    page(imported);
    return {
      target: { id: 'layoutPreset:9', name: 'Imported' },
      run: (actions) =>
        actions.runImport('token', 'sha', {
          parts: ['tracks'],
          name: 'Imported',
          apply: true,
          stylePacks: {},
        }),
    };
  },
};

/** The ways that never make a layout preset the one new projects start from. */
const NOT_CHOOSING: Readonly<Record<string, () => Way>> = {
  'Save to layout preset': () => (actions) => actions.saveTo(withTracks('7', 'Mine')),
  'Save current as layout preset… (and Save as new…)': () => (actions) => actions.saveAsNew(),
  'Revert to a layout preset of the user': () => (actions) =>
    actions.revertLayoutPreset(withTracks('7', 'Mine')),
  'Revert to a built-in layout preset': () => (actions) =>
    actions.revertBuiltin('builtin:showcase', 'Showcase'),
  'Apply… with some of the parts': () => {
    asks.apply.mockImplementation((_entry, run) => run(['tracks']));
    return (actions) => actions.applyDialog(withTracks('7', 'Mine', { scenes: { ...SCENES } }));
  },
  'a click on a layout preset without tracks': () => (actions) =>
    actions.applyLayoutPreset(layoutPresetOf('8', 'Thumbnail', { thumb: newThumbnailDesign() })),
  'an import with Apply not ticked': () => {
    page(withTracks('9', 'Imported'));
    return (actions) =>
      actions.runImport('token', 'sha', {
        parts: ['tracks'],
        name: 'Imported',
        apply: false,
        stylePacks: {},
      });
  },
};

/**
 * Runs `way` and waits until the tab has told what it did (the dialog's and the import's work goes
 * on after they return).
 */
async function ran(way: Way): Promise<void> {
  const { actions, toast } = tab();
  await way(actions);
  await vi.waitFor(() => expect(toast).toHaveBeenCalled());
}

describe('with the switch on', () => {
  for (const [name, make] of Object.entries(APPLYING)) {
    it(`makes the layout preset applied by ${name} the one new projects start from`, async () => {
      page();
      const { target, run } = make();
      await ran(run);
      expect(selectedLayoutPreset()).toEqual(target);
    });
  }

  for (const [name, make] of Object.entries(NOT_CHOOSING)) {
    it(`leaves the one new projects start from as it was on ${name}`, async () => {
      page();
      await ran(make());
      expect(selectedLayoutPreset()).toEqual(START);
    });
  }

  it('leaves it as it was when the layout preset could not be saved to', async () => {
    page();
    const { actions } = tab();
    (globalThis as unknown as { window: { ord: { invoke: unknown } } }).window.ord.invoke = async (
      channel: string,
    ) =>
      channel === 'layoutPresets.save'
        ? { ok: false, error: { code: 'BAD_REQUEST', message: 'no' } }
        : { ok: true, value: [] };
    await actions.saveTo(withTracks('7', 'Mine'));
    expect(selectedLayoutPreset()).toEqual(START);
  });

  it('is the layout preset applied, when the list in the settings chose another one before', () => {
    page();
    const { actions } = tab();
    const { options } = startChoiceOf(null, []);
    // The list chose X, then a click on the row of Y.
    chooseStart(options, 'builtin:no-hud');
    expect(selectedLayoutPreset()).toEqual({ id: 'builtin:no-hud', name: 'No HUD' });
    actions.applyBuiltin('builtin:showcase', 'Showcase');
    expect(selectedLayoutPreset()).toEqual({ id: 'builtin:showcase', name: 'Showcase' });
  });

  it('is the one the list in the settings chose, when a click on a row came before', () => {
    page();
    const { actions } = tab();
    const { options } = startChoiceOf(null, []);
    // A click on the row of Y, then the list chose X.
    actions.applyBuiltin('builtin:showcase', 'Showcase');
    chooseStart(options, 'builtin:no-hud');
    expect(selectedLayoutPreset()).toEqual({ id: 'builtin:no-hud', name: 'No HUD' });
    // Default forgets it: new projects start from the default look.
    chooseStart(options, 'default');
    expect(selectedLayoutPreset()).toBeNull();
  });
});

describe('with the switch off', () => {
  beforeEach(() => setFollowsAppliedLayoutPreset(false));

  for (const [name, make] of Object.entries(APPLYING)) {
    it(`leaves the one new projects start from as it was on ${name}`, async () => {
      page();
      await ran(make().run);
      expect(selectedLayoutPreset()).toEqual(START);
    });
  }

  for (const [name, make] of Object.entries(NOT_CHOOSING)) {
    it(`leaves the one new projects start from as it was on ${name}`, async () => {
      page();
      await ran(make());
      expect(selectedLayoutPreset()).toEqual(START);
    });
  }

  it('is still chosen by the list in the settings', () => {
    chooseStart(startChoiceOf(null, []).options, 'builtin:no-hud');
    expect(selectedLayoutPreset()).toEqual({ id: 'builtin:no-hud', name: 'No HUD' });
  });
});
