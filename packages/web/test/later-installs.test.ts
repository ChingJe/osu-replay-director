/**
 * A style or a look that was installed, which takes a while: it is put in the project it was
 * installed from, and another version opened in the meantime is left as it is.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { builtinSceneLooks } from '@ord/core';
import type { InstalledStylePack, StyleFolderState } from '@ord/core';
import { nextTurn } from '../../../test-support/timing.ts';
import type { StyleLinks } from '../src/project/style-links.ts';
import type { StudioState } from '../src/project/studio-state.ts';
import { stylePicker } from '../src/studio/panel/style-section.ts';
import type { StyleSectionInput } from '../src/studio/panel/style-section.ts';
import { LookFolders } from '../src/studio/layout-presets/look-folders.ts';
import { folderRows } from '../src/studio/style/style-folder-rows.ts';
import type { DropdownItem } from '../src/ui/dropdown.ts';
import { installFakeDom } from './fake-dom.ts';
import type { FakeElement } from './fake-dom.ts';
import { loadProject, newState, projectMemory } from './project-fixtures.ts';

type Installed = (pack: InstalledStylePack) => Promise<void>;
const seen = vi.hoisted(() => ({
  menu: [] as readonly unknown[],
  installed: null as unknown,
  imported: null as unknown,
  toast: vi.fn(),
  put: vi.fn(async () => true),
}));
vi.mock('../src/ui/toast.ts', () => ({ showToast: seen.toast }));
vi.mock('../src/ui/dropdown.ts', () => ({
  attachDropdown: (_button: unknown, items: readonly unknown[]) => (seen.menu = items),
}));
vi.mock('../src/studio/style/style-packs.ts', () => ({
  importStylePack: async (done: unknown) => {
    seen.installed = done;
  },
  installFromToken: async (_token: string, done: unknown) => {
    seen.installed = done;
  },
  removeStylePack: () => {},
}));
vi.mock('../src/studio/style/installed-folder.ts', () => ({ installedFolder: seen.put }));
vi.mock('../src/layout-presets/look-steps.ts', () => ({ installedLook: seen.put }));
vi.mock('../src/project/pack-list.ts', () => ({ refreshStylePacks: async () => {} }));
vi.mock('../src/layout-presets-ui/import-dialog.ts', () => ({
  openImportDialog: (_preview: unknown, run: unknown) => (seen.imported = run),
}));

const SHA = 'c'.repeat(64);
const PACK = { manifest: { id: 'mine:combo', name: 'Mine', type: 'combo' } } as InstalledStylePack;
const FOLDER: StyleFolderState = {
  link: 'e'.repeat(32),
  name: 'my-combo',
  kind: 'style',
  type: 'combo',
  revision: 1,
  versions: [{ number: 1, styles: { '': 'draft-5555555555555555:combo.mine' } }],
  shown: 1,
  families: { '': ['draft-5555555555555555:combo.mine'] },
  problems: [],
  omitted: 0,
  shownLayout: null,
  applied: null,
};
const project = () => loadProject('replay:1', builtinSceneLooks(), projectMemory());

const find = (nodes: readonly HTMLElement[], selector: string): FakeElement => {
  const all = nodes as unknown as FakeElement[];
  const found = all.map((node) => node.querySelector(selector)).find((node) => node !== null);
  if (found === undefined || found === null) throw new Error(`no ${selector}`);
  return found;
};

beforeEach(() => {
  installFakeDom();
  (document as unknown as { querySelector: () => null }).querySelector = () => null;
  seen.toast.mockClear();
  seen.put.mockClear();
  const answers = (channel: string): unknown =>
    channel === 'styleFolders.offer' ? 'token' : { layoutPreset: LOOK, sha256: SHA };
  (globalThis as unknown as { window: unknown }).window = {
    ord: { invoke: async (channel: string) => ({ ok: true, value: answers(channel) }) },
  };
});
afterEach(() => {
  delete (globalThis as unknown as { window?: unknown }).window;
  vi.unstubAllGlobals();
});
const LOOK = { manifest: { name: 'My look' }, parts: {}, stylePacks: [] };

/** Each way a style is installed: begins it, and gives what is to be called once it is installed. */
const INSTALLS: Record<string, (state: StudioState) => Promise<() => Promise<void>>> = {
  'a style pack': async (state) => {
    stylePicker({
      state,
      type: 'combo',
      describeType: (type: string) => type,
      styleId: 'combo.classic',
      options: {},
      styles: [],
      folds: { isOpen: () => true, setOpen: () => {} },
      onInstalled: seen.put,
    } as unknown as StyleSectionInput);
    (seen.menu as readonly DropdownItem[])[0]!.run({} as MouseEvent);
    return () => (seen.installed as Installed)(PACK);
  },
  'the style of a folder': async (state) => {
    find(folderRows({} as StyleLinks, state, FOLDER), '[data-studio="folder-install"]').click();
    await nextTurn();
    return () => (seen.installed as Installed)(PACK);
  },
  'the look of a folder': async (state) => {
    const folders = new LookFolders({
      state,
      layoutPresets: { refresh: async () => {} },
    } as unknown as ConstructorParameters<typeof LookFolders>[0]) as unknown as {
      install(links: StyleLinks, folder: StyleFolderState): Promise<void>;
    };
    await folders.install({} as StyleLinks, FOLDER);
    return () => (seen.imported as (choice: object) => Promise<void>)({});
  },
};

describe.each(Object.entries(INSTALLS))('%s that was installed', (_name, begin) => {
  it('is put in the project it was installed from', async () => {
    const done = await begin(newState(project()));
    await done();
    expect(seen.put).toHaveBeenCalledTimes(1);
    expect(seen.toast).not.toHaveBeenCalled();
  });

  it('is not put in another version opened meanwhile, and the user is told', async () => {
    const state = newState(project());
    const done = await begin(state);
    state.reset(project());
    await done();
    expect(seen.put).not.toHaveBeenCalled();
    expect(seen.toast.mock.calls).toEqual([
      [
        expect.stringMatching(
          /^(Mine|My look) was installed but not applied: another version was opened\.$/,
        ),
        'warning',
      ],
    ]);
  });
});
