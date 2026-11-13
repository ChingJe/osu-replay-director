/**
 * What a new project starts from: the built-in or saved layout preset the user chose last, as it is in
 * the library, and never the look of another project; and that a stored project never reads a
 * layout preset again.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_SCENE_STYLE, defaultLayout } from '@ord/core';
import type { LayoutPreset, LayoutPresetParts } from '@ord/core';
import { DEFAULT_TIMELINE_RULES, layoutPresetTracksOf, savableTree } from '@ord/core/edit';
import type { PlayFacts, LayoutPresetTracks, TimelineRules } from '@ord/core/edit';
import { newLayoutPreset } from '../src/layout-presets/layout-preset-look.ts';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import {
  forgetLayoutPreset,
  rememberLayoutPreset,
  selectedLayoutPreset,
} from '../src/prefs/prefs-store.ts';
import { projectOf, settingsScenes } from '../src/project/project.ts';
import type { StudioProject } from '../src/project/project.ts';
import { startNewProject } from '../src/layout-presets/project-start.ts';
import type { LayoutPresetSource } from '../src/layout-presets/project-start.ts';
import {
  FACTS,
  loadProject,
  newState,
  openProject,
  projectMemory,
  saveProject,
} from './project-fixtures.ts';
import type { ProjectMemory } from './project-fixtures.ts';

beforeEach(() => forgetLayoutPreset());

const SCENES = settingsScenes({ scenes: DEFAULT_SCENE_STYLE });
const INPUTS = { scenes: SCENES, prefs: DEFAULT_PREFS };

/** The tracks of `base`, all ticked, as a layout preset saves them. */
function savedTracks(base: StudioProject): LayoutPresetTracks {
  const entries = savableTree(base.timeline, base.layout);
  const tracks = entries.flatMap((entry) => entry.tracks);
  const saved = layoutPresetTracksOf({
    timeline: base.timeline,
    layout: base.layout,
    selection: {
      tracks: new Set(tracks.map((track) => track.id)),
      clips: new Set(tracks.flatMap((track) => track.clips.map((clip) => clip.id))),
    },
    keepKeyframes: true,
    context: newState(base).editContext(),
  });
  if (!saved.ok) throw new Error(saved.reason);
  return saved.tracks;
}

/** The first element of `layout` that has a place of its own and is not the play. */
function movable(layout: ReturnType<typeof defaultLayout>) {
  return layout.elements.find((entry) => entry.type !== 'playfield' && entry.rect !== null)!;
}

/** Where that element is. */
function xOf(layout: ReturnType<typeof defaultLayout>): number {
  return movable(layout).rect!.x;
}

/** The layout of the default look with that element moved right by `dx` (so it is not default). */
function movedLayout(dx: number) {
  const layout = defaultLayout();
  const element = movable(layout);
  element.rect = { ...element.rect!, x: element.rect!.x + dx };
  return layout;
}

/** A layout preset with a moved layout, a folder renamed "My HUD" and rules without the player card. */
function layoutPresetWith(
  rules: TimelineRules = DEFAULT_TIMELINE_RULES as TimelineRules,
): LayoutPreset {
  const layout = movedLayout(40);
  const base = loadProject('replay:0', SCENES, projectMemory());
  const project = { ...base, layout };
  const timeline = loadProject('replay:0', SCENES, projectMemory()).timeline;
  timeline.groups.find((group) => group.id === 'skin-hud')!.name = 'My HUD';
  const parts: LayoutPresetParts = {
    layout,
    timeline: rules,
    tracks: savedTracks({ ...project, timeline }),
  };
  return newLayoutPreset('Mine', parts, '1.0.0', null);
}

/** A library of one layout preset (`id` 7), which a test can change or empty. */
function library(initial: LayoutPreset | null) {
  const held = { layoutPreset: initial, reads: 0 };
  const source: LayoutPresetSource = (id) => {
    held.reads++;
    return Promise.resolve(id === '7' ? held.layoutPreset : null);
  };
  return { held, source };
}

const MINE = { id: 'layoutPreset:7', name: 'Mine' };

/** The project of a play for `key` as the studio opens it, in `store`. */
async function opened(
  key: string,
  store: ProjectMemory,
  source: LayoutPresetSource,
  facts: PlayFacts = FACTS,
) {
  const open = await startNewProject(openProject(key, SCENES, store), INPUTS, {
    source,
    forgetsGone: true,
  });
  return projectOf(open, DEFAULT_TIMELINE_RULES, facts);
}

