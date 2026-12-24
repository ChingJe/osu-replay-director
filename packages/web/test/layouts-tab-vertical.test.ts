/**
 * The layout presets of the two shapes of video: the Layouts tab of a project lists, applies,
 * imports and compares those of its own shape alone.
 */
import { DEFAULT_PRESET_TRACKS } from '../../../test-support/default-preset-tracks.ts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BUILTIN_LAYOUT_PRESETS,
  builtinSceneLooks,
  defaultSkinIni,
  layoutPresetOfShape,
} from '@ord/core';
import type { FrameShape, LayoutPreset, LayoutPresetParts, StoredLayoutPreset } from '@ord/core';
import { elementClipsOf } from '@ord/core/edit';
import type { EditTimeline, ElementClip } from '@ord/core/edit';
import { fakeTextMeasuring } from '../../../test-support/text-measure.ts';
import {
  layoutPresetKey,
  LayoutPresetLibrary,
} from '../src/layout-presets/layout-preset-library.ts';
import { newLayoutPreset } from '../src/layout-presets/layout-preset-look.ts';
import type { LoadSkinPictures } from '../src/layout-presets/skin-boxes.ts';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import {
  forgetLayoutPreset,
  rememberLayoutPreset,
  selectedLayoutPreset,
  setFollowsAppliedLayoutPreset,
} from '../src/prefs/prefs-store.ts';
import type { StudioProject } from '../src/project/project.ts';
import type { SkinTextures } from '../src/render/skin-textures.ts';
import { LayoutsTab } from '../src/studio/layout-presets/layouts-tab.ts';
import type { ToastOptions } from '../src/ui/toast.ts';
import type { FakeElement } from './fake-dom.ts';
import { allOf, installFakeDom } from './fake-dom.ts';
import { loadProject, newState, projectMemory } from './project-fixtures.ts';

fakeTextMeasuring();

const toasts = vi.hoisted(() => ({
  show: vi.fn<(message: string, kind?: string, options?: ToastOptions) => void>(),
}));
vi.mock('../src/ui/toast.ts', async (original) => ({
  ...(await original<object>()),
  showToast: toasts.show,
}));
const imported = vi.hoisted(() => ({ misfit: null as string | null, run: null as unknown }));
vi.mock('../src/layout-presets-ui/import-dialog.ts', () => ({
  openImportDialog: (_preview: unknown, run: unknown, misfit: string | null) => {
    imported.run = run;
    imported.misfit = misfit;
  },
}));
vi.mock('../src/project/pack-list.ts', () => ({ refreshStylePacks: async () => {} }));
vi.mock('../src/layout-presets-ui/save-look.ts', () => ({
  chooseLookToSave: async (input: { now: unknown }) => ({
    name: 'Brand new',
    parts: input.now,
    files: [],
  }),
}));

const TEXTURES = {
  image: () => null,
  animation: () => [],
  frameDuration: () => 1000,
  font: () => new Map(),
  destroy: () => {},
} as unknown as SkinTextures;

/** A box of 800 × 300 near the right edge. */
const BOX = { x: 1100, y: 40, width: 800, height: 300 };

const boxed = (id: string, name = 'Boxed'): StoredLayoutPreset => {
  const tracks = structuredClone(DEFAULT_PRESET_TRACKS);
  for (const track of tracks.video) {
    if ('clips' in track) for (const clip of track.clips) clip.transform.rect = { ...BOX };
  }
  return stored(id, name, { tracks });
};

const stored = (
  id: string,
  name: string,
  parts: LayoutPresetParts,
  shape: FrameShape = 'horizontal',
): StoredLayoutPreset => ({
  id,
  modifiedAt: 0,
  layoutPreset: layoutPresetOfShape(newLayoutPreset(name, parts, '1.0.0', null), shape),
});

function projectOfShape(shape: FrameShape): StudioProject {
  const project = loadProject('replay:1', builtinSceneLooks(), projectMemory());
  return shape === 'horizontal'
    ? project
    : { ...project, timeline: { shape, ...project.timeline } };
}

interface Tab {
  applyBuiltin(id: string, name: string): void;
  applyLayoutPreset(preset: StoredLayoutPreset): Promise<void>;
  revertBuiltin(id: string, name: string): void;
  revertLayoutPreset(preset: StoredLayoutPreset): Promise<void>;
  saveTo(preset: StoredLayoutPreset): Promise<void>;
  saveAsNew(): Promise<void>;
  importFile(token: string): Promise<void>;
  render(): FakeElement[];
  status(): { name: string | null; modified: boolean };
}

