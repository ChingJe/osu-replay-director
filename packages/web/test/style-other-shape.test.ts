/** A style pack or a style folder made for the other shape of video than the project's. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { builtinSceneLooks } from '@ord/core';
import type { FrameShape, InstalledStylePack, StyleDefinition, StyleFolderState } from '@ord/core';
import { nextTurn } from '../../../test-support/timing.ts';
import type { StyleLinks } from '../src/project/style-links.ts';
import type { StudioState } from '../src/project/studio-state.ts';
import { otherVideoNote } from '../src/studio/panel/offered-styles.ts';
import { stylePicker } from '../src/studio/panel/style-section.ts';
import type { StyleSectionInput } from '../src/studio/panel/style-section.ts';
import { newFolderItem, openFolderItem } from '../src/studio/style/style-folder-commands.ts';
import type { FolderCommands } from '../src/studio/style/style-folder-commands.ts';
import type { DropdownItem } from '../src/ui/dropdown.ts';
import { installFakeDom } from './fake-dom.ts';
import { loadProject, newState, projectMemory } from './project-fixtures.ts';

const seen = vi.hoisted(() => ({
  menu: [] as readonly unknown[],
  installed: null as unknown,
  starts: [] as readonly { id: string }[],
  made: null as unknown,
  opened: null as unknown,
  toast: vi.fn(),
}));
vi.mock('../src/ui/toast.ts', () => ({ showToast: seen.toast }));
vi.mock('../src/ui/dropdown.ts', () => ({
  attachDropdown: (_button: unknown, items: readonly unknown[]) => (seen.menu = items),
}));
vi.mock('../src/studio/style/style-packs.ts', () => ({
  importStylePack: async (done: unknown) => {
    seen.installed = done;
  },
  removeStylePack: () => {},
}));
vi.mock('../src/studio/style/new-style-folder-dialog.ts', () => ({
  openNewStyleFolderDialog: (input: { starts: readonly { id: string }[]; made: unknown }) => {
    seen.starts = input.starts;
    seen.made = input.made;
  },
}));

const WIDE = 'builtin:combo.arc';
const TALL = 'builtin:combo.arc-vertical';
const NOTES: Record<string, string> = {
  [WIDE]: 'Installed Mine. It is a style for horizontal (16:9) videos.',
  [TALL]: 'Installed Mine. It is a style for vertical (9:16) videos.',
};

const stateOf = (shape: FrameShape): StudioState => {
  const project = loadProject('replay:1', builtinSceneLooks(), projectMemory());
  return newState(
    shape === 'vertical' ? { ...project, timeline: { shape, ...project.timeline } } : project,
  );
};

beforeEach(() => {
  installFakeDom();
  seen.toast.mockClear();
  (globalThis as unknown as { window: unknown }).window = {
    ord: { invoke: async () => ({ ok: true, value: seen.opened }) },
  };
});
afterEach(() => {
  delete (globalThis as unknown as { window?: unknown }).window;
  vi.unstubAllGlobals();
});

describe('a style pack imported into a project of the other shape', () => {
  it.each<[FrameShape, string, boolean]>([
    ['horizontal', WIDE, true],
    ['horizontal', TALL, false],
    ['vertical', TALL, true],
    ['vertical', WIDE, false],
  ])('in a %s project, %s is used: %s', async (shape, id, used) => {
    const onInstalled = vi.fn();
    stylePicker({
      state: stateOf(shape),
      type: 'combo',
      describeType: (type: string) => type,
      styleId: null,
      options: {},
      styles: [],
      folds: { isOpen: () => true, setOpen: () => {} },
      onInstalled,
    } as unknown as StyleSectionInput);
    (seen.menu as readonly DropdownItem[])[0]!.run({} as MouseEvent);
    const pack = { manifest: { id, name: 'Mine', type: 'combo' } } as InstalledStylePack;
    await (seen.installed as (pack: InstalledStylePack) => Promise<void>)(pack);
    expect(onInstalled).toHaveBeenCalledTimes(used ? 1 : 0);
    expect(seen.toast.mock.calls).toEqual(used ? [] : [[NOTES[id]]]);
  });
});

/** The commands of the "+" menu for combo clips in the style `styleId` of a project of `shape`. */
function commandsOf(shape: FrameShape, styleId: string | null) {
  const target = { use: vi.fn(() => null) };
  const links = {
    here: () => ({}),
    isHere: () => true,
    states: () => [],
    adopt: () => {},
    discard: vi.fn(async () => {}),
    prepare: async () => true,
    readyFor: async () => true,
    linkOf: () => null,
  };
  const commands: FolderCommands = {
    type: 'combo',
    describeType: (type) => type,
    links: links as unknown as StyleLinks,
    target: target as unknown as FolderCommands['target'],
    styleId,
    video: { shape, twoPlays: false },
  };
  return { commands, target, links };
}

