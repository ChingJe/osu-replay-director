// A look folder goes in projects of its own shape only: a horizontal one is not put in a vertical
// (9:16) project, nor a vertical one in a horizontal project.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PLACES } from '../../../test-support/look-follow-fixtures.ts';
import type { LayoutSpec, VersionSpec } from '../../../test-support/look-follow-fixtures.ts';
import { facts } from '../../core/test/edit-fixtures.ts';
import { newVideo } from '../../core/test/two-plays-fixtures.ts';
import { until } from '../../../test-support/timing.ts';
import { layoutPresetOfShape } from '@ord/core';
import type { LayoutPreset, StoredLayoutPreset, StyleFolderState } from '@ord/core';
import { layoutPresetTracksOf, playfieldClipsOf } from '@ord/core/edit';
import { presetToLookFolder } from '@ord/core/style-folders';
import { newLayoutPreset } from '../src/layout-presets/layout-preset-look.ts';
import { putLookIn } from '../src/layout-presets/look-put-in.ts';
import { applyFolderChanges, installedLook } from '../src/layout-presets/look-steps.ts';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import type { StudioProject } from '../src/project/project.ts';
import { StyleLinks } from '../src/project/style-links.ts';
import type { ProjectMark } from '../src/project/style-links.ts';
import { setInstalledPacks } from '../src/render/pack/installed-packs.ts';
import { lookRow, saveLayout } from '../src/studio/layout-presets/look-folder-row.ts';
import type { LookRowInput } from '../src/studio/layout-presets/look-folder-row.ts';
import { LookFolders } from '../src/studio/layout-presets/look-folders.ts';
import { projectSource, startOptions } from '../src/studio/layout-presets/new-look-dialog.ts';
import {
  LOOK_LINK,
  LookFolder,
  comboOf,
  editClip,
  lookPort,
  ppOf,
  studioProjectIn,
  studioState,
} from './look-links-fixtures.ts';
import { installFakeDom } from './fake-dom.ts';
import type { FakeElement } from './fake-dom.ts';
import { settle } from './style-folder-fixtures.ts';

const toast = vi.hoisted(() => vi.fn());
vi.mock('../src/ui/toast.ts', async (original) => ({
  ...(await original<object>()),
  showToast: toast,
}));
const dialog = vi.hoisted(() => ({ misfit: null as string | null, run: null as unknown }));
vi.mock('../src/layout-presets-ui/import-dialog.ts', () => ({
  openImportDialog: (_preview: unknown, run: unknown, misfit: string | null) => {
    dialog.run = run;
    dialog.misfit = misfit;
  },
}));
vi.mock('../src/project/pack-list.ts', () => ({ refreshStylePacks: async () => {} }));

const BOX = { x: 1100, y: 40, width: 800, height: 300 };
const spec = (layout: Partial<LayoutSpec> = {}): VersionSpec => ({
  places: Object.fromEntries(
    PLACES.map((place) => [place, { sizeDefault: 10, sizeMax: 100, hasGlow: true, box: 200 }]),
  ) as VersionSpec['places'],
  layout: { accent: '#112233', sizes: {}, boxes: { combo: BOX, pp: BOX }, accents: {}, ...layout },
});
const boxesAt = (x: number): Partial<LayoutSpec> => {
  const box = { ...BOX, x };
  return { boxes: { combo: box, pp: box } };
};
const ofShape = (project: StudioProject, shape: 'vertical' | undefined): StudioProject =>
  shape === undefined ? project : { ...project, timeline: { shape, ...project.timeline } };