function open(
  shape: FrameShape,
  presets: StoredLayoutPreset[] = [],
  answers: Record<string, unknown> = {},
) {
  const saves: { id: string | null; layoutPreset: LayoutPreset }[] = [];
  const ord = {
    invoke: async (channel: string, request: (typeof saves)[number]) => {
      if (channel !== 'layoutPresets.save') return { ok: true, value: answers[channel] ?? [] };
      saves.push(request);
      return { ok: true, value: { ...request, id: request.id ?? '99', modifiedAt: 0 } };
    },
    on: () => () => {},
  };
  (globalThis as unknown as { window: unknown }).window = { ord, addEventListener: () => {} };
  const state = newState(projectOfShape(shape));
  const layoutPresets = new LayoutPresetLibrary();
  layoutPresets.layoutPresets = presets;
  layoutPresets.loaded = true;
  layoutPresets.refresh = async () => {};
  const loads = vi.fn<LoadSkinPictures>(async () => ({
    textures: TEXTURES,
    ini: defaultSkinIni(),
  }));
  const toast = vi.fn();
  const tab = new LayoutsTab({
    state,
    bins: { isOpen: () => true, setOpen: () => {} },
    layoutPresets,
    prefs: () => DEFAULT_PREFS,
    applyPrefs: () => {},
    toast,
    changed: () => {},
    skinPictures: loads,
  }) as unknown as Tab;
  return { state, tab, toast, loads, saves };
}

const elementOf = (timeline: EditTimeline, type: string): ElementClip =>
  elementClipsOf(timeline).find((clip) => clip.type === type)!;

beforeEach(() => {
  toasts.show.mockReset();
  forgetLayoutPreset();
  forgetLayoutPreset('vertical');
  setFollowsAppliedLayoutPreset(true);
});
afterEach(() => {
  delete (globalThis as unknown as { window?: unknown }).window;
});

const tall = (id: string, name: string): StoredLayoutPreset => ({
  ...boxed(id, name),
  layoutPreset: layoutPresetOfShape(boxed(id, name).layoutPreset, 'vertical'),
});

const OTHER_SHAPE = {
  horizontal: 'This layout preset is for vertical (9:16) videos, and this project is horizontal.',
  vertical: 'This layout preset is for horizontal (16:9) videos, and this project is vertical.',
};

const builtinOf = (shape: FrameShape) =>
  BUILTIN_LAYOUT_PRESETS.filter((preset) => (preset.shape ?? 'horizontal') === shape);

describe.each([
  ['horizontal', 'vertical'],
  ['vertical', 'horizontal'],
] as const)('a layout preset of the other shape than a %s project', (shape, other) => {
  const preset = (): StoredLayoutPreset => (other === 'vertical' ? tall : boxed)('1', 'Other');

  it('changes nothing of it, and says why', async () => {
    const { state, tab, toast } = open(shape, [preset()]);
    const before = state.committed;
    await tab.applyLayoutPreset(preset());
    const builtin = builtinOf(other)[0]!;
    tab.applyBuiltin(builtin.id, builtin.name);
    await vi.waitFor(() => expect(toast).toHaveBeenCalledTimes(2));
    expect(state.committed).toBe(before);
    expect(toast.mock.calls).toEqual([
      [OTHER_SHAPE[shape], 'error'],
      [OTHER_SHAPE[shape], 'error'],
    ]);
    expect(selectedLayoutPreset()?.id).toBeUndefined();
    expect(selectedLayoutPreset('vertical')?.id).toBeUndefined();
  });

  it('is kept when it is imported, and said to be for the other videos', async () => {
    const file = preset();
    const answers = {
      'layoutPresets.previewImport': { layoutPreset: file.layoutPreset, sha256: 'a' },
      'layoutPresets.import': { layoutPreset: file.layoutPreset, stored: file },
    };
    const { state, tab, toast } = open(shape, [], answers);
    const before = state.committed;
    await tab.importFile('token');
    expect(imported.misfit).toBe(OTHER_SHAPE[shape]);
    const run = imported.run as (choice: object) => Promise<void>;
    await run({ parts: ['tracks'], name: 'Other', stylePacks: [], apply: false });
    expect(state.committed).toBe(before);
    const videos = other === 'vertical' ? '9:16' : '16:9';
    expect(toast.mock.calls).toEqual([
      [`Imported Other · it is listed in ${videos} projects`, 'success'],
    ]);
  });
});

