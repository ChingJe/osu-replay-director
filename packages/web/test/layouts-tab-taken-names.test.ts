/** The dialogs that ask for a layout preset's name refuse one that a preset of the other shape has. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { builtinSceneLooks, layoutPresetOfShape } from '@ord/core';
import type { FrameShape, LayoutPreset } from '@ord/core';
import { sampleLayoutPreset } from '../../../test-support/layout-presets.ts';
import { LayoutPresetLibrary } from '../src/layout-presets/layout-preset-library.ts';
import type { chooseLookToSave } from '../src/layout-presets-ui/save-look.ts';
import type { openImportDialog } from '../src/layout-presets-ui/import-dialog.ts';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import { LayoutsTab } from '../src/studio/layout-presets/layouts-tab.ts';
import { loadProject, newState, projectMemory } from './project-fixtures.ts';

const asks = vi.hoisted(() => ({
  save: vi.fn<typeof chooseLookToSave>(async () => null),
  import: vi.fn<typeof openImportDialog>(),
}));
vi.mock('../src/layout-presets-ui/save-look.ts', () => ({ chooseLookToSave: asks.save }));
vi.mock('../src/layout-presets-ui/import-dialog.ts', () => ({ openImportDialog: asks.import }));

interface Tab {
  saveAsNew(): Promise<void>;
  importFile(token: string): Promise<void>;
}

const presetOf = (name: string, shape: FrameShape): LayoutPreset =>
  layoutPresetOfShape(sampleLayoutPreset(name), shape);

/** The tab of a project of `shape`, with one layout preset called "Wide" and one called "Tall"; `file` is the one to import. */
function tabOf(shape: FrameShape, file: LayoutPreset): Tab {
  const invoke = async (channel: string) => ({
    ok: true,
    value: channel === 'layoutPresets.previewImport' ? { sha256: '', layoutPreset: file } : [],
  });
  vi.stubGlobal('window', { ord: { invoke, on: () => () => {} }, addEventListener: () => {} });
  const project = loadProject('replay:1', builtinSceneLooks(), projectMemory());
  const timeline = shape === 'vertical' ? { shape, ...project.timeline } : project.timeline;
  const layoutPresets = new LayoutPresetLibrary();
  layoutPresets.layoutPresets = [
    { id: '1', modifiedAt: 0, layoutPreset: presetOf('Wide', 'horizontal') },
    { id: '2', modifiedAt: 0, layoutPreset: presetOf('Tall', 'vertical') },
  ];
  layoutPresets.loaded = true;
  return new LayoutsTab({
    state: newState({ ...project, timeline }),
    bins: { isOpen: () => true, setOpen: () => {} },
    layoutPresets,
    prefs: () => DEFAULT_PREFS,
    applyPrefs: () => {},
    toast: () => {},
    changed: () => {},
    skinPictures: () => Promise.reject(new Error('no skin is read')),
    statusChanged: () => {},
  }) as unknown as Tab;
}

beforeEach(() => {
  asks.save.mockClear();
  asks.import.mockClear();
});
afterEach(() => vi.unstubAllGlobals());

it.each([
  ['vertical', 'Wide', 'Tall'],
  ['horizontal', 'Tall', 'Wide'],
] as const)('saving a %s project refuses “%s”, not “%s”', async (shape, taken, free) => {
  await tabOf(shape, presetOf('New', shape)).saveAsNew();
  const { refusal } = asks.save.mock.calls[0]![0];
  expect(refusal(taken)).toContain('Choose another name.');
  expect(refusal(free)).toBeNull();
});

it.each([
  ['vertical', 'Wide', 'Tall'],
  ['horizontal', 'Tall', 'Wide'],
] as const)(
  'importing a %s one refuses “%s”, not “%s”, whatever the project is',
  async (shape, taken, free) => {
    for (const project of ['horizontal', 'vertical'] as const) {
      asks.import.mockClear();
      await tabOf(project, presetOf('New', shape)).importFile('token');
      const refusal = asks.import.mock.calls[0]![3]!;
      expect(refusal(taken), project).toContain('Choose another name.');
      expect(refusal(free), project).toBeNull();
    }
  },
);