/** `project` as the user edits it: an element moved, and a clip of the time line deleted. */
function edited(project: StudioProject): StudioProject {
  const state = newState(project);
  state.commit({ layout: movedLayout(-90) }, 'Move');
  const clip = state.timeline.video.find((t) => t.id === 'cards')!.clips[0]!;
  state.edit({ op: 'delete', clips: [clip.id], alone: false });
  return { ...state.committed, edited: true };
}

describe('the look of a new project', () => {
  it('is the default look when no preset was chosen', async () => {
    const { source, held } = library(layoutPresetWith());
    const made = await opened('replay:1', projectMemory(), source);
    expect(made.origin).toBe('new');
    expect(made.notes).toEqual([]);
    expect(made.project).toEqual(loadProject('replay:1', SCENES, projectMemory()));
    expect(made.project.layoutPresetId).toBeNull();
    expect(held.reads).toBe(0);
  });

  it('is the chosen layout preset as saved: layout, tracks, rules', async () => {
    const layoutPreset = layoutPresetWith();
    const store = projectMemory();
    rememberLayoutPreset(MINE);
    const made = await opened('replay:1', store, library(layoutPreset).source);
    expect(made.notes).toEqual([]);
    expect(made.project.layoutPresetId).toBe('layoutPreset:7');
    expect(made.project.edited).toBe(false);
    expect(xOf(made.project.layout)).toBe(xOf(movedLayout(40)));
    expect(made.project.timeline.groups.map((g) => g.name)).toContain('My HUD');
  });

  it('is the layout preset’s rules, which lay out the cards', async () => {
    const rules = structuredClone(DEFAULT_TIMELINE_RULES) as TimelineRules;
    rules.intro.playerCard.enabled = false;
    const store = projectMemory();
    rememberLayoutPreset(MINE);
    const made = await opened('replay:1', store, library(layoutPresetWith(rules)).source);
    const main = made.project.timeline.video.find((track) => track.id === 'cards')!;
    expect(main.clips.some((clip) => clip.kind === 'scene' && clip.scene === 'playerCard')).toBe(
      false,
    );
  });

  it('is the same for every play never opened, whatever was edited in another one', async () => {
    const store = projectMemory();
    rememberLayoutPreset(MINE);
    const { source } = library(layoutPresetWith());
    const a = await opened('replay:1', store, source);
    const first = await opened('replay:2', store, source);
    // A is edited (layout and time line), and kept.
    const changed = edited(a.project);
    expect(changed.layout).not.toEqual(a.project.layout);
    expect(changed.timeline).not.toEqual(a.project.timeline);
    saveProject('replay:1', changed, store);
    const b = await opened('replay:3', store, source);
    expect(b.project).toEqual(first.project);
    expect(b.project.layout).toEqual(a.project.layout);
    expect(b.project.timeline).toEqual(a.project.timeline);
    // A itself is as it was edited.
    expect((await opened('replay:1', store, source)).project).toEqual(changed);
  });

  it('takes what A saved back to the layout preset, from then on', async () => {
    const store = projectMemory();
    rememberLayoutPreset(MINE);
    const layoutPreset = layoutPresetWith();
    const { source, held } = library(layoutPreset);
    const a = await opened('replay:1', store, source);
    const before = await opened('replay:2', store, source);
    expect(before.project.layout).toEqual(a.project.layout);
    // A is edited and saved to the layout preset (its layout in place of the layout preset's).
    const layout = movedLayout(-90);
    held.layoutPreset = { ...layoutPreset, parts: { ...layoutPreset.parts, layout } };
    const c = await opened('replay:3', store, source);
    expect(xOf(c.project.layout)).toBe(xOf(layout));
    expect(c.project.layout).not.toEqual(before.project.layout);
  });

  it('is the default look, with a notice, when the chosen layout preset is gone', async () => {
    const store = projectMemory();
    rememberLayoutPreset(MINE);
    const made = await opened('replay:1', store, library(null).source);
    expect(made.notes).toEqual([
      'The layout preset ‘Mine’ is not available (deleted or unreadable); the new project starts from Default',
    ]);
    expect(made.project).toEqual({
      ...loadProject('replay:1', SCENES, projectMemory()),
    });
    expect(made.project.layoutPresetId).toBeNull();
  });

  it('is the default look, with a notice, when the layout preset cannot be read', async () => {
    const store = projectMemory();
    rememberLayoutPreset(MINE);
    const failing: LayoutPresetSource = () => Promise.reject(new Error('disk on fire'));
    const made = await opened('replay:1', store, failing);
    expect(made.notes).toHaveLength(1);
    expect(made.notes[0]).toContain('could not be read (disk on fire)');
    expect(made.project.layoutPresetId).toBeNull();
  });

  it('is a built-in preset’s look when one was chosen', async () => {
    const store = projectMemory();
    rememberLayoutPreset({ id: 'builtin:showcase', name: 'Showcase' });
    const { source, held } = library(layoutPresetWith());
    const made = await opened('replay:1', store, source);
    expect(made.project.layoutPresetId).toBe('builtin:showcase');
    expect(made.project.layout).not.toEqual(defaultLayout());
    expect(made.notes).toEqual([]);
    expect(held.reads).toBe(0);
    // One this version does not have is gone like a layout preset.
    rememberLayoutPreset({ id: 'builtin:minimal', name: 'Minimal' });
    const gone = await opened('replay:2', store, source);
    expect(gone.notes[0]).toContain(
      'The layout preset ‘Minimal’ is not available (deleted or unreadable)',
    );
    expect(gone.project.layoutPresetId).toBeNull();
  });

  it('says how many clips of the layout preset could not be placed on the play', async () => {
    const layoutPreset = layoutPresetWith();
    const tracks = layoutPreset.parts.tracks!;
    const track = tracks.video.find((entry) => 'clips' in entry && entry.clips.length > 0)!;
    if ('clips' in track) {
      track.clips[0]!.timing = {
        // It ends before it starts: there is no place for it.
        start: { to: 'sceneStart', scene: 'results', offset: 100 },
        end: { to: 'sceneStart', scene: 'playerCard', offset: 0 },
      };
    }
    const store = projectMemory();
    rememberLayoutPreset(MINE);
    const made = await opened('replay:1', store, library(layoutPreset).source);
    expect(made.notes).toEqual(['1 clip could not be placed and is disabled']);
  });
});