describe('a vertical layout preset', () => {
  const vertical = (): StoredLayoutPreset => tall('2', 'Tall');

  it('is applied to a vertical project as it is', async () => {
    const { state, tab, toast, loads } = open('vertical', [vertical()]);
    await tab.applyLayoutPreset(vertical());
    expect(elementOf(state.committed.timeline, 'score').transform.rect).toEqual(BOX);
    expect(toast).toHaveBeenLastCalledWith('Applied Tall', 'success');
    expect(tab.status()).toEqual({ name: 'Tall', modified: false });
    expect(loads).not.toHaveBeenCalled();
  });

  it.each(builtinOf('vertical').map((preset) => [preset.name, preset] as const))(
    'looks the same after %s as in a project that had none',
    async (_name, before) => {
      const apply = async (
        { state, tab }: ReturnType<typeof open>,
        { id, name }: typeof before,
      ) => {
        tab.applyBuiltin(id, name);
        await vi.waitFor(() => expect(state.committed.layoutPresetId).toBe(id));
      };
      for (const after of builtinOf('vertical')) {
        const [fresh, used] = [open('vertical'), open('vertical')];
        await apply(fresh, after);
        await apply(used, before);
        await apply(used, after);
        const { timeline } = used.state.committed;
        expect(timeline.video, after.name).toEqual(fresh.state.committed.timeline.video);
        expect(timeline.links, after.name).toEqual(fresh.state.committed.timeline.links);
        expect(used.tab.status(), after.name).toEqual({ name: after.name, modified: false });
      }
    },
  );

  const chosen = () => [selectedLayoutPreset()?.id, selectedLayoutPreset('vertical')?.id];

  it('is made the one vertical versions start from, and only that', async () => {
    const { tab } = open('vertical', [vertical()]);
    rememberLayoutPreset({ id: 'builtin:showcase', name: 'Showcase' });
    await tab.applyLayoutPreset(vertical());
    expect(chosen()).toEqual(['builtin:showcase', layoutPresetKey('2')]);
    expect(selectedLayoutPreset('vertical')!.name).toBe('Tall');
    tab.applyBuiltin('builtin:riso-vertical', 'Riso Vertical');
    expect(chosen()).toEqual(['builtin:showcase', 'builtin:riso-vertical']);
  });

  it('leaves both choices when it is saved, reverted to, or applied with the switch off', async () => {
    const { tab, state } = open('vertical', [vertical()]);
    rememberLayoutPreset({ id: 'builtin:arc-vertical', name: 'Arc Vertical' }, 'vertical');
    const kept = [undefined, 'builtin:arc-vertical'];
    await tab.saveAsNew();
    await tab.saveTo(vertical());
    await tab.revertLayoutPreset(vertical());
    tab.revertBuiltin('builtin:riso-vertical', 'Riso Vertical');
    expect(chosen()).toEqual(kept);
    setFollowsAppliedLayoutPreset(false);
    await tab.applyLayoutPreset(vertical());
    expect(state.committed.layoutPresetId).toBe(layoutPresetKey('2'));
    expect(chosen()).toEqual(kept);
  });

  it('has the mark on its row when vertical versions start from it', () => {
    installFakeDom();
    const marks = (tab: Tab) =>
      tab
        .render()
        .flatMap((node) => allOf(node, '[data-layout-preset]'))
        .flatMap((row) =>
          allOf(row, '.studio-layout-preset__start').map((mark) => [
            row.getAttribute('data-layout-preset'),
            mark.getAttribute('data-tip'),
            mark.getAttribute('aria-label'),
          ]),
        );
    const tip =
      'New vertical versions start from this layout preset. Change it in Settings › Playback.';
    const { tab } = open('vertical', [boxed('1'), vertical()]);
    expect(marks(tab)).toEqual([]);
    tab.applyBuiltin('builtin:block-vertical', 'Block Vertical');
    expect(marks(tab)).toEqual([['builtin:block-vertical', tip, tip]]);
    rememberLayoutPreset({ id: layoutPresetKey('2'), name: 'Tall' }, 'vertical');
    expect(marks(tab)).toEqual([[layoutPresetKey('2'), tip, tip]]);
    rememberLayoutPreset({ id: layoutPresetKey('1'), name: 'Boxed' }, 'vertical');
    expect(marks(tab)).toEqual([]);
    expect(marks(open('horizontal', [boxed('1'), vertical()]).tab)).toEqual([]);
  });

  it('is what saving a vertical project makes, and saved over with its shape', async () => {
    const tall = vertical();
    const { tab, saves } = open('vertical', [tall]);
    await tab.saveAsNew();
    await tab.applyLayoutPreset(tall);
    await tab.saveTo(tall);
    expect(saves.map(({ id, layoutPreset }) => [id, layoutPreset.shape])).toEqual([
      [null, 'vertical'],
      ['2', 'vertical'],
    ]);
  });
});

