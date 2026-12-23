// A look folder in a vertical (9:16) project: a horizontal look is made smaller, now and at every
// version after, once the skins that say how are read; a vertical one is for vertical projects only.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PLACES } from '../../../test-support/look-follow-fixtures.ts';
import type { LayoutSpec, VersionSpec } from '../../../test-support/look-follow-fixtures.ts';
import { until } from '../../../test-support/timing.ts';
import { layoutPresetOfShape } from '@ord/core';
import type { LayoutPreset, StoredLayoutPreset, StyleFolderState } from '@ord/core';
import { layoutPresetTracksOf, playfieldClipsOf } from '@ord/core/edit';
import { presetToLookFolder } from '@ord/core/style-folders';
import { newLayoutPreset } from '../src/layout-presets/layout-preset-look.ts';
import { PresetFitter } from '../src/layout-presets/fit-preset.ts';
import { putLookIn } from '../src/layout-presets/look-put-in.ts';
import { applyFolderChanges } from '../src/layout-presets/look-steps.ts';
import { SkinBoxes } from '../src/layout-presets/skin-boxes.ts';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import type { LookFit } from '../src/project/look-fit.ts';
import type { StudioProject } from '../src/project/project.ts';
import { IpcCallError } from '../src/ipc.ts';
import { StyleLinks } from '../src/project/style-links.ts';
import type { ProjectMark } from '../src/project/style-links.ts';
import { currentStyles, setInstalledPacks } from '../src/render/pack/installed-packs.ts';
import { lookRow, saveLayout } from '../src/studio/layout-presets/look-folder-row.ts';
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
import { allOf, installFakeDom } from './fake-dom.ts';
import type { FakeElement } from './fake-dom.ts';
import { settle } from './style-folder-fixtures.ts';

const toast = vi.hoisted(() => vi.fn());
vi.mock('../src/ui/toast.ts', async (original) => ({
  ...(await original<object>()),
  showToast: toast,
}));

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
/** Where 56 % of the horizontal frame, in the middle of the vertical one, has the box at `x`. */
const smaller = (x: number) => ({
  x: x * 0.5625,
  y: 40 * 0.5625 + 656.25,
  width: 450,
  height: 168.75,
});

/** What makes looks smaller, with skins that are read when `read` is called, or cannot be. */
function skinnedFit(readAtOnce = true) {
  const fitter = new PresetFitter(
    new SkinBoxes(async () => {
      throw new Error('no skin is asked for');
    }),
    currentStyles,
  );
  let isRead = readAtOnce;
  let release = (): void => {};
  const reading = new Promise<void>((resolve) => (release = resolve));
  const unread: string[] = [];
  const fit: LookFit = {
    prepare: vi.fn<LookFit['prepare']>(async (look, timeline) => {
      if (!isRead) await reading;
      await fitter.prepare(look, timeline, []);
    }),
    partsFor: (look, timeline) => {
      const fitted = isRead ? fitter.partsFor(look, timeline, []) : null;
      if (fitted === null) return null;
      const combos = (look.parts.tracks?.video ?? []).flatMap((track) =>
        'clips' in track ? track.clips.filter(({ type }) => type === 'combo') : [],
      );
      const unplaced = new Set(unread.length === 0 ? [] : combos.map(({ id }) => id));
      return { ...fitted, unreadSkins: unread, unplaced };
    },
    withPictures: (tracks, timeline) => fitter.withPictures(tracks, timeline),
  };
  const read = (): void => {
    isRead = true;
    release();
  };
  return { fit, read, unread };
}

const ofShape = (project: StudioProject, shape: 'vertical' | undefined): StudioProject =>
  shape === undefined ? project : { ...project, timeline: { shape, ...project.timeline } };

