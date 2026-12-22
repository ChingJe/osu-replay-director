// A look folder in a vertical (9:16) project: a horizontal look is made smaller, now and at every
// version after, once the skins that say how are read; a vertical one is for vertical projects only.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PLACES } from '../../../test-support/look-follow-fixtures.ts';
import type { LayoutSpec, VersionSpec } from '../../../test-support/look-follow-fixtures.ts';
import { until } from '../../../test-support/timing.ts';
import { layoutPresetOfShape } from '@ord/core';
import type { LayoutPreset, StoredLayoutPreset } from '@ord/core';
import { newLayoutPreset } from '../src/layout-presets/layout-preset-look.ts';
import { PresetFitter } from '../src/layout-presets/fit-preset.ts';
import { putLookIn } from '../src/layout-presets/look-put-in.ts';
import { applyFolder, applyFolderChanges } from '../src/layout-presets/look-steps.ts';
import { SkinBoxes } from '../src/layout-presets/skin-boxes.ts';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import type { LookFit } from '../src/project/look-fit.ts';
import type { StudioProject } from '../src/project/project.ts';
import { StyleLinks } from '../src/project/style-links.ts';
import { currentStyles, setInstalledPacks } from '../src/render/pack/installed-packs.ts';
import {
  RESHAPED_NOTE,
  lookRow,
  saveLayout,
} from '../src/studio/layout-presets/look-folder-row.ts';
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
  const playOf = ({ timeline }: StudioProject) =>
    timeline.video.flatMap(({ clips }) => clips).find(({ kind }) => kind === 'playfield')!.transform
      .rect;
  const trackIds = ({ timeline }: StudioProject): string[] => timeline.video.map(({ id }) => id);
  const ADDED = ['vertical-backdrop', 'vertical-title', 'vertical-player'];
  type Opened = Awaited<ReturnType<typeof open>>;
  const apply = ({ links, state, folder, shrunk }: Opened) =>
    applyFolder({ links, state, folder: folder.state, prefs: DEFAULT_PREFS as never, shrunk });
  /** The same look put in a project that did not follow another shape of it. */
  async function fresh(layout: Partial<LayoutSpec>) {
    const { state, links, put } = await open('vertical', layout);
    await put();
    links.dispose();
    return { play: playOf(state.committed), rects: rects(state.committed) };
  }

  it.each([
    ['from horizontal to vertical', {}, vertical],
    ['from horizontal to vertical with a horizontal picture', {}, picture],
    ['from vertical to horizontal', vertical, {}],
    ['when it takes a horizontal picture', vertical, picture],
    ['when it gives up its horizontal picture', picture, vertical],
  ] as [string, Partial<LayoutSpec>, Partial<LayoutSpec>][])(
    'stays as it is %s, until Apply folder changes puts the whole look in as one step',
    async (_name, from, to) => {
      const opened = await open('vertical', from);
      const { folder, state, links, told, put, emit, save } = opened;
      await put();
      // A text of the person's own.
      const { timeline } = state.committed;
      const own = structuredClone(
        timeline.video.find(({ clips }) => clips.some(({ kind }) => kind === 'element'))!,
      );
      const clip = {
        ...own.clips[0]!,
        id: 'own-1',
        type: 'text',
        styleId: 'builtin:text.plain',
        options: { text: 'Mine' },
      };
      const mine = {
        ...own,
        id: 'own',
        group: null,
        clips: [clip],
        transitions: [],
      } as (typeof timeline.video)[number];
      const step = state.commit(
        { timeline: { ...timeline, video: [...timeline.video, mine] } },
        'Own',
      );
      expect(step).toMatchObject({ ok: true });
      const before = state.committed;

      await emit({ ...to, accent: '#445566', ...boxesAt(100) });
      expect(state.committed).toBe(before);
      expect(links.modified(LOOK_LINK)).toEqual({ items: [], lines: [], reshaped: true });
      editClip(state, ppOf(before).id, (now) => ({
        ...now,
        options: { ...now.options, size: 44 },
      }));
      expect(comboOf(state.committed).styleId).toBe(folder.draft('styles/combo', 1));
      const edited = state.committed;

      await apply(opened);
      await settle();
      expect(told).toEqual([]);
      expect(state.undoLabel).toBe('Apply folder changes');
      const like = await fresh({ ...to, ...boxesAt(100) });
      expect(playOf(state.committed)).toEqual(like.play);
      expect(rects(state.committed)).toEqual(like.rects);
      const added =
        to === vertical ? [] : from === vertical && to === picture ? ADDED.slice(0, 1) : ADDED;
      expect(
        trackIds(state.committed)
          .filter((id) => ADDED.includes(id))
          .sort(),
      ).toEqual([...added].sort());
      expect(trackIds(state.committed)).toContain('own');
      expect(links.modified(LOOK_LINK)).toEqual({ items: [], lines: [], reshaped: false });

      state.undo();
      expect(rects(state.committed)).toEqual(rects(edited));
      expect(playOf(state.committed)).toEqual(playOf(edited));
      expect(trackIds(state.committed)).toEqual(trackIds(edited));
      await apply(opened);
      expect(playOf(state.committed)).toEqual(like.play);
      expect(rects(state.committed)).toEqual(like.rects);

      await save({ ...to, accent: '#778899', ...boxesAt(100) });
      expect(ppOf(state.committed).theme.accent).toBe('#778899');
      expect(rects(state.committed)).toEqual(like.rects);
      links.dispose();
    },
  );

  it('is followed again when it goes back, and an earlier version of another shape stays when applied', async () => {
    const opened = await open('vertical', vertical);
    const { folder, link, state, links, put, emit, save } = opened;
    await put();
    await emit({});
    expect(links.modified(LOOK_LINK).reshaped).toBe(true);
    await save({ ...vertical, ...boxesAt(100) });
    expect(links.modified(LOOK_LINK)).toEqual({ items: [], lines: [], reshaped: false });
    folder.show(2);
    link.emit(folder.state);
    await settle();
    expect(links.modified(LOOK_LINK).reshaped).toBe(true);
    const drawn = new Set<string>();
    state.subscribe(() => drawn.add(comboOf(state.committed).styleId));
    await apply(opened);
    await settle();
    expect([...drawn]).toEqual([folder.draft('styles/combo', 2)]);
    expect(comboOf(state.committed).styleId).toBe(folder.draft('styles/combo', 2));
    expect(rects(state.committed)).toEqual(both(1100));
    expect(links.modified(LOOK_LINK)).toEqual({ items: [], lines: [], reshaped: false });
    links.dispose();
  });

  it('is told of as not reshaped when the main process could not be told of the step', async () => {
    const opened = await open('vertical', vertical);
    const { link, state, links, put, emit } = opened;
    await put();
    await emit(picture);
    link.control.failApplied = true;
    const drawn: boolean[] = [];
    links.onChange(() => drawn.push(links.modified(LOOK_LINK).reshaped));
    await apply(opened);
    await settle();
    expect(drawn.at(-1)).toBe(false);
    expect(links.modified(LOOK_LINK).reshaped).toBe(false);
    expect(trackIds(state.committed)).toContain('vertical-backdrop');
    links.dispose();
  });

  it('keeps the link when the step is not made', async () => {
    const opened = await open('vertical', vertical);
    const { folder, state, links, put, emit } = opened;
    await put();
    await emit({});
    const { timeline } = state.committed;
    const video = timeline.video.map((track) => ({ ...track, locked: true }));
    state.commit({ timeline: { ...timeline, video } }, 'Lock');
    await expect(apply(opened)).rejects.toThrow(/locked/);
    expect(folder.stopped).toEqual([]);
    expect(links.states()).toHaveLength(1);
    expect(state.undoLabel).toBe('Lock');
    links.dispose();
  });

  it('says so in its row, with Apply folder changes and without Save to layout preset', async () => {
    installFakeDom();
    {
      const { folder, state, links, put, emit } = await open('vertical', vertical);
      await put();
      const row = (): FakeElement =>
        lookRow(
          { links, state } as unknown as Parameters<typeof lookRow>[0],
          links.states()[0] ?? folder.state,
        ) as unknown as FakeElement;
      const shown = (name: string): FakeElement[] => allOf(row(), `[data-studio="${name}"]`);
      expect(shown('folder-reshaped')).toEqual([]);
      expect(shown('folder-apply')).toEqual([]);
      await emit({});
      expect(shown('folder-reshaped')[0]!.textContent).toBe(RESHAPED_NOTE);
      expect(shown('folder-apply')).toHaveLength(1);
      expect(shown('folder-save-layout')).toEqual([]);
      links.dispose();
    }
  });
});

describe('waiting for the skin', () => {
  it('reads the skin of the version applied before too', async () => {
    const skins = skinnedFit();
    const { state, links, put, save } = await open('vertical', {}, skins);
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
    expect(links.modified(LOOK_LINK)).toEqual({ items: [], lines: [], reshaped: false });
    links.dispose();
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