/** A project drawn in one folder, and another folder of `layout` that is new to it. */
async function open(shape: 'vertical' | undefined, layout: Partial<LayoutSpec> = {}) {
  const mine = new LookFolder();
  const folder = new LookFolder();
  folder.save(spec(layout));
  const state = studioState(ofShape(studioProjectIn(mine.save(spec())), shape));
  const link = lookPort(folder);
  link.control.known = false;
  const told: string[] = [];
  const links = new StyleLinks(
    () => 'p1',
    link.port,
    (message) => told.push(message),
  );
  links.attach(state);
  links.sync(false);
  await settle();
  const put = () => {
    links.adopt(folder.state);
    return putLookIn({
      links,
      state,
      folder: folder.state,
      label: 'Open style folder',
      mark: links.here(),
      prefs: DEFAULT_PREFS as never,
    });
  };
  const emit = async (change: Partial<LayoutSpec>): Promise<void> => {
    folder.save(spec(change));
    link.emit(folder.state);
    await settle();
  };
  const save = async (change: Partial<LayoutSpec>): Promise<void> => {
    const number = folder.versions.length + 1;
    await emit(change);
    await until(() => comboOf(state.committed).styleId === folder.draft('styles/combo', number), {
      what: `version ${number} drawn`,
    });
    await settle();
  };
  return { folder, link, state, links, told, put, emit, save };
}

const rects = (project: StudioProject) => [
  comboOf(project).transform.rect,
  ppOf(project).transform.rect,
];

beforeEach(() => setInstalledPacks([]));
afterEach(() => setInstalledPacks([]));

const VERTICAL = { shape: 'vertical' as const };
const HORIZONTAL_ONLY =
  'This layout preset is for horizontal (16:9) videos, and this project is vertical.';
const VERTICAL_ONLY =
  'This layout preset is for vertical (9:16) videos, and this project is horizontal.';

const foldersOf = ({ state }: Awaited<ReturnType<typeof open>>) =>
  new LookFolders({ state, prefs: () => DEFAULT_PREFS } as unknown as ConstructorParameters<
    typeof LookFolders
  >[0]) as unknown as {
    open(links: StyleLinks): Promise<void>;
    use(links: StyleLinks, folder: StyleFolderState, mark: ProjectMark): Promise<void>;
  };

it('the style folders are not shown in a project of two plays', async () => {
  installFakeDom();
  const { state, links } = await open(undefined);
  const folders = new LookFolders({
    state,
    bins: { isOpen: () => true, setOpen: () => {} },
    layoutPresets: { layoutPresets: [] },
    changed: () => {},
  } as unknown as ConstructorParameters<typeof LookFolders>[0]);
  expect(folders.render().length).toBeGreaterThan(0);
  const length = facts({ start: 1000, end: 50_000 });
  const two = { ...state.project, timeline: newVideo(length, length) };
  vi.spyOn(state, 'project', 'get').mockReturnValue(two);
  expect(folders.render()).toEqual([]);
  links.dispose();
});

describe('a horizontal look folder in a vertical project', () => {
  it('is not put in, and says why', async () => {
    const opened = await open('vertical');
    const { folder, state, links, put } = opened;
    const before = state.committed;
    await expect(put()).rejects.toThrow(HORIZONTAL_ONLY);
    toast.mockClear();
    await foldersOf(opened).use(links, folder.state, links.here());
    await settle();
    expect(toast.mock.calls).toEqual([[HORIZONTAL_ONLY, 'error']]);
    expect(state.committed).toBe(before);
    links.dispose();
  });

  it('is not taken by a project that records it, which says so once', async () => {
    const { folder, link, state, links, told, emit } = await open('vertical');
    const before = state.committed;
    link.control.known = true;
    links.adopt(folder.state);
    await emit({ accent: '#445566' });
    await emit({ accent: '#778899' });
    expect(state.committed).toBe(before);
    expect(told).toEqual([
      `The style folder "my-look" was not put in the project. ${HORIZONTAL_ONLY}`,
    ]);
    expect(links.modified(LOOK_LINK)).toEqual({ items: [], lines: [] });
    links.dispose();
  });
});

