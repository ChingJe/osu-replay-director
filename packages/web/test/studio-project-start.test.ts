/**
 * What a new project starts from: the layout preset new projects start from, as it is in
 * the library, and never the look of another project; and that a stored project never reads a
 * layout preset again.
 */
import { sampleLayoutPreset, samplePairPreset } from '../../../test-support/layout-presets.ts';
import { DEFAULT_PRESET_TRACKS } from '../../../test-support/default-preset-tracks.ts';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BUILTIN_LAYOUT_PRESETS,
  BUILTIN_THEMES,
  CLASSIC_THEME,
  SCENE_KINDS,
  builtinSceneLooks,
  classicThemeWithAccent,
  madeByNewer,
  newThumbnailDesign,
  thumbnailWithSetValues,
  layoutPresetOfShape,
} from '@ord/core';
import type { ComponentTheme, LayoutPreset, LayoutPresetParts } from '@ord/core';
import {
  DEFAULT_TIMELINE_RULES,
  cardClipsOf,
  elementClipsOf,
  layoutPresetTracksOf,
} from '@ord/core/edit';
import type { EditTimeline, PlayFacts, LayoutPresetTracks, TimelineRules } from '@ord/core/edit';
import { IpcCallError } from '../src/ipc.ts';
import { newLayoutPreset } from '../src/layout-presets/layout-preset-look.ts';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import {
  forgetLayoutPreset,
  rememberLayoutPreset,
  selectedLayoutPreset,
  setFollowsAppliedLayoutPreset,
} from '../src/prefs/prefs-store.ts';
import { projectOf } from '../src/project/project-of.ts';
import type { StudioProject } from '../src/project/project.ts';
import { startNewProject } from '../src/layout-presets/project-start.ts';
import type { LayoutPresetSource } from '../src/layout-presets/start-choice.ts';
import {
  FACTS,
  loadProject,
  newState,
  openProject,
  projectMemory,
  saveProject,
  PLAYER_DIM,
} from './project-fixtures.ts';
import type { ProjectMemory } from './project-fixtures.ts';

const logged = vi.hoisted((): unknown[] => []);
vi.mock('../src/page-log.ts', () => ({
  logToApp: (_level: string, _message: string, detail: unknown) => void logged.push(detail),
}));

beforeEach(() => {
  logged.length = 0;
  forgetLayoutPreset();
  setFollowsAppliedLayoutPreset(true);
});

const SCENES = builtinSceneLooks();
const INPUTS = { scenes: SCENES, autoPlay: true, prefs: DEFAULT_PREFS };

/** The tracks of `timeline`, all ticked, as a layout preset saves them. */
function savedTracks(base: StudioProject, timeline = base.timeline): LayoutPresetTracks {
  return layoutPresetTracksOf(timeline, newState(base).editContext().frameMs);
}

/** The first element clip of `timeline` that has a box of its own. */
function movable(timeline: EditTimeline) {
  return elementClipsOf(timeline).find((clip) => clip.transform.rect !== null)!;
}

/** Where that clip is. */
function xOf(timeline: EditTimeline): number {
  return movable(timeline).transform.rect!.x;
}

/** The time line of the default look with that clip moved right by `dx` (so it is not default). */
function movedTimeline(dx: number, base = loadProject('replay:0', SCENES, projectMemory())) {
  const timeline = structuredClone(base.timeline);
  const clip = movable(timeline);
  clip.transform.rect = { ...clip.transform.rect!, x: clip.transform.rect!.x + dx };
  return timeline;
}

