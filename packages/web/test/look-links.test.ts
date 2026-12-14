// Following a look in the page: a new version is merged into the project against the version the
// main process says was applied last, once, for the project it was made for.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PLACES } from '../../../test-support/look-follow-fixtures.ts';
import type { VersionSpec } from '../../../test-support/look-follow-fixtures.ts';
import { until } from '../../../test-support/timing.ts';
import { applyFolderChanges, installedLook } from '../src/layout-presets/look-steps.ts';
import { StyleLinks } from '../src/project/style-links.ts';
import { installedPacks, setInstalledPacks } from '../src/render/pack/installed-packs.ts';
import { settle } from './style-folder-fixtures.ts';
import {
  LOOK_LINK,
  LookFolder,
  comboOf,
  editClip,
  layoutText,
  lookPort,
  ppOf,
  studioProjectIn,
  studioState,
} from './look-links-fixtures.ts';

const SPEC: VersionSpec = {
  places: Object.fromEntries(
    PLACES.map((place) => [place, { sizeDefault: 10, sizeMax: 100, hasGlow: true, box: 200 }]),
  ) as VersionSpec['places'],
  layout: { accent: '#112233', sizes: {}, boxes: {}, accents: {} },
};
const spec = (change: (copy: VersionSpec) => void): VersionSpec => {
  const copy = structuredClone(SPEC);
  change(copy);
  return copy;
};

/** A folder with its first version applied, a project drawn in it, and a follower over both. */
async function open(applied = true) {
  const project = { id: 'p1' };
  const folder = new LookFolder();
  const v1 = folder.save(SPEC);
  if (applied) {
    const text = layoutText(v1);
    folder.applied = { number: 1, sha256: folder.state.versions[0]!.layout!, layout: text };
  }
  const link = lookPort(folder);
  const state = studioState(studioProjectIn(v1));
  const links = new StyleLinks(() => project.id, link.port);
  links.attach(state);
  links.sync(false);
  await until(() => links.states().length === 1, { what: 'the link known' });
  await settle();
  const save = async (change: (copy: VersionSpec) => void): Promise<void> => {
    const made = folder.save(spec(change));
    link.emit(folder.state);
    await until(() => comboOf(state.committed).styleId === folder.draft('styles/combo', made.n), {
      what: `version ${made.n} drawn`,
    });
    await settle();
  };
  return { folder, link, state, links, save, v1, project };
}

beforeEach(() => setInstalledPacks([]));
afterEach(() => setInstalledPacks([]));