describe('a vertical look folder that is saved for horizontal videos while it is followed', () => {
  it('is not taken, is said once, and is followed again once it is vertical', async () => {
    const { folder, state, links, told, put, emit, save } = await open('vertical', VERTICAL);
    await put();
    const before = state.committed;
    await emit({ accent: '#445566' });
    expect(state.committed).toBe(before);
    expect(told).toEqual([
      `The style folder "my-look" was not put in the project. ${HORIZONTAL_ONLY}`,
    ]);
    expect(links.modified(LOOK_LINK)).toEqual({ items: [], lines: [] });
    // An edit made meanwhile draws nothing in the version that is not taken.
    editClip(state, ppOf(state.committed).id, (clip) => ({
      ...clip,
      options: { ...clip.options, size: 55 },
    }));
    await settle();
    expect(ppOf(state.committed).styleId).toBe(folder.draft('styles/pp', 1));
    await save({ ...VERTICAL, accent: '#778899' });
    expect(ppOf(state.committed).theme.accent).toBe('#778899');
    links.dispose();
  });
});

describe.each([
  ['vertical', VERTICAL, {}, HORIZONTAL_ONLY],
  ['horizontal', {}, VERTICAL, VERTICAL_ONLY],
] as const)(
  'a look folder saved for the other videos while a %s project follows it',
  (shape, own, other, sentence) => {
    async function followed() {
      const opened = await open(shape === 'vertical' ? shape : undefined, own);
      await opened.put();
      await opened.emit({ ...other, accent: '#445566' });
      return opened;
    }
    const INSTALLED = new Map([['styles/combo', 'builtin:combo.arc']]);
    afterEach(() => vi.unstubAllGlobals());

    it('is not installed into the project, and is followed still', async () => {
      const { folder, state, links } = await followed();
      const before = state.committed;
      await expect(installedLook(links, state, folder.state, INSTALLED)).rejects.toThrow(sentence);
      expect(state.committed).toBe(before);
      expect(folder.stopped).toEqual([]);
      links.dispose();
    });

    it('says so at Install…, before the styles are kept and after', async () => {
      const { folder, state, links } = await followed();
      const before = state.committed;
      const preset = newLayoutPreset('Shared', {}, '1.0.0', null);
      const answers: Record<string, unknown> = {
        'styleFolders.offer': 'token',
        'layoutPresets.previewImport': { layoutPreset: preset, sha256: 'a', stylePacks: [] },
        'layoutPresets.import': { layoutPreset: preset, stored: null },
      };
      vi.stubGlobal('window', {
        ord: { invoke: async (channel: string) => ({ ok: true, value: answers[channel] }) },
      });
      const folders = new LookFolders({
        state,
        layoutPresets: { refresh: async () => {}, nameRefusal: () => null },
      } as unknown as ConstructorParameters<typeof LookFolders>[0]) as unknown as {
        install(links: StyleLinks, folder: StyleFolderState): Promise<void>;
      };
      await folders.install(links, folder.state);
      expect(dialog.misfit).toBe(sentence);
      toast.mockClear();
      await (dialog.run as (choice: object) => Promise<void>)({ parts: [], name: 'Shared' });
      expect(toast.mock.calls).toEqual([[sentence, 'error']]);
      expect(state.committed).toBe(before);
      links.dispose();
    });

    it('has a row that says so until it is back in the project’s shape', async () => {
      const { folder, state, links, save } = await followed();
      installFakeDom();
      const told = (): string | null => {
        const input = { links, state } as unknown as LookRowInput;
        const row = lookRow(input, folder.state) as unknown as FakeElement;
        return row.querySelector('[data-studio="folder-problems"]')!.textContent;
      };
      expect(told()).toBe(sentence);
      await save({ ...own, accent: '#778899' });
      expect(told()).toBe('');
      links.dispose();
    });
  },
);