/** A layout preset with a moved clip, a folder renamed "My HUD" and rules without the player card. */
function layoutPresetWith(
  rules: TimelineRules = DEFAULT_TIMELINE_RULES as TimelineRules,
): LayoutPreset {
  const base = loadProject('replay:0', SCENES, projectMemory());
  const timeline = movedTimeline(40, base);
  timeline.groups.find((group) => group.id === 'skin-hud')!.name = 'My HUD';
  const parts: LayoutPresetParts = {
    timeline: rules,
    tracks: savedTracks(base, timeline),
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
  return projectOf(open, DEFAULT_TIMELINE_RULES, facts, PLAYER_DIM);
}

/** A new project of the default look as the studio makes it: it has the settings' Auto play. */
function newProjectOf(key: string): StudioProject {
  const open = openProject(key, SCENES, projectMemory());
  const { project } = projectOf(open, DEFAULT_TIMELINE_RULES, FACTS, PLAYER_DIM);
  return { ...project, auto: DEFAULT_PREFS.auto };
}

/** `project` as the user edits it: a clip moved, and a card of the time line deleted. */
function edited(project: StudioProject): StudioProject {
  const state = newState(project);
  state.commit({ timeline: movedTimeline(-90, project) }, 'Move');
  const clip = state.timeline.video.find((t) => t.id === 'cards')!.clips[0]!;
  state.edit({ op: 'delete', clips: [clip.id], alone: false });
  return state.committed;
}

describe('the look of a new project', () => {
  it('is the default look when no preset was chosen', async () => {
    const { source, held } = library(layoutPresetWith());
    const made = await opened('replay:1', projectMemory(), source);
    expect(made.origin).toBe('new');
    expect(made.notes).toEqual([]);
    expect(made.project).toEqual(newProjectOf('replay:1'));
    expect(made.project.layoutPresetId).toBeNull();
    expect(held.reads).toBe(0);
  });

  it('has the Auto play of the settings, and the cursor of the layout preset when it has one', async () => {
    const cursor = { ...DEFAULT_PREFS.auto.cursor, style: 'dancer' } as const;
    const auto = { ...DEFAULT_PREFS.auto, mods: [{ acronym: 'HR' }] };
    const inputs = { scenes: SCENES, autoPlay: true, prefs: { ...DEFAULT_PREFS, auto } };
    const plain = await startNewProject(openProject('replay:1', SCENES, projectMemory()), inputs, {
      source: library(null).source,
    });
    expect(plain.auto).toEqual(auto);
    expect(plain.auto).not.toBe(auto);
    const given: LayoutPreset = newLayoutPreset(
      'Mine',
      { cursor: { auto: cursor } },
      '1.0.0',
      null,
    );
    const preset = await startNewProject(openProject('replay:1', SCENES, projectMemory()), inputs, {
      source: library(null).source,
      given,
    });
    // The cursor is the layout preset's; the mods stay the settings'.
    expect(preset.auto).toEqual({ ...auto, cursor });
  });

  it('is the chosen layout preset as saved: tracks, rules', async () => {
    const layoutPreset = layoutPresetWith();
    const store = projectMemory();
    rememberLayoutPreset(MINE);
    const made = await opened('replay:1', store, library(layoutPreset).source);
    expect(made.notes).toEqual([]);
    expect(made.project.layoutPresetId).toBe('layoutPreset:7');
    expect(xOf(made.project.timeline)).toBe(xOf(movedTimeline(40)));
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
    // A is edited (a clip moved and a card deleted), and kept.
    const changed = edited(a.project);
    expect(xOf(changed.timeline)).not.toBe(xOf(a.project.timeline));
    expect(changed.timeline).not.toEqual(a.project.timeline);
    saveProject('replay:1', changed, store);
    const b = await opened('replay:3', store, source);
    expect(b.project).toEqual(first.project);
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
    expect(xOf(before.project.timeline)).toBe(xOf(a.project.timeline));
    // A is edited and saved to the layout preset (its tracks in place of the layout preset's).
    const timeline = movedTimeline(-90, a.project);
    held.layoutPreset = {
      ...layoutPreset,
      parts: { ...layoutPreset.parts, tracks: savedTracks(a.project, timeline) },
    };
    const c = await opened('replay:3', store, source);
    expect(xOf(c.project.timeline)).toBe(xOf(timeline));
    expect(xOf(c.project.timeline)).not.toBe(xOf(before.project.timeline));
  });

  it('is the default look, with a notice, when the chosen layout preset is gone', async () => {
    const store = projectMemory();
    rememberLayoutPreset(MINE);
    const made = await opened('replay:1', store, library(null).source);
    expect(made.notes).toEqual([
      'The layout preset ‘Mine’ is not available (deleted or unreadable); the new project starts from Default',
    ]);
    expect(made.project).toEqual(newProjectOf('replay:1'));
    expect(made.project.layoutPresetId).toBeNull();
  });

  it('is the default look, with a notice, when the layout preset cannot be read', async () => {
    const store = projectMemory();
    rememberLayoutPreset(MINE);
    const failing: LayoutPresetSource = () => Promise.reject(new Error('disk on fire'));
    const made = await opened('replay:1', store, failing);
    expect(made.notes).toEqual([
      'The layout preset ‘Mine’ could not be read, so the new project starts from Default. Something unexpected went wrong.',
    ]);
    expect(made.project.layoutPresetId).toBeNull();
    expect(logged).toEqual([expect.objectContaining({ message: 'disk on fire' })]);
  });

  it('says in plain words that its tracks, or the play itself, make no timeline', async () => {
    const preset = layoutPresetWith();
    for (const track of preset.parts.tracks!.video) {
      if ('clips' in track) for (const clip of track.clips) Object.assign(clip, { opacity: 99 });
    }
    rememberLayoutPreset(MINE);
    const made = await opened('replay:1', projectMemory(), library(preset).source);
    expect(made.notes).toEqual([
      'The layout preset’s tracks do not fit this play, so the tracks of Default are used',
    ]);
    expect(logged).toEqual([expect.any(RangeError)]);
    const short = { ...FACTS, play: { ...FACTS.play, end: FACTS.play.start } };
    const { source } = library(null);
    await expect(opened('replay:2', projectMemory(), source, short)).rejects.toMatchObject({
      message:
        'The timeline of this play could not be made. The logs folder (Settings → General) says more.',
      cause: expect.any(RangeError),
    });
  });

  it('says to update the app when a newer version wrote the layout preset', async () => {
    rememberLayoutPreset(MINE);
    const message = madeByNewer('This layout preset');
    const newer: LayoutPresetSource = () =>
      Promise.reject(new IpcCallError('NEWER_VERSION', message));
    const made = await opened('replay:1', projectMemory(), newer);
    expect(made.notes).toEqual([
      `The layout preset ‘Mine’ could not be read, so the new project starts from Default. ${message}`,
    ]);
  });

  it('is the default look, with a notice, when the one chosen is for vertical videos now', async () => {
    rememberLayoutPreset(MINE);
    const tall = layoutPresetOfShape(layoutPresetWith(), 'vertical');
    const made = await opened('replay:1', projectMemory(), library(tall).source);
    expect(made.notes).toEqual([
      'The layout preset ‘Mine’ is for vertical (9:16) videos; the new project starts from Default',
    ]);
    expect(made.project).toEqual(newProjectOf('replay:1'));
    // It is there: the choice is the user's to change.
    expect(selectedLayoutPreset()).toEqual(MINE);
  });

  it('is the default look, with a notice, when the one chosen is for videos of two plays', async () => {
    const { source } = library(samplePairPreset('Mine'));
    for (const chosen of [MINE, { id: 'builtin:arc-of-two', name: 'Arc' }]) {
      rememberLayoutPreset(chosen);
      const made = await opened('replay:1', projectMemory(), source);
      expect(made.notes).toEqual([
        `The layout preset ‘${chosen.name}’ is for videos of two plays; the new project starts from Default`,
      ]);
      expect(made.project).toEqual(newProjectOf('replay:1'));
      expect(selectedLayoutPreset()).toEqual(chosen);
    }
  });

  it('is a built-in preset’s look when one was chosen', async () => {
    const store = projectMemory();
    rememberLayoutPreset({ id: 'builtin:showcase', name: 'Showcase' });
    const { source, held } = library(layoutPresetWith());
    const made = await opened('replay:1', store, source);
    expect(made.project.layoutPresetId).toBe('builtin:showcase');
    expect(made.project.timeline).not.toEqual(
      loadProject('replay:1', SCENES, projectMemory()).timeline,
    );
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
    held.layoutPreset = { ...layoutPreset, parts: { tracks: DEFAULT_PRESET_TRACKS } };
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
    expect(made.project.layoutPresetId).toBe('layoutPreset:7');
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
    given.parts.tracks = savedTracks(
      loadProject('replay:0', SCENES, projectMemory()),
      movedTimeline(70),
    );
    const open = await startNewProject(openProject('replay:1', SCENES, store), INPUTS, {
      source,
      given,
    });
    const made = projectOf(open, DEFAULT_TIMELINE_RULES, FACTS, PLAYER_DIM);
    expect(xOf(made.project.timeline)).toBe(xOf(movedTimeline(70)));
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

describe('two stored projects of one layout preset', () => {
  it('stay as they were when the layout preset is saved with other rules and the choice and the switch change', async () => {
    const store = projectMemory();
    rememberLayoutPreset(MINE);
    const held = library(layoutPresetWith());
    // Two plays made from the same layout preset, and kept as the studio keeps them.
    for (const key of ['replay:1', 'replay:2']) {
      saveProject(key, (await opened(key, store, held.source)).project, store);
    }
    const before = ['replay:1', 'replay:2'].map((key) => structuredClone(store.get(key)));
    expect(before[0]).toBeDefined();
    // The layout preset is saved with other rules and another look, the switch is turned off and
    // another layout preset is chosen.
    const rules = structuredClone(DEFAULT_TIMELINE_RULES) as TimelineRules;
    rules.intro.playerCard.enabled = false;
    rules.outro.results.duration = 12_000;
    held.held.layoutPreset = layoutPresetWith(rules);
    setFollowsAppliedLayoutPreset(false);
    rememberLayoutPreset({ id: 'builtin:showcase', name: 'Showcase' });
    // Read again, the projects are the same to the last bit, as is what is stored of them.
    for (const [index, key] of ['replay:1', 'replay:2'].entries()) {
      const again = await opened(key, store, held.source);
      expect(again.origin).toBe('kept');
      expect(JSON.stringify(again.project.timeline)).toBe(
        JSON.stringify((before[index] as { timeline: unknown }).timeline),
      );
    }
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
      expect(made.project.layoutPresetId).toBe('layoutPreset:7');
      expect(made.project.timeline.groups.map((g) => g.name)).not.toContain('My HUD');
      expect(held.reads).toBe(0);
    }
  });
});

describe('the layout preset new projects start from', () => {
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

/** Every theme a project draws with but the thumbnail's (`thumbnailOf`): its clips, the looks of its new cards. */
function themesOf(project: StudioProject) {
  return [
    ...[...elementClipsOf(project.timeline), ...cardClipsOf(project.timeline)].map((c) => c.theme),
    ...SCENE_KINDS.flatMap((kind) => project.scenes[kind].map((look) => look.theme)),
  ];
}

/** The theme `own` (as a layout preset of an older version has it) becomes in the thumbnail of a new project. */
const asThumbnailTheme = (own: ComponentTheme) =>
  thumbnailWithSetValues({ ...newThumbnailDesign(), theme: own }).theme;

describe('the theme of a new project', () => {
  const at = (accent: string) => ({
    scenes: SCENES,
    autoPlay: false,
    prefs: { ...DEFAULT_PREFS, export: { ...DEFAULT_PREFS.export, accent } },
  });
  const open = (key: string, inputs: typeof INPUTS, store: ProjectMemory = projectMemory()) =>
    startNewProject(openProject(key, SCENES, store), inputs, {
      source: async () => null,
      forgetsGone: true,
    }).then((made) => projectOf(made, DEFAULT_TIMELINE_RULES, FACTS, PLAYER_DIM).project);

  it('is the classic theme in the accent of the settings, in every clip, and the Arc theme in the thumbnail', async () => {
    const project = await open('replay:1', at('#ff5fa2'));
    const themes = themesOf(project);
    expect(themes.length).toBeGreaterThan(10);
    for (const theme of themes) expect(theme).toEqual(classicThemeWithAccent('#ff5fa2'));
    // The new thumbnail is Arc's style in Arc's theme, whatever the accent of the settings.
    expect(project.thumbnail.theme).toEqual(BUILTIN_THEMES.arc);
    const plain = await open('replay:2', INPUTS);
    for (const theme of themesOf(plain)) expect(theme).toEqual(CLASSIC_THEME);
    expect(plain.thumbnail.theme).toEqual(BUILTIN_THEMES.arc);
  });

  it('is the theme of the built-in preset chosen, whatever the accent of the settings', async () => {
    rememberLayoutPreset({ id: 'builtin:showcase', name: 'Showcase' });
    const project = await open('replay:1', at('#ff5fa2'));
    const showcase = BUILTIN_LAYOUT_PRESETS.find((preset) => preset.id === 'builtin:showcase')!;
    const own = showcase.parts.scenes.playerCard[0]!.theme;
    expect(own.baseId).not.toBe('classic');
    for (const theme of themesOf(project)) expect(theme).toEqual(own);
    // The preset has no thumbnail of its own: the default design, Arc's style in the Arc theme.
    expect(project.thumbnail.theme).toEqual(BUILTIN_THEMES.arc);
  });

  it('starts the thumbnail in the Arc theme with Mods size 72 from Stable+, Showcase, No HUD and no start', async () => {
    for (const [id, name] of [
      ['builtin:stable-plus', 'Stable+'],
      ['builtin:showcase', 'Showcase'],
      ['builtin:no-hud', 'No HUD'],
    ] as const) {
      rememberLayoutPreset({ id, name });
      const project = await open('replay:1', at('#ff5fa2'));
      expect(project.thumbnail.styleId, name).toBe('builtin:thumbnail.arc');
      expect(project.thumbnail.theme, name).toEqual(BUILTIN_THEMES.arc);
      expect(project.thumbnail.options.modsSize, name).toBe(72);
    }
  });

  it('follows the accent of the settings for a built-in preset in the classic theme', async () => {
    rememberLayoutPreset({ id: 'builtin:stable-plus', name: 'Stable+' });
    const project = await open('replay:1', at('#00ff00'));
    for (const theme of themesOf(project)) expect(theme).toEqual(classicThemeWithAccent('#00ff00'));
  });

  it('is that of a saved layout preset of an older version that has only a theme, in every clip', async () => {
    const own = { ...CLASSIC_THEME, accent: '#12ab34', baseId: 'director' } as typeof CLASSIC_THEME;
    const layoutPreset = newLayoutPreset('Colours', { theme: own }, '0.2.2', null);
    rememberLayoutPreset(MINE);
    const project = await startNewProject(
      openProject('replay:1', SCENES, projectMemory()),
      at('#ff5fa2'),
      {
        source: async (id) => (id === '7' ? layoutPreset : null),
        forgetsGone: true,
      },
    ).then((made) => projectOf(made, DEFAULT_TIMELINE_RULES, FACTS, PLAYER_DIM).project);
    for (const theme of themesOf(project)) expect(theme).toEqual(own);
    // The thumbnail is pasted the theme too, with what its style drew with written into it.
    expect(project.thumbnail.theme).toEqual(asThumbnailTheme(own));
  });

  it('is not used from a saved layout preset of an older version that has a theme and no part that carries one', async () => {
    const own = { ...CLASSIC_THEME, accent: '#12ab34', baseId: 'director' } as typeof CLASSIC_THEME;
    const layoutPreset = newLayoutPreset(
      'Colours',
      { theme: own, cursor: sampleLayoutPreset().parts.cursor! },
      '0.2.2',
      null,
    );
    rememberLayoutPreset(MINE);
    const project = await startNewProject(
      openProject('replay:1', SCENES, projectMemory()),
      at('#ff5fa2'),
      {
        source: async (id) => (id === '7' ? layoutPreset : null),
        forgetsGone: true,
      },
    ).then((made) => projectOf(made, DEFAULT_TIMELINE_RULES, FACTS, PLAYER_DIM).project);
    for (const theme of themesOf(project)) expect(theme).toEqual(classicThemeWithAccent('#ff5fa2'));
    expect(project.thumbnail.theme).toEqual(BUILTIN_THEMES.arc);
  });

  it('is kept by a stored project when the accent of the settings changes later', async () => {
    const store = projectMemory();
    const first = await open('replay:1', at('#ff5fa2'), store);
    saveProject('replay:1', first, store);
    const again = await open('replay:1', at('#00ff00'), store);
    for (const theme of themesOf(again)) expect(theme).toEqual(classicThemeWithAccent('#ff5fa2'));
    expect(again.thumbnail).toEqual(first.thumbnail);
  });
});