describe('a project that is stored', () => {
  it('never reads a layout preset, and is not changed by it being deleted or overwritten', async () => {
    const store = projectMemory();
    rememberLayoutPreset(MINE);
    const layoutPreset = layoutPresetWith();
    const { source, held } = library(layoutPreset);
    const a = await opened('replay:1', store, source);
    const changed = edited(a.project);
    saveProject('replay:1', changed, store);
    held.reads = 0;
    const same = (await opened('replay:1', store, source)).project;
    expect(same).toEqual(changed);
    // The layout preset is overwritten, then deleted: the project does not change either time.
    held.layoutPreset = { ...layoutPreset, parts: { layout: defaultLayout() } };
    expect((await opened('replay:1', store, source)).project).toEqual(changed);
    held.layoutPreset = null;
    const after = await opened('replay:1', store, source);
    expect(after.project).toEqual(changed);
    expect(after.origin).toBe('kept');
    expect(after.notes).toEqual([]);
    expect(held.reads).toBe(0);
    expect(after.project.layoutPresetId).toBe('layoutPreset:7');
  });

  it('keeps its own look when only its time line has to be made again', async () => {
    const store = projectMemory();
    rememberLayoutPreset(MINE);
    const { source } = library(layoutPresetWith());
    const a = await opened('replay:1', store, source);
    const changed = edited(a.project);
    store.set('replay:1', {
      ...changed,
      timeline: { ...changed.timeline, video: [{ id: 'x' }] },
    });
    const made = await opened('replay:1', store, source);
    expect(made.origin).toBe('rebuilt');
    expect(made.project.layout).toEqual(changed.layout);
    // No tracks of the layout preset: its own look decides, and the layout preset is not read again.
    expect(made.project.timeline.groups.map((g) => g.name)).not.toContain('My HUD');
  });
});