/** A project drawn in one folder, and another folder of `layout` that is new to it. */
async function open(
  shape: 'vertical' | undefined,
  layout: Partial<LayoutSpec> = {},
  skins = skinnedFit(),
) {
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
  links.fitWith(skins.fit);
  await settle();
  const shrunk = vi.fn();
  const put = () => {
    links.adopt(folder.state);
    return putLookIn({
      links,
      state,
      folder: folder.state,
      label: 'Open style folder',
      mark: links.here(),
      prefs: DEFAULT_PREFS as never,
      shrunk,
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
  return { folder, link, state, links, told, shrunk, put, emit, save };
}

const rects = (project: StudioProject) => [
  comboOf(project).transform.rect,
  ppOf(project).transform.rect,
];
const both = (x: number) => [smaller(x), smaller(x)];

beforeEach(() => setInstalledPacks([]));
afterEach(() => setInstalledPacks([]));

describe('a horizontal look folder in a vertical project', () => {
  it('is made smaller when it is put in, and stays so at every version after', async () => {
    const { state, links, shrunk, put, save } = await open('vertical');
    const before = state.committed;
    expect(await put()).toBe('done');
    expect(shrunk).toHaveBeenCalledExactlyOnceWith([]);
    expect(rects(state.committed)).toEqual(both(1100));
    expect(comboOf(state.committed).anchor).toBe('center');
    expect(state.committed.timeline.video[0]!.name).toBe('Blurred background');
    expect(links.modified(LOOK_LINK).lines).toEqual([]);
    await save({ accent: '#445566' });
    expect(comboOf(state.committed).theme.accent).toBe('#445566');
    expect(rects(state.committed)).toEqual(both(1100));
    await save({ accent: '#445566', ...boxesAt(500) });
    expect(rects(state.committed)).toEqual(both(500));
    await save({ accent: '#778899', ...boxesAt(500) });
    expect(rects(state.committed)).toEqual(both(500));
    expect(links.modified(LOOK_LINK).lines).toEqual([]);
    state.undo();
    expect(state.committed.timeline).toEqual(before.timeline);
    links.dispose();
  });

  it('stays as small when only the natural size of a style changes', async () => {
    const { folder, link, state, links, put } = await open('vertical');
    await put();
    for (const box of [300, 260]) {
      const wide = spec();
      for (const place of PLACES) wide.places[place].box = box;
      const { n } = folder.save(wide);
      link.emit(folder.state);
      await until(() => comboOf(state.committed).styleId === folder.draft('styles/combo', n), {
        what: `version ${n} drawn`,
      });
      await settle();
      expect(rects(state.committed)).toEqual(both(1100));
      expect(links.modified(LOOK_LINK).lines).toEqual([]);
    }
    links.dispose();
  });

  it('keeps what the person moved, and Apply folder changes puts it at 56% again', async () => {
    const { folder, state, links, put, save } = await open('vertical');
    await put();
    const moved = { x: 10, y: 10, width: 450, height: 168.75 };
    editClip(state, comboOf(state.committed).id, (clip) => ({
      ...clip,
      transform: { ...clip.transform, rect: moved },
    }));
    expect(links.modified(LOOK_LINK).lines).toEqual(['Combo: position and size']);
    await save(boxesAt(500));
    expect(rects(state.committed)).toEqual([moved, smaller(500)]);
    expect(links.modified(LOOK_LINK).lines).toEqual(['Combo: position and size']);
    expect(applyFolderChanges(links, state, folder.state)).toBeNull();
    expect(rects(state.committed)).toEqual(both(500));
    expect(links.modified(LOOK_LINK).lines).toEqual([]);
    links.dispose();
  });

  it('changes nothing until the skin is read, then all of it in one step', async () => {
    const skins = skinnedFit(false);
    const { state, links, put } = await open('vertical', {}, skins);
    const before = state.committed;
    const answer = put();
    await until(() => vi.mocked(skins.fit.prepare).mock.calls.length > 0, { what: 'a skin asked' });
    await settle();
    expect(state.committed).toBe(before);
    skins.read();
    expect(await answer).toBe('done');
    expect(rects(state.committed)).toEqual(both(1100));
    expect(state.undoLabel).toBe('Open style folder');
    links.dispose();
  });

  it('is put in with a note when a skin cannot be read, and lists all but the places that skin gives', async () => {
    const skins = skinnedFit();
    skins.unread.push('Mine');
    const { state, links, told, shrunk, put, save } = await open('vertical', {}, skins);
    await put();
    const note = 'the skin “Mine” could not be read, so its elements were not scaled down';
    expect(shrunk).toHaveBeenCalledExactlyOnceWith([note]);
    for (const { id } of [comboOf(state.committed), ppOf(state.committed)]) {
      editClip(state, id, (clip) => ({
        ...clip,
        transform: { ...clip.transform, rect: { ...BOX, x: 0 } },
      }));
    }
    expect(links.modified(LOOK_LINK).lines).toEqual(['pp counter: position and size']);
    editClip(state, comboOf(state.committed).id, (clip) => ({
      ...clip,
      options: { ...clip.options, size: 44 },
    }));
    expect(links.modified(LOOK_LINK).items).toEqual(['options.size', 'place']);
    await save({ accent: '#445566' });
    await save({ accent: '#778899' });
    expect(told).toEqual([`The style folder "my-look": ${note}.`]);
    expect(ppOf(state.committed).theme.accent).toBe('#778899');
    links.dispose();
  });

  it('waits for the studio, which makes it smaller, when its project is opened', async () => {
    const { folder, link, state, links, put } = await open('vertical');
    await put();
    links.dispose();
    folder.save(spec(boxesAt(500)));
    link.control.known = true;
    const later = new StyleLinks(() => 'p1', link.port);
    later.attach(state);
    later.sync(false);
    await until(() => later.states().length === 1, { what: 'the link known' });
    await settle();
    expect(rects(state.committed)).toEqual(both(1100));
    expect(comboOf(state.committed).styleId).toBe(folder.draft('styles/combo', 1));
    later.fitWith(skinnedFit().fit);
    await until(() => comboOf(state.committed).styleId === folder.draft('styles/combo', 2), {
      what: 'version 2 drawn',
    });
    expect(rects(state.committed)).toEqual(both(500));
    later.dispose();
  });
});

describe('a look folder that changes its shape while a vertical project follows it', () => {
  const vertical = { shape: 'vertical' as const };
  const picture = { ...vertical, horizontalPicture: true as const };
  const CHANGES: [string, Partial<LayoutSpec>, Partial<LayoutSpec>][] = [
    ['from horizontal to vertical', {}, vertical],
    ['from horizontal to vertical with a horizontal picture', {}, picture],
    ['from vertical to horizontal', vertical, {}],
    ['when it takes a horizontal picture', vertical, picture],
    ['when it gives up its horizontal picture', picture, vertical],
  ];
  const QUIET = { items: [], lines: [], reshaped: false };
  const playOf = ({ timeline }: StudioProject) =>
    timeline.video.flatMap(({ clips }) => clips).find(({ kind }) => kind === 'playfield')!.transform
      .rect;
  const hasBackdrop = ({ timeline }: StudioProject): boolean =>
    timeline.video.some(({ id }) => id === 'vertical-backdrop');
  type Opened = Awaited<ReturnType<typeof open>>;
  const foldersOf = ({ state }: Opened) =>
    new LookFolders({ state, prefs: () => DEFAULT_PREFS } as unknown as ConstructorParameters<
      typeof LookFolders
    >[0]) as unknown as {
      open(links: StyleLinks): Promise<void>;
      use(links: StyleLinks, folder: StyleFolderState, mark: ProjectMark): Promise<void>;
    };
  const openAgain = async (opened: Opened): Promise<void> => {
    const { links, folder } = opened;
    await foldersOf(opened).use(links, folder.state, links.here());
    await settle();
  };
  const chooseAgain = async (opened: Opened): Promise<void> => {
    const { links, folder } = opened;
    const invoke = async () => ({ ok: true, value: { status: 'linked', state: folder.state } });
    (globalThis as unknown as { window: unknown }).window = { ord: { invoke } };
    await foldersOf(opened).open(links);
    delete (globalThis as unknown as { window?: unknown }).window;
    await settle();
  };
  /** Another shape, whose styles, colours, options and places are others too. */
  const emitOther = async ({ folder, link }: Opened, to: Partial<LayoutSpec>): Promise<void> => {
    const other = spec({ ...to, accent: '#445566', sizes: { 'styles/pp': 30 }, ...boxesAt(100) });
    for (const place of PLACES) other.places[place] = { ...other.places[place], box: 320 };
    folder.save(other);
    link.emit(folder.state);
    await settle();
  };
  /** The same look put in a project that did not hold the folder. */
  async function fresh(to: Partial<LayoutSpec>) {
    const opened = await open('vertical', to);
    await emitOther(opened, to);
    await opened.put();
    opened.links.dispose();
    const { committed } = opened.state;
    return { play: playOf(committed), rects: rects(committed), backdrop: hasBackdrop(committed) };
  }

  describe.each(CHANGES)('%s', (_name, from, to) => {
    it('is not taken at all, and followed again once it goes back', async () => {
      const opened = await open('vertical', from);
      const { folder, state, links, told, put, save } = opened;
      await put();
      editClip(state, comboOf(state.committed).id, (clip) => ({
        ...clip,
        options: { ...clip.options, size: 44 },
      }));
      const steps = state.projects;
      await emitOther(opened, to);
      expect(state.projects.every((project, index) => project === steps[index])).toBe(true);
      expect(links.modified(LOOK_LINK)).toEqual({ ...QUIET, reshaped: true });
      expect(links.states()).toHaveLength(1);
      // An edit made meanwhile draws nothing in the version that is not taken.
      editClip(state, ppOf(state.committed).id, (clip) => ({
        ...clip,
        options: { ...clip.options, size: 55 },
      }));
      await settle();
      expect(ppOf(state.committed).styleId).toBe(folder.draft('styles/pp', 1));
      expect(folder.told).toEqual([1]);
      await save({ ...from, accent: '#778899' });
      expect(links.modified(LOOK_LINK).reshaped).toBe(false);
      expect(ppOf(state.committed).theme.accent).toBe('#778899');
      expect(told).toEqual([]);
      links.dispose();
    });

    it.each([
      ['Open again', openAgain],
      ['Open style folder…', chooseAgain],
    ])('is put in whole by %s, as one step', async (_how, again) => {
      const opened = await open('vertical', from);
      const { folder, state, links, put, save } = opened;
      await put();
      const first = state.projects;
      await emitOther(opened, to);
      const before = state.committed;
      await again(opened);
      expect(state.undoLabel).toBe('Open style folder');
      const { committed } = state;
      const now = {
        play: playOf(committed),
        rects: rects(committed),
        backdrop: hasBackdrop(committed),
      };
      expect(now).toEqual(await fresh(to));
      expect(links.modified(LOOK_LINK)).toEqual(QUIET);
      await save({ ...to, accent: '#778899', ...boxesAt(100) });
      expect(ppOf(state.committed).theme.accent).toBe('#778899');

      // The steps before have the version they had, whatever the folder saves in the new shape.
      state.undo();
      expect(state.committed).toBe(before);
      expect(links.modified(LOOK_LINK)).toEqual({ ...QUIET, reshaped: true });
      await settle();
      expect(folder.applied!.number).toBe(1);
      folder.save(spec({ ...to, accent: '#998877' }));
      opened.link.emit(folder.state);
      await settle();
      expect(state.committed).toBe(before);
      expect(first.every((project) => state.projects.includes(project))).toBe(true);
      expect(links.modified(LOOK_LINK)).toEqual({ ...QUIET, reshaped: true });
      state.redo();
      await settle();
      expect(folder.applied!.number).toBe(4);
      expect(links.modified(LOOK_LINK)).toEqual(QUIET);
      expect(ppOf(state.committed).theme.accent).toBe('#998877');
      state.undo();
      await again(opened);
      expect(ppOf(state.committed).theme.accent).toBe('#998877');
      expect(links.modified(LOOK_LINK)).toEqual(QUIET);
      state.undo();
      expect(state.committed).toBe(before);
      links.dispose();
    });
  });

  describe('after Open again was undone', () => {
    const V = { ...vertical, accent: '#445566', ...boxesAt(100) };
    async function again() {
      const opened = await open('vertical');
      await opened.put();
      const before = opened.state.committed;
      await opened.emit(V);
      await openAgain(opened);
      return { ...opened, before };
    }
    /** The project left as `project` and opened again, by a page that knows only what the folder's record says. */
    async function reopened(folder: LookFolder, project: StudioProject) {
      const state = studioState(project);
      const link = lookPort(folder);
      const links = new StyleLinks(() => 'p1', link.port);
      links.fitWith(skinnedFit().fit);
      links.attach(state);
      links.sync(false);
      await settle();
      return { link, folder, state, links } as unknown as Opened;
    }
    const RUNS: [string, (folder: LookFolder, shown: Partial<LayoutSpec>) => LookFolder][] = [
      ['in the same run', (folder) => folder],
      ['in a later run', (folder, shown) => folder.restarted(spec(shown))],
    ];

    describe.each(RUNS)('and the project is left and opened again %s', (_run, later) => {
      it('leaves the project as it is, and offers Open again', async () => {
        const { folder, state, links, before } = await again();
        state.undo();
        await settle();
        links.dispose();
        const next = await reopened(later(folder, V), state.committed);
        expect(next.state.committed).toBe(before);
        expect(next.links.modified(LOOK_LINK)).toEqual({ ...QUIET, reshaped: true });
        // The version of the record is told again also when the folder lists it no longer.
        await openAgain(next);
        expect(next.links.modified(LOOK_LINK)).toEqual(QUIET);
        next.state.undo();
        await settle();
        expect(next.state.committed).toBe(before);
        expect(next.folder.applied).toMatchObject({ number: 1, styles: folder.applied!.styles });
        expect(next.links.modified(LOOK_LINK)).toEqual({ ...QUIET, reshaped: true });
        next.links.dispose();
        const last = await reopened(next.folder, next.state.committed);
        expect(last.state.committed).toBe(before);
        last.links.dispose();
      });

      it('follows the new shape when the step was done again before', async () => {
        const { folder, state, links } = await again();
        state.undo();
        await settle();
        state.redo();
        await settle();
        links.dispose();
        const next = await reopened(later(folder, V), state.committed);
        expect(next.links.modified(LOOK_LINK)).toEqual(QUIET);
        next.folder.save(spec({ ...V, accent: '#998877' }));
        next.link.emit(next.folder.state);
        await settle();
        expect(ppOf(next.state.committed).theme.accent).toBe('#998877');
        next.links.dispose();
      });

      it('leaves the project as it is when the new shape was saved in between', async () => {
        const { folder, state, links, emit, before } = await again();
        state.undo();
        await emit({ ...V, accent: '#998877' });
        expect(state.committed).toBe(before);
        links.dispose();
        const next = await reopened(later(folder, { ...V, accent: '#998877' }), state.committed);
        expect(next.state.committed).toBe(before);
        expect(next.links.modified(LOOK_LINK)).toEqual({ ...QUIET, reshaped: true });
        next.links.dispose();
      });

      it('follows the old shape when that was saved in between, and has the new one after a redo', async () => {
        const { folder, state, links, emit } = await again();
        const done = state.committed;
        state.undo();
        await emit({ accent: '#998877' });
        expect(ppOf(state.committed).theme.accent).toBe('#998877');
        expect(folder.applied!.number).toBe(3);
        links.dispose();
        const next = await reopened(later(folder, { accent: '#998877' }), state.committed);
        expect(next.links.modified(LOOK_LINK)).toEqual(QUIET);
        expect(rects(next.state.committed)).toEqual(both(1100));
        next.links.dispose();
        state.redo();
        expect(state.committed).toBe(done);
      });
    });

    it('goes back one version for each change of shape that is undone', async () => {
      const opened = await again();
      const { folder, state, links, emit, before } = opened;
      const second = state.committed;
      await emit({ ...picture, accent: '#998877' });
      await openAgain(opened);
      const third = state.committed;
      state.undo();
      await settle();
      expect(state.committed).toBe(second);
      expect(folder.applied!.number).toBe(2);
      expect(links.modified(LOOK_LINK).reshaped).toBe(true);
      state.undo();
      await settle();
      expect(state.committed).toBe(before);
      expect(folder.applied!.number).toBe(1);
      expect(links.modified(LOOK_LINK).reshaped).toBe(true);
      state.redo();
      state.redo();
      await settle();
      expect(state.committed).toBe(third);
      expect(folder.applied!.number).toBe(3);
      expect(links.modified(LOOK_LINK)).toEqual(QUIET);
      // The step is gone for good once another is made in its place.
      state.undo();
      state.undo();
      state.commit({ ...state.committed }, 'Other');
      await emit({ accent: '#112233' });
      expect(ppOf(state.committed).theme.accent).toBe('#112233');
      expect(folder.applied!.number).toBe(4);
      links.dispose();
    });

    it.each([
      ['told', false, 1],
      ['not told', true, 2],
    ])(
      'leaves the project as it is when the undo comes while a new version is being put in, the main process %s of it',
      async (_name, fails, number) => {
        const { link, folder, state, links, before } = await again();
        link.control.failApplied = fails;
        let release = (): void => {};
        link.control.holdDrafts = new Promise((resolve) => (release = resolve));
        folder.save(spec({ ...V, accent: '#998877' }));
        link.emit(folder.state);
        state.undo();
        release();
        await settle();
        expect(state.committed).toBe(before);
        expect(links.modified(LOOK_LINK)).toEqual({ ...QUIET, reshaped: true });
        expect(folder.applied!.number).toBe(number);
        links.dispose();
      },
    );

    it('is told again when the main process could not be told', async () => {
      const { link, folder, state, links } = await again();
      link.control.failApplied = true;
      state.undo();
      await settle();
      expect(folder.applied!.number).toBe(2);
      expect(links.modified(LOOK_LINK).reshaped).toBe(true);
      link.control.failApplied = false;
      link.emit(folder.state);
      await settle();
      expect(folder.applied!.number).toBe(1);
      links.dispose();
    });

    it('is as safe when the main process has let go of the earlier version', async () => {
      const { link, folder, state, links, emit, before } = await again();
      const done = state.committed;
      const { applied } = link.port;
      link.port.applied = async (own, number, ...rest) => {
        if (number === 1) throw new IpcCallError('BAD_REQUEST', 'That version is not listed.');
        return applied!(own, number, ...rest);
      };
      state.undo();
      await emit({ ...V, accent: '#998877' });
      expect(state.committed).toBe(before);
      expect(links.modified(LOOK_LINK)).toEqual({ ...QUIET, reshaped: true });
      expect(folder.applied!.number).toBe(2);
      state.redo();
      expect(state.committed).toBe(done);
      await settle();
      expect(ppOf(state.committed).theme.accent).toBe('#998877');
      links.dispose();
    });

    it('keeps the version the project has when the history is started again', async () => {
      const { folder, state, links, emit } = await again();
      state.reset(state.committed, true);
      await emit({ ...V, accent: '#998877' });
      expect(ppOf(state.committed).theme.accent).toBe('#998877');
      expect(folder.applied!.number).toBe(3);
      links.dispose();
    });

    it('does not count for the first opening, which the folder stays told of', async () => {
      const { folder, state, links, put, emit } = await open('vertical');
      const before = state.committed;
      await put();
      state.undo();
      await emit(V);
      expect(state.committed).toBe(before);
      expect(links.modified(LOOK_LINK)).toEqual(QUIET);
      expect(folder.told).toEqual([1]);
      links.dispose();
    });
  });

  it('is told to be in the new shape when the main process could not be told of the step', async () => {
    const opened = await open('vertical', vertical);
    const { link, state, links, put, emit } = opened;
    await put();
    await emit(picture);
    link.control.failApplied = true;
    const drawn: boolean[] = [];
    links.onChange(() => drawn.push(links.modified(LOOK_LINK).reshaped));
    await openAgain(opened);
    expect(drawn.at(-1)).toBe(false);
    expect(hasBackdrop(state.committed)).toBe(true);
    links.dispose();
  });

  it('keeps the link when Open again is refused', async () => {
    const opened = await open('vertical', vertical);
    const { folder, state, links, put, emit } = opened;
    await put();
    await emit({});
    const { timeline } = state.committed;
    const video = timeline.video.map((track) => ({ ...track, locked: true }));
    state.commit({ timeline: { ...timeline, video } }, 'Lock');
    toast.mockClear();
    await openAgain(opened);
    expect(toast.mock.calls).toEqual([[expect.stringMatching(/locked/), 'error']]);
    expect(folder.stopped).toEqual([]);
    expect(links.modified(LOOK_LINK).reshaped).toBe(true);
    expect(state.undoLabel).toBe('Lock');
    links.dispose();
  });

  it('says so in its row, with Open again in place of what it does with changes', async () => {
    installFakeDom();
    const { state, links, put, emit } = await open('vertical', vertical);
    await put();
    editClip(state, comboOf(state.committed).id, (clip) => ({
      ...clip,
      options: { ...clip.options, size: 44 },
    }));
    const openedAgain = vi.fn(async () => {});
    const shown = (): (string | null)[] => {
      const input = { links, state, openAgain: openedAgain };
      const row = lookRow(
        input as unknown as Parameters<typeof lookRow>[0],
        links.states()[0]!,
      ) as unknown as FakeElement;
      const names = ['reshaped', 'open-again', 'modified', 'apply', 'save-layout'];
      allOf(row, '[data-studio="folder-open-again"]')[0]?.click();
      return names.filter((name) => allOf(row, `[data-studio="folder-${name}"]`).length > 0);
    };
    expect(shown()).toEqual(['modified', 'apply', 'save-layout']);
    await emit({});
    expect(shown()).toEqual(['reshaped', 'open-again']);
    expect(openedAgain).toHaveBeenCalledExactlyOnceWith(links.states()[0]);
    links.dispose();
  });

  it('leaves the pictures, places and elements of the person alone in Apply folder changes', async () => {
    const { folder, state, links, put } = await open('vertical');
    await put();
    const { timeline } = state.committed;
    const pp = ppOf(state.committed);
    const own = { ...pp, id: 'own-pp' };
    const moved = { x: 0, y: 0, width: 500, height: 375 };
    const video = timeline.video
      .filter(({ id }) => id !== 'vertical-backdrop' && id !== 'vertical-title')
      .map((track) => ({
        ...track,
        clips: track.clips.map((clip) =>
          clip.kind === 'playfield'
            ? { ...clip, transform: { ...clip.transform, rect: moved } }
            : clip,
        ),
      }));
    const row = {
      ...video.find(({ clips }) => clips.includes(pp))!,
      id: 'own',
      group: null,
      clips: [own],
      transitions: [],
    };
    const mine = { ...timeline, video: [...video, row] } as typeof timeline;
    const made = state.commit({ timeline: mine }, 'Mine');
    expect(made).toEqual({ ok: true, label: 'Mine' });
    editClip(state, comboOf(state.committed).id, (clip) => ({
      ...clip,
      transform: { ...clip.transform, rect: BOX },
    }));
    const tracks = state.committed.timeline.video.map(({ id }) => id);
    expect(applyFolderChanges(links, state, folder.state)).toBeNull();
    expect(rects(state.committed)).toEqual(both(1100));
    expect(state.committed.timeline.video.map(({ id }) => id)).toEqual(tracks);
    expect(playOf(state.committed)).toEqual(moved);
    expect(state.committed.timeline.video.at(-1)!.clips).toEqual([own]);
    links.dispose();
  });
});

describe('waiting for the skin', () => {
  it('reads the skin of the version applied before too', async () => {
    const skins = skinnedFit();
    const { links, put, save } = await open('vertical', {}, skins);
    await put();
    const prepare = vi.mocked(skins.fit.prepare);
    await settle();
    prepare.mockClear();
    await save({ accent: '#445566' });
    const accents = prepare.mock.calls.map(([look]) => {
      const tracks = look.parts.tracks!.video.flatMap((track) =>
        'clips' in track ? track.clips : [],
      );
      return tracks[0]!.theme.accent;
    });
    expect(accents).toEqual(expect.arrayContaining(['#112233', '#445566']));
    links.dispose();
  });

  it('makes no step in a project that was left meanwhile', async () => {
    const skins = skinnedFit(false);
    const { folder, state, links, put } = await open('vertical', {}, skins);
    const answer = put();
    await until(() => vi.mocked(skins.fit.prepare).mock.calls.length > 0, { what: 'a skin asked' });
    const other = ofShape(studioProjectIn(new LookFolder().save(spec())), 'vertical');
    state.reset(other);
    const before = state.committed;
    skins.read();
    expect(await answer).toBe('left');
    expect(state.committed).toBe(before);
    expect(folder.stopped).toEqual([LOOK_LINK]);
    links.dispose();
  });

  it('draws the row again once the skin is read, with what is modified', async () => {
    const skins = skinnedFit();
    const { link, state, links, put } = await open('vertical', {}, skins);
    await put();
    links.dispose();
    editClip(state, comboOf(state.committed).id, (clip) => ({
      ...clip,
      options: { ...clip.options, size: 44 },
    }));
    link.control.known = true;
    const late = skinnedFit(false);
    const later = new StyleLinks(() => 'p1', link.port);
    later.fitWith(late.fit);
    later.attach(state);
    later.sync(false);
    await until(() => later.states().length === 1, { what: 'the link known' });
    expect(later.modified(LOOK_LINK).lines).toEqual([]);
    const redraw = vi.fn();
    later.onChange(redraw);
    late.read();
    await until(() => redraw.mock.calls.length > 0, { what: 'a redraw' });
    expect(later.modified(LOOK_LINK).lines).toEqual(['Combo: size']);
    later.dispose();
  });

  it('puts in the version saved meanwhile, whose styles it gets first', async () => {
    const skins = skinnedFit(false);
    const { folder, link, state, links, put } = await open('vertical', {}, skins);
    const answer = put();
    await until(() => vi.mocked(skins.fit.prepare).mock.calls.length > 0, { what: 'a skin asked' });
    let release!: () => void;
    link.control.holdDrafts = new Promise<void>((resolve) => (release = resolve));
    folder.save(spec(boxesAt(500)));
    link.emit(folder.state);
    skins.read();
    await settle();
    release();
    expect(await answer).toBe('done');
    expect(comboOf(state.committed).styleId).toBe(folder.draft('styles/combo', 2));
    expect(rects(state.committed)).toEqual(both(500));
    expect(folder.stopped).toEqual([]);
    links.dispose();
  });
});

describe('a vertical look folder', () => {
  const vertical = { shape: 'vertical' as const };
  const MISFIT =
    'This layout preset is for vertical (9:16) videos, and this project is horizontal.';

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
    expect(toast.mock.calls).toEqual([[MISFIT, 'error']]);
    expect(adopt).not.toHaveBeenCalled();
    expect(folder.stopped).toEqual([LOOK_LINK]);
    links.dispose();
  });

  it('is put in a vertical project as it is', async () => {
    const { state, links, shrunk, put, save } = await open('vertical', vertical);
    await put();
    expect(shrunk).not.toHaveBeenCalled();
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
    await expect(put()).rejects.toThrow(MISFIT);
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
    expect(told).toEqual([`The style folder "my-look" was not put in the project. ${MISFIT}`]);
    expect(applyFolderChanges(links, state, folder.state)).toBe(MISFIT);
    editClip(state, comboOf(state.committed).id, (clip) => ({
      ...clip,
      options: { ...clip.options, size: 44 },
    }));
    expect(links.modified(LOOK_LINK)).toEqual({ items: [], lines: [], reshaped: true });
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
        state.editContext().facts.play.start,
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
    const made = await open('vertical');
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
    const saveAsNew = vi.fn(async () => {});
    const input = { state, links, parts: async () => ({}), appVersion: () => '1.0.0', saveAsNew };
    await saveLayout(input as unknown as Parameters<typeof saveLayout>[0], folder.state);
    links.dispose();
    return { written: written.map((preset) => preset.shape), asNew: saveAsNew.mock.calls.length };
  }

  it('writes the look into a folder of the project’s shape', async () => {
    expect(await saveIn('vertical', { shape: 'vertical' })).toEqual({
      written: ['vertical'],
      asNew: 0,
    });
    expect(await saveIn(undefined, {})).toEqual({ written: [undefined], asNew: 0 });
  });

  it('leaves a horizontal folder as it is in a vertical project, and saves a new layout preset', async () => {
    expect(await saveIn('vertical', {})).toEqual({ written: [], asNew: 1 });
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
  });

  it('lists the vertical ones first in a vertical project, and says which are made smaller', () => {
    expect(labels(vertical)).toContain('Built-in · Arc · shrinks to 56%');
    expect(labels(vertical).filter((label) => label.startsWith('Mine'))).toEqual([
      'Mine · Tall',
      'Mine · Wide · shrinks to 56%',
    ]);
  });

  it('gives the project as it looks now the shape of the project', () => {
    const shapeIn = (timeline: typeof horizontal): LayoutPreset['shape'] =>
      projectSource({}, '1.0.0', timeline).preset.shape;
    expect(shapeIn(vertical)).toBe('vertical');
    expect(shapeIn(horizontal)).toBeUndefined();
  });
});
