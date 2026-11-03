/**
 * What a new project starts from: the preset or style profile the user chose last, as it is in
 * the library, and never the look of another project; and that a stored project never reads a
 * profile again.
 */
import { describe, expect, it } from 'vitest';
import { DEFAULT_SCENE_STYLE, defaultLayout } from '@ord/core';
import type { Profile, ProfileParts } from '@ord/core';
import { DEFAULT_TIMELINE_RULES, profileTracksOf, savableTree } from '@ord/core/edit';
import type { PlayFacts, ProfileTracks, TimelineRules } from '@ord/core/edit';
import { newProfile } from '../src/profiles-ui/profile-look.ts';
import { DEFAULT_PREFS } from '../src/prefs.ts';
import {
  openProject,
  projectOf,
  rememberPreset,
  saveProject,
  selectedPreset,
  settingsScenes,
} from '../src/studio/project.ts';
import type { StudioProject } from '../src/studio/project.ts';
import { startNewProject } from '../src/studio/project-start.ts';
import type { ProfileSource } from '../src/studio/project-start.ts';
import { FACTS, loadProject, newState } from './project-fixtures.ts';

function memory(): Storage {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
  } as Storage;
}

const SCENES = settingsScenes({ scenes: DEFAULT_SCENE_STYLE });
const INPUTS = { scenes: SCENES, prefs: DEFAULT_PREFS };