describe('a new project made for a command line job', () => {
  it('starts from the layout preset given and never reads the choice of the studio', async () => {
    const store = projectMemory();
    rememberLayoutPreset({ id: 'builtin:showcase', name: 'Showcase' });
    const { source, held } = library(layoutPresetWith());
    const given = layoutPresetWith();
    given.parts.layout = movedLayout(70);
    const open = await startNewProject(openProject('replay:1', SCENES, store), INPUTS, {
      source,
      given,
    });
    const made = projectOf(open, DEFAULT_TIMELINE_RULES, FACTS);
    expect(xOf(made.project.layout)).toBe(xOf(movedLayout(70)));
    // Not the preset of the studio, and a layout preset from a file has no id in the library.
    expect(made.project.layoutPresetId).toBeNull();
    expect(held.reads).toBe(0);
    expect(selectedLayoutPreset()).toEqual({ id: 'builtin:showcase', name: 'Showcase' });
    // A project that exists is left as it is.
    saveProject('replay:1', made.project, store);
    const kept = await startNewProject(openProject('replay:1', SCENES, store), INPUTS, {
      source,
      given,
    });
    expect(kept.kept).not.toBeNull();
  });
});

describe('a choice that is gone', () => {
  it('is not forgotten by a background job, which shows the user no notice', async () => {
    const store = projectMemory();
    rememberLayoutPreset(MINE);
    const open = await startNewProject(openProject('replay:1', SCENES, store), INPUTS, {
      source: library(null).source,
    });
    expect(open.notice).toContain('is not available');
    expect(selectedLayoutPreset()).toEqual(MINE);
  });

  it('is told once and then forgotten, so that the next project starts from Default silently', async () => {
    const store = projectMemory();
    rememberLayoutPreset(MINE);
    const { source } = library(null);
    expect((await opened('replay:1', store, source)).notes).toHaveLength(1);
    expect(selectedLayoutPreset()).toBeNull();
    expect((await opened('replay:2', store, source)).notes).toEqual([]);
  });

  it('is kept when the layout preset could not be read now (it may be there next time)', async () => {
    const store = projectMemory();
    rememberLayoutPreset(MINE);
    const failing: LayoutPresetSource = () => Promise.reject(new Error('busy'));
    expect((await opened('replay:1', store, failing)).notes).toHaveLength(1);
    expect(selectedLayoutPreset()).toEqual(MINE);
    // And is used when the layout preset is there again.
    const made = await opened('replay:2', store, library(layoutPresetWith()).source);
    expect(made.project.layoutPresetId).toBe('layoutPreset:7');
    expect(made.notes).toEqual([]);
  });
});

describe('a stored project whose time line is missing', () => {
  it('keeps its own look and lays the time line out again, without reading a layout preset', async () => {
    const store = projectMemory();
    rememberLayoutPreset(MINE);
    const { source, held } = library(layoutPresetWith());
    const a = await opened('replay:1', store, source);
    const changed = edited(a.project);
    const { timeline: _gone, ...withoutTimeline } = changed;
    for (const broken of [withoutTimeline, { ...changed, timeline: 'not a time line' }]) {
      store.set('replay:1', broken);
      held.reads = 0;
      const made = await opened('replay:1', store, source);
      expect(made.origin).toBe('rebuilt');
      expect(made.project.layout).toEqual(changed.layout);
      expect(made.project.layoutPresetId).toBe('layoutPreset:7');
      expect(made.project.timeline.groups.map((g) => g.name)).not.toContain('My HUD');
      expect(held.reads).toBe(0);
    }
  });
});

describe('the preset chosen last', () => {
  it('is none until one is chosen, and survives saving projects', () => {
    const store = projectMemory();
    expect(selectedLayoutPreset()).toBeNull();
    saveProject('replay:1', loadProject('replay:1', SCENES, projectMemory()), store);
    expect(selectedLayoutPreset()).toBeNull();
    rememberLayoutPreset(MINE);
    saveProject('replay:2', loadProject('replay:2', SCENES, projectMemory()), store);
    expect(selectedLayoutPreset()).toEqual(MINE);
    rememberLayoutPreset({ id: 'builtin:no-hud', name: 'No HUD' });
    expect(selectedLayoutPreset()).toEqual({ id: 'builtin:no-hud', name: 'No HUD' });
    // The projects are kept.
    expect(openProject('replay:1', SCENES, store).kept).not.toBeNull();
  });
});