describe('a vertical look folder', () => {
  const vertical = { shape: 'vertical' as const };

  it('is refused by Open style folder… in a horizontal project before it is followed', async () => {
    const { folder, state, links } = await open(undefined, vertical);
    const adopt = vi.spyOn(links, 'adopt');
    const invoke = async () => ({ ok: true, value: { status: 'linked', state: folder.state } });
    (globalThis as unknown as { window: unknown }).window = { ord: { invoke } };
    const folders = new LookFolders({ state } as unknown as ConstructorParameters<
      typeof LookFolders
    >[0]) as unknown as { open(links: StyleLinks): Promise<void> };
    await folders.open(links);
    delete (globalThis as unknown as { window?: unknown }).window;
    expect(toast.mock.calls).toEqual([[VERTICAL_ONLY, 'error']]);
    expect(adopt).not.toHaveBeenCalled();
    expect(folder.stopped).toEqual([LOOK_LINK]);
    links.dispose();
  });

  it('is put in a vertical project as it is', async () => {
    const { state, links, put, save } = await open('vertical', vertical);
    await put();
    expect(rects(state.committed)).toEqual([BOX, BOX]);
    await save({ ...vertical, ...boxesAt(100) });
    expect(rects(state.committed)).toEqual([
      { ...BOX, x: 100 },
      { ...BOX, x: 100 },
    ]);
    expect(links.modified(LOOK_LINK).lines).toEqual([]);
    links.dispose();
  });

  it('is not put in a horizontal project, which is said', async () => {
    const { state, links, put } = await open(undefined, vertical);
    const before = state.committed;
    await expect(put()).rejects.toThrow(VERTICAL_ONLY);
    expect(state.committed).toBe(before);
    links.dispose();
  });

  it('that was a horizontal one leaves the horizontal project at the version before, and says so once', async () => {
    const { folder, state, links, told, put, emit } = await open(undefined);
    await put();
    const before = state.committed;
    await emit(vertical);
    await emit({ ...vertical, accent: '#445566' });
    expect(state.committed).toBe(before);
    expect(told).toEqual([
      `The style folder "my-look" was not put in the project. ${VERTICAL_ONLY}`,
    ]);
    expect(applyFolderChanges(links, state, folder.state)).toBe(VERTICAL_ONLY);
    editClip(state, comboOf(state.committed).id, (clip) => ({
      ...clip,
      options: { ...clip.options, size: 44 },
    }));
    expect(links.modified(LOOK_LINK)).toEqual({ items: [], lines: [] });
    links.dispose();
  });
});