describe('saving a look as a name that is taken', () => {
  const named = (id: string, shape: FrameShape): StoredLayoutPreset =>
    stored(id, ' brand NEW', { tracks: DEFAULT_PRESET_TRACKS }, shape);

  it.each([
    ['vertical', 'horizontal'],
    ['horizontal', 'vertical'],
  ] as const)('by one of the other shape saves nothing in a %s project', async (shape, other) => {
    const { tab, toast, saves } = open(shape, [named('1', other)]);
    await tab.saveAsNew();
    expect(saves).toEqual([]);
    expect(toast.mock.calls).toEqual([[expect.stringMatching(`a ${other} layout`), 'error']]);
  });

  it('replaces the one of its own shape', async () => {
    const { tab, saves } = open('vertical', [named('1', 'horizontal'), named('2', 'vertical')]);
    await tab.saveAsNew();
    expect(saves.map(({ id, layoutPreset }) => [id, layoutPreset.shape])).toEqual([
      ['2', 'vertical'],
    ]);
  });
});

describe('a horizontal project', () => {
  it('takes a horizontal layout preset as it did, reading no skin', async () => {
    const preset = boxed('1');
    const { state, tab, toast, loads, saves } = open('horizontal', [preset]);
    await tab.applyLayoutPreset(preset);
    expect(elementOf(state.committed.timeline, 'score').transform.rect).toEqual(BOX);
    expect(toast).toHaveBeenLastCalledWith('Applied Boxed', 'success');
    expect(toasts.show).not.toHaveBeenCalled();
    await tab.saveAsNew();
    expect(saves[0]!.layoutPreset).not.toHaveProperty('shape');
    expect(loads).not.toHaveBeenCalled();
  });
});

describe('the list of layout presets', () => {
  /** The sections by title: the names of their rows, each with what it says at its right. */
  function sections(tab: Tab): Record<string, string[]> {
    const nodes = tab.render();
    const titles = nodes.filter((node) => node.getAttribute('data-bin') !== null);
    return Object.fromEntries(
      titles.map((head) => {
        const body = nodes.find(
          (node) => node.getAttribute('data-bin-body') === head.getAttribute('data-bin'),
        )!;
        const rows = allOf(body, '[data-layout-preset]').map((row) => {
          const name = allOf(row, '.studio-layout-preset__name')[0]!.textContent;
          const fit = allOf(row, '.studio-layout-preset__desc')
            .map((node) => node.textContent)
            .filter((text) => !text.startsWith('Saved'));
          return [name, ...fit].join(' | ');
        });
        return [allOf(head, '.studio-bin__name')[0]!.textContent, rows];
      }),
    );
  }
  const verticals = BUILTIN_LAYOUT_PRESETS.filter(({ shape }) => shape === 'vertical').map(
    ({ name }) => name,
  );
  const builtins = BUILTIN_LAYOUT_PRESETS.filter(({ shape }) => shape === undefined).map(
    ({ name }) => name,
  );

  beforeEach(() => installFakeDom());
  afterEach(() => vi.unstubAllGlobals());

  it.each([
    ['horizontal', builtins, 'Wide'],
    ['vertical', verticals, 'Tall'],
  ] as const)('of a %s project has those of its shape, and nothing of the others', (shape, names, own) => {
    const { tab } = open(shape, [boxed('1', 'Wide'), tall('2', 'Tall'), tall('3', 'Taller')]);
    const mine = shape === 'vertical' ? [own, 'Taller'] : [own];
    expect(sections(tab)).toEqual({ 'Built-in': names, Mine: mine });
    const words = tab
      .render()
      .map((node) => node.textContent)
      .join(' ');
    expect(words).not.toMatch(/9:16|16:9|56%|vertical layouts|Horizontal/);
  });
});