describe('a look the page follows', () => {
  it('merges a new version into the project, is no step, and tells the main process once', async () => {
    const { folder, state, links, save } = await open();
    const steps = [state.undoLabel, state.redoLabel, state.undoStep];
    await save((s) => {
      s.layout.accent = '#445566';
      s.layout.sizes = { 'styles/combo': 30 };
    });
    expect(comboOf(state.committed).theme.accent).toBe('#445566');
    expect(comboOf(state.committed).options.size).toBe(30);
    expect([state.undoLabel, state.redoLabel, state.undoStep]).toEqual(steps);
    expect(folder.told).toEqual([2]);
    expect(links.modified(LOOK_LINK).clips).toBe(0);
    // The state again (it is sent every few seconds) changes nothing and tells nothing.
    await settle();
    expect(folder.told).toEqual([2]);
    links.dispose();
  });

  it('keeps what the person changed, tells it as modified, and keeps it against the next version too', async () => {
    const { folder, state, links, save } = await open();
    editClip(state, comboOf(state.committed).id, (clip) => ({
      ...clip,
      options: { ...clip.options, size: 44 },
    }));
    await save((s) => (s.layout.sizes = { 'styles/combo': 30, 'styles/pp': 30 }));
    expect(comboOf(state.committed).options.size).toBe(44);
    expect(ppOf(state.committed).options.size).toBe(30);
    expect(links.modified(LOOK_LINK).items).toEqual(['options.size']);
    await save((s) => (s.layout.sizes = { 'styles/combo': 25, 'styles/pp': 25 }));
    expect(comboOf(state.committed).options.size).toBe(44);
    expect(ppOf(state.committed).options.size).toBe(25);
    expect(folder.told).toEqual([2, 3]);
    links.dispose();
  });

  it('merges every state of the history on its own: an undo gives the version shown with the person’s own steps', async () => {
    const { folder, state, links, save } = await open();
    editClip(
      state,
      comboOf(state.committed).id,
      (clip) => ({ ...clip, options: { ...clip.options, size: 44 } }),
      'Size',
    );
    await save((s) => (s.layout.sizes = { 'styles/combo': 30 }));
    expect(comboOf(state.committed).options.size).toBe(44);
    expect(state.undo()).toBe('Size');
    // Before the person's step the size was left alone: it follows the version shown.
    expect(comboOf(state.committed).options.size).toBe(30);
    expect(comboOf(state.committed).styleId).toBe(folder.draft('styles/combo', 2));
    expect(state.redo()).toBe('Size');
    expect(comboOf(state.committed).options.size).toBe(44);
    links.dispose();
  });

  it('is not modified any more once the studio’s values are written into the folder as a new version', async () => {
    const { state, links, save } = await open();
    editClip(state, comboOf(state.committed).id, (clip) => ({
      ...clip,
      options: { ...clip.options, size: 44 },
      theme: { ...clip.theme, accent: '#abcdef' },
    }));
    await save((s) => (s.layout.sizes = { 'styles/pp': 20 }));
    expect([...links.modified(LOOK_LINK).items].sort()).toEqual(['options.size', 'theme.accent']);
    // What `Save to layout preset` does: the version that comes holds the person's values.
    await save((s) => {
      s.layout.sizes = { 'styles/pp': 20, 'styles/combo': 44 };
      s.layout.accents = { 'styles/combo': '#abcdef' };
    });
    expect(comboOf(state.committed).options.size).toBe(44);
    expect(comboOf(state.committed).theme.accent).toBe('#abcdef');
    expect(links.modified(LOOK_LINK).items).toEqual([]);
    links.dispose();
  });

  it('draws only the styles when no version was applied before, and tells nothing', async () => {
    const { folder, state, links, save } = await open(false);
    await save((s) => (s.layout.accent = '#445566'));
    expect(comboOf(state.committed).styleId).toBe(folder.draft('styles/combo', 2));
    expect(comboOf(state.committed).theme.accent).toBe('#112233');
    expect(folder.told).toEqual([]);
    links.dispose();
  });

  it('survives the main process not keeping what was applied', async () => {
    const { folder, link, state, links, save } = await open();
    link.control.failApplied = true;
    await save((s) => (s.layout.accent = '#445566'));
    expect(comboOf(state.committed).theme.accent).toBe('#445566');
    expect(folder.told).toEqual([]);
    // The state is sent again every few seconds: the main process is told again then, so that
    // what was merged is not taken for the person's own values at the next version.
    link.control.failApplied = false;
    link.emit(folder.state);
    await until(() => folder.told.length === 1, { what: 'the main process told again' });
    expect(folder.told).toEqual([2]);
    await save((s) => (s.layout.accent = '#778899'));
    expect(comboOf(state.committed).theme.accent).toBe('#778899');
    links.dispose();
  });

  it('puts the version shown in clips on a locked track, and refuses Apply folder changes there', async () => {
    const { folder, state, links, save } = await open();
    const id = comboOf(state.committed).id;
    editClip(state, id, (clip) => ({ ...clip, theme: { ...clip.theme, accent: '#abcdef' } }));
    const { timeline } = state.committed;
    state.commit(
      {
        timeline: {
          ...timeline,
          video: timeline.video.map((track) =>
            track.clips.some((clip) => clip.id === id) ? { ...track, locked: true } : track,
          ),
        },
      },
      'Lock',
    );
    await save((s) => (s.layout.sizes = { 'styles/combo': 30 }));
    // A new version of the folder reaches the locked clip.
    expect(comboOf(state.committed).options.size).toBe(30);
    expect(comboOf(state.committed).styleId).toBe(folder.draft('styles/combo', 2));
    // The person's own step refuses it: the clip would give up their accent.
    const before = state.committed;
    const refused = applyFolderChanges(links, state, links.states()[0]!);
    expect(refused).toBe('A track of the look is locked');
    expect(state.committed).toBe(before);
    links.dispose();
  });

  it('is one step, which an undo takes back, when the person applies the folder’s changes', async () => {
    const { state, links, save } = await open();
    editClip(state, comboOf(state.committed).id, (clip) => ({
      ...clip,
      theme: { ...clip.theme, accent: '#abcdef' },
    }));
    await save((s) => (s.layout.accent = '#445566'));
    expect(links.modified(LOOK_LINK).items).toEqual(['theme.accent']);
    expect(applyFolderChanges(links, state, links.states()[0]!)).toBeNull();
    expect(comboOf(state.committed).theme.accent).toBe('#445566');
    expect(state.undoLabel).toBe('Apply folder changes');
    expect(links.modified(LOOK_LINK).items).toEqual([]);
    expect(state.undo()).toBe('Apply folder changes');
    expect(comboOf(state.committed).theme.accent).toBe('#abcdef');
    links.dispose();
  });

  it('puts nothing in a project that was left while the drafts loaded, and tells nothing of it', async () => {
    const { folder, link, state, links, v1, project } = await open();
    let release!: () => void;
    link.control.holdDrafts = new Promise<void>((resolve) => (release = resolve));
    const made = folder.save(spec((s) => (s.layout.accent = '#445566')));
    link.emit(folder.state);
    await settle();
    // The page goes to another project in the same state (a version of the list, the library).
    project.id = 'p2';
    state.reset(studioProjectIn(v1));
    links.sync(false);
    release();
    await settle();
    expect(comboOf(state.committed).styleId).toBe(folder.draft('styles/combo', 1));
    expect(comboOf(state.committed).theme.accent).toBe('#112233');
    expect(folder.told).toEqual([]);
    expect(made.n).toBe(2);
    links.dispose();
  });

  it('tells nothing when the project was left by the very change that drew the version', async () => {
    const { folder, link, state, links, v1, project } = await open();
    let armed = true;
    state.subscribe(() => {
      if (!armed) return;
      armed = false;
      project.id = 'p2';
      state.reset(studioProjectIn(v1));
      links.sync(false);
    });
    folder.save(spec((s) => (s.layout.accent = '#445566')));
    link.emit(folder.state);
    await until(() => !armed, { what: 'the project left' });
    await settle();
    expect(folder.told).toEqual([]);
    links.dispose();
  });

  it('puts the installed styles where the folder’s were drawn, as one step, and stops watching', async () => {
    const { folder, state, links } = await open();
    const draft = folder.packs.get(folder.draft('styles/combo', 1))!;
    const installed = { ...draft, manifest: { ...draft.manifest, id: 'mine:combo.kept' } };
    setInstalledPacks([...installedPacks(), installed]);
    const pp = ppOf(state.committed);
    const before = state.committed;
    const made = await installedLook(
      links,
      state,
      links.states()[0]!,
      new Map([['styles/combo', 'mine:combo.kept']]),
    );
    expect(made).toBe(true);
    expect(comboOf(state.committed).styleId).toBe('mine:combo.kept');
    // What the folder did not give an installed style to is as it was.
    expect(ppOf(state.committed)).toEqual(pp);
    expect(folder.stopped).toEqual([LOOK_LINK]);
    expect(state.undoLabel).toMatch(/^Install /);
    state.undo();
    expect(comboOf(state.committed).styleId).toBe(comboOf(before).styleId);
    links.dispose();
  });

  it('installs nothing, and keeps watching, when no style of the folder was installed', async () => {
    const { folder, state, links } = await open();
    const before = state.committed;
    expect(await installedLook(links, state, links.states()[0]!, new Map())).toBe(false);
    expect(state.committed).toBe(before);
    expect(folder.stopped).toEqual([]);
    links.dispose();
  });
});