/** The tracks of `base`, all ticked, as a profile saves them. */
function savedTracks(base: StudioProject): ProfileTracks {
  const entries = savableTree(base.timeline, base.layout);
  const tracks = entries.flatMap((entry) => entry.tracks);
  const saved = profileTracksOf({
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

/** A profile with a moved layout, a folder renamed "My HUD" and rules without the player card. */
function profileWith(rules: TimelineRules = DEFAULT_TIMELINE_RULES as TimelineRules): Profile {
  const layout = movedLayout(40);
  const base = loadProject('replay:0', SCENES, memory());
  const project = { ...base, layout };
  const timeline = loadProject('replay:0', SCENES, memory()).timeline;
  timeline.groups.find((group) => group.id === 'skin-hud')!.name = 'My HUD';
  const parts: ProfileParts = {
    layout,
    timeline: rules,
    tracks: savedTracks({ ...project, timeline }),
  };
  return newProfile('Mine', parts, '1.0.0', null);
}

/** A library of one profile (`id` 7), which a test can change or empty. */
function library(initial: Profile | null) {
  const held = { profile: initial, reads: 0 };
  const source: ProfileSource = (id) => {
    held.reads++;
    return Promise.resolve(id === '7' ? held.profile : null);
  };
  return { held, source };
}

const MINE = { id: 'profile:7', name: 'Mine' };

/** The project of a play for `key` as the studio opens it, in `store`. */
async function opened(
  key: string,
  store: Storage,
  source: ProfileSource,
  facts: PlayFacts = FACTS,
) {
  const open = await startNewProject(openProject(key, SCENES, store), INPUTS, {
    source,
    store,
    forgetsGone: true,
  });
  return projectOf(open, DEFAULT_TIMELINE_RULES, facts);
}

/** `project` as the user edits it: an element moved, and a clip of the time line deleted. */
function edited(project: StudioProject): StudioProject {
  const state = newState(project);
  state.commit({ layout: movedLayout(-90) }, 'Move');
  const clip = state.timeline.video.find((t) => t.id === 'main')!.clips[0]!;
  state.edit({ op: 'delete', clips: [clip.id], alone: false });
  return { ...state.committed, edited: true };
}

describe('the look of a new project', () => {
  it('is the default look when no preset was chosen', async () => {
    const { source, held } = library(profileWith());
    const made = await opened('replay:1', memory(), source);
    expect(made.origin).toBe('new');
    expect(made.notes).toEqual([]);
    expect(made.project).toEqual(loadProject('replay:1', SCENES, memory()));
    expect(made.project.presetId).toBeNull();
    expect(held.reads).toBe(0);
  });

  it('is the chosen profile as saved: layout, tracks, rules', async () => {
    const profile = profileWith();
    const store = memory();
    rememberPreset(MINE, store);
    const made = await opened('replay:1', store, library(profile).source);
    expect(made.notes).toEqual([]);
    expect(made.project.presetId).toBe('profile:7');
    expect(made.project.edited).toBe(false);
    expect(xOf(made.project.layout)).toBe(xOf(movedLayout(40)));
    expect(made.project.timeline.groups.map((g) => g.name)).toContain('My HUD');
  });

  it('is the profile’s rules, which lay out the cards', async () => {
    const rules = structuredClone(DEFAULT_TIMELINE_RULES) as TimelineRules;
    rules.intro.playerCard.enabled = false;
    const store = memory();
    rememberPreset(MINE, store);
    const made = await opened('replay:1', store, library(profileWith(rules)).source);
    const main = made.project.timeline.video.find((track) => track.id === 'main')!;
    expect(main.clips.some((clip) => clip.kind === 'scene' && clip.scene === 'playerCard')).toBe(
      false,
    );
  });

  it('is the same for every play never opened, whatever was edited in another one', async () => {
    const store = memory();
    rememberPreset(MINE, store);
    const { source } = library(profileWith());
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

  it('takes what A saved back to the profile, from then on', async () => {
    const store = memory();
    rememberPreset(MINE, store);
    const profile = profileWith();
    const { source, held } = library(profile);
    const a = await opened('replay:1', store, source);
    const before = await opened('replay:2', store, source);
    expect(before.project.layout).toEqual(a.project.layout);
    // A is edited and saved to the profile (its layout in place of the profile's).
    const layout = movedLayout(-90);
    held.profile = { ...profile, parts: { ...profile.parts, layout } };
    const c = await opened('replay:3', store, source);
    expect(xOf(c.project.layout)).toBe(xOf(layout));
    expect(c.project.layout).not.toEqual(before.project.layout);
  });

  it('is the default look, with a notice, when the chosen profile is gone', async () => {
    const store = memory();
    rememberPreset(MINE, store);
    const made = await opened('replay:1', store, library(null).source);
    expect(made.notes).toEqual([
      'The profile ‘Mine’ is not available (deleted or unreadable); the new project starts from Default',
    ]);
    expect(made.project).toEqual({
      ...loadProject('replay:1', SCENES, memory()),
    });
    expect(made.project.presetId).toBeNull();
  });

  it('is the default look, with a notice, when the profile cannot be read', async () => {
    const store = memory();
    rememberPreset(MINE, store);
    const failing: ProfileSource = () => Promise.reject(new Error('disk on fire'));
    const made = await opened('replay:1', store, failing);
    expect(made.notes).toHaveLength(1);
    expect(made.notes[0]).toContain('could not be read (disk on fire)');
    expect(made.project.presetId).toBeNull();
  });

  it('is a built-in preset’s look when one was chosen', async () => {
    const store = memory();
    rememberPreset({ id: 'builtin:showcase', name: 'Showcase' }, store);
    const { source, held } = library(profileWith());
    const made = await opened('replay:1', store, source);
    expect(made.project.presetId).toBe('builtin:showcase');
    expect(made.project.layout).not.toEqual(defaultLayout());
    expect(made.notes).toEqual([]);
    expect(held.reads).toBe(0);
    // One this version does not have is gone like a profile.
    rememberPreset({ id: 'builtin:minimal', name: 'Minimal' }, store);
    const gone = await opened('replay:2', store, source);
    expect(gone.notes[0]).toContain(
      'The preset ‘Minimal’ is not available (deleted or unreadable)',
    );
    expect(gone.project.presetId).toBeNull();
  });

  it('says how many clips of the profile could not be placed on the play', async () => {
    const profile = profileWith();
    const tracks = profile.parts.tracks!;
    const track = tracks.video.find((entry) => 'clips' in entry && entry.clips.length > 0)!;
    if ('clips' in track) {
      track.clips[0]!.timing = {
        start: { to: 'sceneStart', scene: 'failCard', offset: 100 },
        end: { duration: 1000 },
      };
    }
    const store = memory();
    rememberPreset(MINE, store);
    const made = await opened('replay:1', store, library(profile).source);
    expect(made.notes).toEqual(['1 clip could not be placed and is disabled']);
  });
});

describe('a project that is stored', () => {
  it('never reads a profile, and is not changed by it being deleted or overwritten', async () => {
    const store = memory();
    rememberPreset(MINE, store);
    const profile = profileWith();
    const { source, held } = library(profile);
    const a = await opened('replay:1', store, source);
    const changed = edited(a.project);
    saveProject('replay:1', changed, store);
    held.reads = 0;
    const same = (await opened('replay:1', store, source)).project;
    expect(same).toEqual(changed);
    // The profile is overwritten, then deleted: the project does not change either time.
    held.profile = { ...profile, parts: { layout: defaultLayout() } };
    expect((await opened('replay:1', store, source)).project).toEqual(changed);
    held.profile = null;
    const after = await opened('replay:1', store, source);
    expect(after.project).toEqual(changed);
    expect(after.origin).toBe('kept');
    expect(after.notes).toEqual([]);
    expect(held.reads).toBe(0);
    expect(after.project.presetId).toBe('profile:7');
  });

  it('keeps its own look when only its time line has to be made again', async () => {
    const store = memory();
    rememberPreset(MINE, store);
    const { source } = library(profileWith());
    const a = await opened('replay:1', store, source);
    const changed = edited(a.project);
    store.setItem(
      'ord.projects',
      JSON.stringify({
        ...JSON.parse(store.getItem('ord.projects')!),
        projects: [
          ['replay:1', { ...changed, timeline: { ...changed.timeline, video: [{ id: 'x' }] } }],
        ],
      }),
    );
    const made = await opened('replay:1', store, source);
    expect(made.origin).toBe('rebuilt');
    expect(made.project.layout).toEqual(changed.layout);
    // No tracks of the profile: its own look decides, and the profile is not read again.
    expect(made.project.timeline.groups.map((g) => g.name)).not.toContain('My HUD');
  });
});

describe('a new project made for a command line job', () => {
  it('starts from the profile given and never reads the choice of the studio', async () => {
    const store = memory();
    rememberPreset({ id: 'builtin:showcase', name: 'Showcase' }, store);
    const { source, held } = library(profileWith());
    const given = profileWith();
    given.parts.layout = movedLayout(70);
    const open = await startNewProject(openProject('replay:1', SCENES, store), INPUTS, {
      source,
      store,
      given,
    });
    const made = projectOf(open, DEFAULT_TIMELINE_RULES, FACTS);
    expect(xOf(made.project.layout)).toBe(xOf(movedLayout(70)));
    // Not the preset of the studio, and a profile from a file has no id in the library.
    expect(made.project.presetId).toBeNull();
    expect(held.reads).toBe(0);
    expect(selectedPreset(store)).toEqual({ id: 'builtin:showcase', name: 'Showcase' });
    // A project that exists is left as it is.
    saveProject('replay:1', made.project, store);
    const kept = await startNewProject(openProject('replay:1', SCENES, store), INPUTS, {
      source,
      store,
      given,
    });
    expect(kept.kept).not.toBeNull();
  });
});

describe('a choice that is gone', () => {
  it('is not forgotten by a background job, which shows the user no notice', async () => {
    const store = memory();
    rememberPreset(MINE, store);
    const open = await startNewProject(openProject('replay:1', SCENES, store), INPUTS, {
      source: library(null).source,
      store,
    });
    expect(open.notice).toContain('is not available');
    expect(selectedPreset(store)).toEqual(MINE);
  });

  it('is told once and then forgotten, so that the next project starts from Default silently', async () => {
    const store = memory();
    rememberPreset(MINE, store);
    const { source } = library(null);
    expect((await opened('replay:1', store, source)).notes).toHaveLength(1);
    expect(selectedPreset(store)).toBeNull();
    expect((await opened('replay:2', store, source)).notes).toEqual([]);
  });

  it('is kept when the profile could not be read now (it may be there next time)', async () => {
    const store = memory();
    rememberPreset(MINE, store);
    const failing: ProfileSource = () => Promise.reject(new Error('busy'));
    expect((await opened('replay:1', store, failing)).notes).toHaveLength(1);
    expect(selectedPreset(store)).toEqual(MINE);
    // And is used when the profile is there again.
    const made = await opened('replay:2', store, library(profileWith()).source);
    expect(made.project.presetId).toBe('profile:7');
    expect(made.notes).toEqual([]);
  });
});

describe('a stored project whose time line is missing', () => {
  it('keeps its own look and lays the time line out again, without reading a profile', async () => {
    const store = memory();
    rememberPreset(MINE, store);
    const { source, held } = library(profileWith());
    const a = await opened('replay:1', store, source);
    const changed = edited(a.project);
    const { timeline: _gone, ...withoutTimeline } = changed;
    for (const broken of [withoutTimeline, { ...changed, timeline: 'not a time line' }]) {
      store.setItem(
        'ord.projects',
        JSON.stringify({
          ...JSON.parse(store.getItem('ord.projects')!),
          projects: [['replay:1', broken]],
        }),
      );
      held.reads = 0;
      const made = await opened('replay:1', store, source);
      expect(made.origin).toBe('rebuilt');
      expect(made.project.layout).toEqual(changed.layout);
      expect(made.project.presetId).toBe('profile:7');
      expect(made.project.timeline.groups.map((g) => g.name)).not.toContain('My HUD');
      expect(held.reads).toBe(0);
    }
  });
});

describe('the preset chosen last', () => {
  it('is none until one is chosen, and survives saving projects', () => {
    const store = memory();
    expect(selectedPreset(store)).toBeNull();
    saveProject('replay:1', loadProject('replay:1', SCENES, memory()), store);
    expect(selectedPreset(store)).toBeNull();
    rememberPreset(MINE, store);
    saveProject('replay:2', loadProject('replay:2', SCENES, memory()), store);
    expect(selectedPreset(store)).toEqual(MINE);
    rememberPreset({ id: 'builtin:no-hud', name: 'No HUD' }, store);
    expect(selectedPreset(store)).toEqual({ id: 'builtin:no-hud', name: 'No HUD' });
    // The projects are kept.
    expect(openProject('replay:1', SCENES, store).kept).not.toBeNull();
  });

  it('is none when what is stored is not a choice', () => {
    for (const selected of [5, 'x', { id: 3, name: 'x' }, { id: '', name: 'x' }, { id: 'a' }]) {
      const store = memory();
      store.setItem('ord.projects', JSON.stringify({ version: 1, projects: [], selected }));
      expect(selectedPreset(store)).toBeNull();
    }
  });

  it('is not the look of a project saved before: an old last look is ignored', async () => {
    const store = memory();
    const project = loadProject('replay:1', SCENES, memory());
    store.setItem(
      'ord.projects',
      JSON.stringify({ version: 1, projects: [], last: { ...project, layout: movedLayout(5) } }),
    );
    const made = await opened('replay:2', store, library(null).source);
    expect(made.project).toEqual(loadProject('replay:2', SCENES, memory()));
  });
});