describe('the styles a new style folder starts from', () => {
  const starts = (shape: FrameShape, styleId: string | null): string[] => {
    newFolderItem(commandsOf(shape, styleId).commands).run({} as MouseEvent);
    return seen.starts.map(({ id }) => id);
  };

  it('are those the project’s shape takes', () => {
    expect(starts('horizontal', null)).toContain(WIDE);
    expect(starts('horizontal', null)).not.toContain(TALL);
    expect(starts('vertical', null)).toContain(TALL);
    expect(starts('vertical', null)).not.toContain(WIDE);
  });

  it('keep the style the clips have, whatever its shape', () => {
    expect(starts('vertical', WIDE)).toContain(WIDE);
    expect(starts('horizontal', TALL)).toContain(TALL);
  });
});

describe('a style folder opened in a project of the other shape', () => {
  const open = async (shape: FrameShape, draft: string) => {
    const state = {
      link: 'e'.repeat(32),
      name: 'my-combo',
      kind: 'style',
      type: 'combo',
      revision: 1,
      versions: [{ number: 1, styles: { '': draft } }],
      shown: 1,
    } as unknown as StyleFolderState;
    seen.opened = { status: 'linked', state };
    const made = commandsOf(shape, null);
    openFolderItem(made.commands).run({} as MouseEvent);
    await nextTurn();
    await nextTurn();
    return made;
  };

  it.each<[FrameShape, string, string]>([
    ['vertical', WIDE, 'my-combo is a style for horizontal (16:9) videos.'],
    ['horizontal', TALL, 'my-combo is a style for vertical (9:16) videos.'],
  ])('is not used in a %s one, and no link stays', async (shape, draft, note) => {
    const { target, links } = await open(shape, draft);
    expect(target.use).not.toHaveBeenCalled();
    expect(links.discard).toHaveBeenCalledExactlyOnceWith('e'.repeat(32));
    expect(seen.toast.mock.calls).toEqual([[note, 'error']]);
  });

  it('is used in a project of its own shape', async () => {
    const { target, links } = await open('vertical', TALL);
    expect(target.use).toHaveBeenCalledOnce();
    expect(links.discard).not.toHaveBeenCalled();
    expect(seen.toast).not.toHaveBeenCalled();
  });
});

describe('a card for another number of plays than the video has', () => {
  const card = (plays?: 2): StyleDefinition => ({
    id: 'example:results.card',
    type: 'results',
    name: 'Card',
    options: [],
    needs: [],
    ...(plays === undefined ? {} : { plays }),
  });
  const two = { shape: 'horizontal', twoPlays: true } as const;
  const one = { shape: 'horizontal', twoPlays: false } as const;

  it('says so', () => {
    expect(otherVideoNote('It', card(), two)).toBe('It is a style for videos of one play.');
    expect(otherVideoNote('It', card(2), one)).toBe('It is a style for videos of two plays.');
    expect(otherVideoNote('It', { ...card(2), orientation: 'vertical' }, two)).toBe(
      'It is a style for vertical (9:16) videos.',
    );
  });
});

describe('a new style folder of the style the clips have, of the other shape', () => {
  const COPY = 'builtin:combo.block';
  const made = async (start: string) => {
    const { commands, target, links } = commandsOf('vertical', WIDE);
    const state = {
      link: 'e'.repeat(32),
      name: 'my-combo',
      versions: [{ number: 1, styles: { '': COPY } }],
    };
    links.linkOf = () => ({ ...state, shown: 1 }) as never;
    newFolderItem(commands).run({} as MouseEvent);
    const done = seen.made as (draft: string, start: string, mark: unknown) => Promise<void>;
    await done(COPY, start, {});
    return target;
  };

  it('is used for the clips, as the style it was made from is', async () => {
    const target = await made(WIDE);
    expect(target.use).toHaveBeenCalledExactlyOnceWith({ start: WIDE, draft: COPY });
  });

  it('is not used when it was made from another style', async () => {
    await expect(made(COPY)).rejects.toThrow('my-combo is a style for horizontal (16:9) videos.');
  });
});