describe('the playfield of a vertical look folder', () => {
  const A = { x: 80, y: 446, width: 920, height: 690 };
  const B = { x: 200, y: 800, width: 640, height: 480 };
  const MOVED = { x: 0, y: 0, width: 400, height: 300 };
  const at = (playfield: LayoutSpec['playfield'], more: Partial<LayoutSpec> = {}) => ({
    shape: 'vertical' as const,
    ...(playfield === undefined ? {} : { playfield }),
    ...more,
  });
  const plays = ({ timeline }: StudioProject) => playfieldClipsOf(timeline);
  const boxes = (project: StudioProject) => plays(project).map(({ transform }) => transform.rect);
  const LINE = 'Playfield: position and size';

  async function opened() {
    const made = await open('vertical', at(A));
    const before = made.state.committed;
    await made.put();
    return { ...made, before };
  }
  function move({ state }: Awaited<ReturnType<typeof opened>>, index = 0): void {
    const { id } = plays(state.committed)[index]!;
    editClip(state, id, (clip) => ({
      ...clip,
      transform: { ...clip.transform, rect: MOVED },
    }));
  }

  it('goes with a new version, alone and with the styles, without a step of its own', async () => {
    const { state, links, emit, save, before } = await opened();
    expect(boxes(state.committed)).toEqual([A]);
    await save(at(B, { accent: '#445566' }));
    expect(boxes(state.committed)).toEqual([B]);
    await emit(at({ ...B, x: 10 }, { accent: '#445566' }));
    expect(boxes(state.committed)).toEqual([{ ...B, x: 10 }]);
    expect(links.modified(LOOK_LINK).lines).toEqual([]);
    state.undo();
    expect(state.committed.timeline).toEqual(before.timeline);
    links.dispose();
  });

  it('goes to its usual place when the file no longer says one', async () => {
    const { state, links, emit } = await opened();
    await emit(at(undefined));
    expect(boxes(state.committed)).toEqual([null]);
    expect(links.modified(LOOK_LINK).lines).toEqual([]);
    links.dispose();
  });

  it('stays where the person moved it, which is listed, until Apply folder changes', async () => {
    const made = await opened();
    const { folder, state, links, emit } = made;
    move(made);
    expect(links.modified(LOOK_LINK).lines).toEqual([LINE]);
    await emit(at(B));
    expect(boxes(state.committed)).toEqual([MOVED]);
    expect(links.modified(LOOK_LINK).lines).toEqual([LINE]);
    expect(applyFolderChanges(links, state, folder.state)).toBeNull();
    expect(boxes(state.committed)).toEqual([B]);
    expect(links.modified(LOOK_LINK).lines).toEqual([]);
    state.undo();
    expect(boxes(state.committed)).toEqual([MOVED]);
    links.dispose();
  });

  it('is not moved by a box of another height, which is drawn the same', async () => {
    const { state, links, emit } = await opened();
    const { id } = plays(state.committed)[0]!;
    editClip(state, id, (clip) => ({
      ...clip,
      transform: { ...clip.transform, rect: { ...A, height: 400 } },
    }));
    expect(links.modified(LOOK_LINK).lines).toEqual([]);
    await emit(at(B));
    expect(boxes(state.committed)).toEqual([B]);
    expect(links.modified(LOOK_LINK).lines).toEqual([]);
    links.dispose();
  });

  it('is each clip’s own where the play is cut', async () => {
    const made = await opened();
    const { state, links, emit } = made;
    const { id, start } = plays(state.committed)[0]!;
    await state.edit({ op: 'split', clips: [id], at: start + 2000, alone: true });
    expect(boxes(state.committed)).toEqual([A, A]);
    move(made, 1);
    await emit(at(B));
    expect(boxes(state.committed)).toEqual([B, MOVED]);
    expect(links.modified(LOOK_LINK).lines).toEqual([LINE]);
    links.dispose();
  });

  it('keeps the keyframes of the person and moves its box, as with an element', async () => {
    const { state, links, emit } = await opened();
    const { id } = plays(state.committed)[0]!;
    const position = {
      value: [0, 0] as [number, number],
      keys: [{ id: 'k1', at: 0, value: [40, 0] as [number, number], curve: 'hold' as const }],
    };
    editClip(state, id, (clip) => ({ ...clip, transform: { ...clip.transform, position } }));
    await emit(at(B));
    expect(boxes(state.committed)).toEqual([B]);
    expect(plays(state.committed)[0]!.transform.position).toEqual(position);
    links.dispose();
  });

  it('is left alone once the project has another look', async () => {
    const { state, links, emit } = await opened();
    const other = studioProjectIn(new LookFolder().save(spec()));
    const timeline = { ...other.timeline, shape: 'vertical' as const };
    state.commit({ ...other, timeline }, 'Other');
    const before = boxes(state.committed);
    await emit(at(B));
    expect(boxes(state.committed)).toEqual(before);
    expect(links.modified(LOOK_LINK).lines).toEqual([]);
    links.dispose();
  });

  it('is written to the folder as the project has it', async () => {
    const made = await opened();
    const { folder, state, links, emit } = made;
    const written: LayoutPreset[] = [];
    const invoke = async (_channel: string, { preset }: { preset: LayoutPreset }) => {
      written.push(preset);
      return { ok: true, value: { status: 'cancelled' } };
    };
    (globalThis as unknown as { window: unknown }).window = { ord: { invoke } };
    const parts = async () => ({
      tracks: layoutPresetTracksOf(
        state.committed.timeline,
        state.editContext().facts.first.play.start,
        () => null,
      ),
    });
    const input = { state, links, parts, appVersion: () => '1.0.0' };
    const saved = async () => {
      await saveLayout(input as unknown as Parameters<typeof saveLayout>[0], folder.state);
      return presetToLookFolder(written.at(-1)!).layout.playfield;
    };
    await emit(at(B));
    expect(await saved()).toEqual(B);
    move(made);
    expect(await saved()).toEqual(MOVED);
    delete (globalThis as unknown as { window?: unknown }).window;
    links.dispose();
  });

  it('is nothing a horizontal look says', async () => {
    const made = await open(undefined);
    await made.put();
    move({ ...made, before: made.state.committed });
    expect(made.links.modified(LOOK_LINK).lines).toEqual([]);
    made.links.dispose();
  });
});

describe('Save to layout preset', () => {
  afterEach(() => {
    delete (globalThis as unknown as { window?: unknown }).window;
  });

  async function saveIn(shape: 'vertical' | undefined, layout: Partial<LayoutSpec>) {
    const { state, links, folder } = await open(shape, layout);
    const written: LayoutPreset[] = [];
    const ord = {
      invoke: async (_channel: string, { preset }: { preset: LayoutPreset }) => {
        written.push(preset);
        return { ok: true, value: { status: 'cancelled' } };
      },
    };
    (globalThis as unknown as { window: unknown }).window = { ord };
    const input = { state, links, parts: async () => ({}), appVersion: () => '1.0.0' };
    await saveLayout(input as unknown as Parameters<typeof saveLayout>[0], folder.state);
    links.dispose();
    return written.map((preset) => preset.shape);
  }

  it('writes the look into a folder of the project’s shape', async () => {
    expect(await saveIn('vertical', { shape: 'vertical' })).toEqual(['vertical']);
    expect(await saveIn(undefined, {})).toEqual([undefined]);
  });
});

describe('what a new look folder starts from', () => {
  const saved = (
    id: string,
    name: string,
    shape: 'horizontal' | 'vertical',
  ): StoredLayoutPreset => ({
    id,
    modifiedAt: 0,
    layoutPreset: layoutPresetOfShape(newLayoutPreset(name, {}, '1.0.0', null), shape),
  });
  const mine = [saved('1', 'Wide', 'horizontal'), saved('2', 'Tall', 'vertical')];
  const horizontal = studioProjectIn(new LookFolder().save(spec())).timeline;
  const vertical = { shape: 'vertical' as const, ...horizontal };
  const labels = (timeline: typeof horizontal): string[] =>
    startOptions(mine, timeline).map(({ label }) => label);

  it('lists no vertical look in a horizontal project', () => {
    expect(labels(horizontal)).toContain('Built-in · Arc');
    expect(labels(horizontal).filter((label) => label.startsWith('Mine'))).toEqual(['Mine · Wide']);
    expect(labels(horizontal).filter((label) => label.includes('Vertical'))).toEqual([]);
  });

  it('lists only vertical looks in a vertical project', () => {
    const listed = labels(vertical);
    expect(listed).toContain('Built-in · Arc Vertical');
    expect(listed.filter((label) => label.startsWith('Built-in'))).toHaveLength(7);
    expect(listed.every((label) => !/^Built-in(?!.*Vertical)/.test(label))).toBe(true);
    expect(listed.filter((label) => label.startsWith('Mine'))).toEqual(['Mine · Tall']);
  });

  it('gives the project as it looks now the shape of the project', () => {
    const shapeIn = (timeline: typeof horizontal): LayoutPreset['shape'] =>
      projectSource({}, '1.0.0', timeline).preset.shape;
    expect(shapeIn(vertical)).toBe('vertical');
    expect(shapeIn(horizontal)).toBeUndefined();
  });
});
