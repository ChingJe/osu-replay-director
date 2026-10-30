/**
 * The scenes of a studio project: a new project takes those of the export settings, one kept
 * before projects had scenes takes them once and keeps them, presets set them (a user preset saved
 * without them leaves them), stored styles this version does not have fall back, and changing a
 * scene marks the look edited.
 */
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PROGRAM_SETTINGS,
  DEFAULT_SCENE_STYLE,
  DEFAULT_YOUTUBE_TEMPLATES,
  defaultLayout,
  templateDesign,
} from '@ord/core';
import {
  loadProject,
  loadUserPresets,
  presetLook,
  saveProject,
  settingsScenes,
} from '../src/studio/project.ts';
import type { StudioProject } from '../src/studio/project.ts';
import { StudioState } from '../src/studio/studio-state.ts';

/** A storage in memory. */
function memory(): Storage {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
  } as Storage;
}

const CENTRED = settingsScenes({ scenes: DEFAULT_SCENE_STYLE });
const LEFT_CLASSIC = settingsScenes({ scenes: { ...DEFAULT_SCENE_STYLE, align: 'left' } });

/** What a project kept by a version before projects had scenes looks like. */
function storedWithoutScenes(project: StudioProject): unknown {
  const { scenes: _scenes, ...rest } = project;
  return rest;
}

describe('the scenes of a project', () => {
  it('come from the export settings for a new project', () => {
    expect(CENTRED.playerCard).toEqual({ styleId: 'builtin:playerCard.centred', options: {} });
    expect(LEFT_CLASSIC.playerCard.styleId).toBe('builtin:playerCard.left');
    expect(LEFT_CLASSIC.beatmapCard.styleId).toBe('builtin:beatmapCard.left');
    // The failure card follows the failure effect.
    expect(LEFT_CLASSIC.failCard).toBeNull();
    expect(CENTRED.failCard).toBeNull();
    const fresh = loadProject('replay:1', DEFAULT_PROGRAM_SETTINGS, LEFT_CLASSIC, memory());
    expect(fresh.scenes).toEqual(LEFT_CLASSIC);
    // A copy: changing the project leaves the defaults.
    fresh.scenes.results.styleId = 'x';
    expect(LEFT_CLASSIC.results.styleId).toBe('builtin:results.classic');
  });

  it('are taken from the settings once by a project kept without them, and kept', () => {
    const store = memory();
    const old = storedWithoutScenes({
      ...loadProject('replay:1', DEFAULT_PROGRAM_SETTINGS, CENTRED, memory()),
      edited: true,
    });
    store.setItem(
      'ord.projects',
      JSON.stringify({ projects: [['replay:1', old]], last: { notALook: true } }),
    );
    const first = loadProject('replay:1', DEFAULT_PROGRAM_SETTINGS, LEFT_CLASSIC, store);
    expect(first.scenes).toEqual(LEFT_CLASSIC);
    expect(first.edited).toBe(true);
    // Kept with them: other settings later do not change them, and the last look stays.
    const again = loadProject('replay:1', DEFAULT_PROGRAM_SETTINGS, CENTRED, store);
    expect(again.scenes).toEqual(LEFT_CLASSIC);
    expect(JSON.parse(store.getItem('ord.projects')!).last).toEqual({ notALook: true });
  });

  it('come from the settings for a new project when the last look has none', () => {
    const store = memory();
    const kept = loadProject('replay:1', DEFAULT_PROGRAM_SETTINGS, CENTRED, store);
    store.setItem(
      'ord.projects',
      JSON.stringify({ projects: [], last: storedWithoutScenes(kept) }),
    );
    expect(loadProject('replay:2', DEFAULT_PROGRAM_SETTINGS, LEFT_CLASSIC, store).scenes).toEqual(
      LEFT_CLASSIC,
    );
  });

  it('are kept with the project and given to the next new one', () => {
    const store = memory();
    const project = loadProject('replay:1', DEFAULT_PROGRAM_SETTINGS, CENTRED, store);
    const scenes = {
      ...project.scenes,
      failCard: { styleId: 'builtin:failCard.failed', options: {} },
    };
    saveProject('replay:1', { ...project, scenes }, store);
    expect(loadProject('replay:1', DEFAULT_PROGRAM_SETTINGS, CENTRED, store).scenes).toEqual(
      scenes,
    );
    expect(loadProject('replay:2', DEFAULT_PROGRAM_SETTINGS, CENTRED, store).scenes).toEqual(
      scenes,
    );
  });

  it('fall back to the scene’s default for a style this version does not have', () => {
    const store = memory();
    const project = loadProject('replay:1', DEFAULT_PROGRAM_SETTINGS, CENTRED, store);
    const scenes = {
      ...project.scenes,
      results: { styleId: 'builtin:results.poster', options: { big: true } },
    };
    saveProject('replay:1', { ...project, scenes }, store);
    const read = loadProject('replay:1', DEFAULT_PROGRAM_SETTINGS, CENTRED, store);
    expect(read.scenes.results).toEqual({ styleId: 'builtin:results.classic', options: {} });
    expect(read.layout).toEqual(defaultLayout());
  });

  it('drop a stored project whose scenes are not scenes', () => {
    const store = memory();
    const project = loadProject('replay:1', DEFAULT_PROGRAM_SETTINGS, CENTRED, store);
    store.setItem(
      'ord.projects',
      JSON.stringify({
        projects: [['replay:1', { ...project, edited: true, scenes: 5 }]],
        last: null,
      }),
    );
    expect(loadProject('replay:1', DEFAULT_PROGRAM_SETTINGS, CENTRED, store).edited).toBe(false);
  });

  it('take the defaults for the scenes a stored project is missing, and keep the rest', () => {
    const store = memory();
    const project = loadProject('replay:1', DEFAULT_PROGRAM_SETTINGS, CENTRED, store);
    const showcase = { styleId: 'builtin:results.showcase', options: {} };
    const { playerCard: _gone, ...partial } = { ...project.scenes, results: showcase };
    store.setItem(
      'ord.projects',
      JSON.stringify({
        projects: [
          ['replay:1', { ...project, edited: true, scenes: { ...partial, beatmapCard: 5 } }],
        ],
        last: null,
      }),
    );
    const read = loadProject('replay:1', DEFAULT_PROGRAM_SETTINGS, LEFT_CLASSIC, store);
    expect(read.edited).toBe(true);
    expect(read.scenes.playerCard).toEqual(LEFT_CLASSIC.playerCard);
    expect(read.scenes.beatmapCard).toEqual(LEFT_CLASSIC.beatmapCard);
    expect(read.scenes.results.styleId).toBe('builtin:results.showcase');
    // Kept again complete, so later defaults do not change them.
    expect(loadProject('replay:1', DEFAULT_PROGRAM_SETTINGS, CENTRED, store).scenes).toEqual(
      read.scenes,
    );
    // A user preset kept without some scenes takes the scenes' defaults for those.
    store.setItem(
      'ord.presets',
      JSON.stringify([
        {
          id: 'user:1',
          name: 'Old',
          layout: defaultLayout(),
          theme: null,
          scenes: { results: showcase },
        },
      ]),
    );
    const preset = loadUserPresets(store)[0]!;
    expect(preset.scenes!.results.styleId).toBe('builtin:results.showcase');
    expect(preset.scenes!.playerCard).toEqual(CENTRED.playerCard);
    expect(preset.scenes!.failCard).toBeNull();
  });
});

describe('presets and scenes', () => {
  it('apply the scenes a built-in preset names', () => {
    for (const id of ['builtin:stable-plus', 'builtin:showcase', 'builtin:no-hud']) {
      const look = presetLook(id, [])!;
      expect(Object.keys(look.scenes!).sort(), id).toEqual(
        ['beatmapCard', 'failCard', 'playerCard', 'results'].sort(),
      );
    }
  });

  it('let go of a built-in preset this version does not have, keeping the look', () => {
    const store = memory();
    const project = loadProject('replay:1', DEFAULT_PROGRAM_SETTINGS, CENTRED, store);
    // Minimal was a built-in preset of an earlier version.
    const kept = { ...project, presetId: 'builtin:minimal', edited: false };
    saveProject('replay:1', kept, store);
    const read = loadProject('replay:1', DEFAULT_PROGRAM_SETTINGS, CENTRED, store);
    expect(read.presetId).toBeNull();
    expect(read.edited).toBe(true);
    expect(read.layout).toEqual(project.layout);
    // A new project from that look too; a user's preset is kept as it is.
    expect(loadProject('replay:2', DEFAULT_PROGRAM_SETTINGS, CENTRED, store).presetId).toBeNull();
    saveProject('replay:1', { ...project, presetId: 'user:3' }, store);
    expect(loadProject('replay:1', DEFAULT_PROGRAM_SETTINGS, CENTRED, store).presetId).toBe(
      'user:3',
    );
    expect(presetLook('builtin:minimal', [])).toBeNull();
  });

  it('let the failure card follow the effect unless the preset has a card of its own', () => {
    // Stable+ names the partial result, which belongs to the freeze effect: it follows.
    expect(presetLook('builtin:stable-plus', [])!.scenes!.failCard).toBeNull();
    expect(presetLook('builtin:no-hud', [])!.scenes!.failCard).toBeNull();
    // Showcase's compact card belongs to its look: it is chosen.
    expect(presetLook('builtin:showcase', [])!.scenes!.failCard).toEqual({
      styleId: 'builtin:failCard.compact',
      options: { judgements: true },
    });
  });

  it('keep a chosen failure card, and read one stored as null or not at all as following', () => {
    const store = memory();
    const project = loadProject('replay:1', DEFAULT_PROGRAM_SETTINGS, CENTRED, store);
    const chosen = { styleId: 'builtin:failCard.failed', options: {} };
    saveProject('replay:1', { ...project, scenes: { ...project.scenes, failCard: chosen } }, store);
    expect(
      loadProject('replay:1', DEFAULT_PROGRAM_SETTINGS, CENTRED, store).scenes.failCard,
    ).toEqual(chosen);
    const { failCard: _card, ...withoutCard } = project.scenes;
    saveProject('replay:1', { ...project, scenes: withoutCard as typeof project.scenes }, store);
    expect(
      loadProject('replay:1', DEFAULT_PROGRAM_SETTINGS, CENTRED, store).scenes.failCard,
    ).toBeNull();
  });

  it("keep a user preset's scenes, and leave them for one saved without", () => {
    const store = memory();
    const scenes = { ...CENTRED, failCard: { styleId: 'builtin:failCard.failed', options: {} } };
    store.setItem(
      'ord.presets',
      JSON.stringify([
        { id: 'user:1', name: 'Mine', layout: defaultLayout(), theme: null, scenes },
      ]),
    );
    expect(presetLook('user:1', loadUserPresets(store))!.scenes).toEqual(scenes);
    const old = memory();
    old.setItem(
      'ord.presets',
      JSON.stringify([{ id: 'user:1', name: 'Old', layout: defaultLayout(), theme: null }]),
    );
    const presets = loadUserPresets(old);
    expect(presets[0]!.scenes).toBeNull();
    const look = presetLook('user:1', presets)!;
    expect(look.scenes).toBeUndefined();
    expect(look.layout).toEqual(defaultLayout());
  });

  it('read presets saved before presets had scenes, and with null scenes', () => {
    const store = memory();
    store.setItem(
      'ord.presets',
      JSON.stringify([
        { id: 'user:1', name: 'Old', layout: defaultLayout(), theme: null },
        { id: 'user:2', name: 'New', layout: defaultLayout(), theme: null, scenes: CENTRED },
        { id: 'user:3', name: 'Nulls', layout: defaultLayout(), theme: null, scenes: null },
      ]),
    );
    const presets = loadUserPresets(store);
    expect(presets.map((preset) => preset.name)).toEqual(['Old', 'New', 'Nulls']);
    expect(presets[0]!.scenes).toBeNull();
    expect(presets[1]!.scenes).toEqual(CENTRED);
    expect(presets[2]!.scenes).toBeNull();
  });

  it('mark the look edited when a scene changes, and keep no step for a drag that changed nothing', () => {
    const base = loadProject('replay:1', DEFAULT_PROGRAM_SETTINGS, CENTRED, memory());
    const state = new StudioState({ ...base, presetId: 'builtin:stable-plus' });
    state.commit(
      {
        scenes: {
          ...state.project.scenes,
          failCard: { styleId: 'builtin:failCard.failed', options: {} },
        },
      },
      'Style of Failure card',
    );
    expect(state.project.edited).toBe(true);
    expect(state.undo()).toBe('Style of Failure card');
    expect(state.project.scenes.failCard).toBeNull();
    state.preview({ scenes: structuredClone(state.committed.scenes) });
    state.finish('Nothing');
    expect(state.undoLabel).toBeNull();
  });
});

describe('the thumbnail of a project', () => {
  it('keeps what can be read of a stored thumbnail that does not pass', () => {
    const store = memory();
    const project = loadProject('replay:1', DEFAULT_PROGRAM_SETTINGS, CENTRED, memory());
    const thumbnail = templateDesign('minimal');
    const broken = {
      ...thumbnail,
      elements: [...thumbnail.elements, { ...thumbnail.elements[1], id: 'user-1', rotation: 720 }],
    };
    store.setItem(
      'ord.projects',
      JSON.stringify({ projects: [['replay:1', { ...project, thumbnail: broken }]], last: null }),
    );
    const read = loadProject('replay:1', DEFAULT_PROGRAM_SETTINGS, CENTRED, store);
    expect(read.thumbnail).toEqual(thumbnail);
    expect(read.thumbnail.templateId).toBe('minimal');
  });
});

describe('the YouTube text of a project', () => {
  it('starts as the default templates, and carries to the next replay', () => {
    const store = memory();
    const project = loadProject('replay:1', DEFAULT_PROGRAM_SETTINGS, CENTRED, store);
    expect(project.youtube).toEqual(DEFAULT_YOUTUBE_TEMPLATES);
    const youtube = { title: '{player} {pp}pp', description: 'Mine' };
    saveProject('replay:1', { ...project, youtube }, store);
    expect(loadProject('replay:1', DEFAULT_PROGRAM_SETTINGS, CENTRED, store).youtube).toEqual(
      youtube,
    );
    expect(loadProject('replay:2', DEFAULT_PROGRAM_SETTINGS, CENTRED, store).youtube).toEqual(
      youtube,
    );
  });

  it('takes the default templates for stored ones that do not pass, or none', () => {
    const store = memory();
    const project = loadProject('replay:1', DEFAULT_PROGRAM_SETTINGS, CENTRED, memory());
    const { youtube: _youtube, ...before } = project;
    store.setItem(
      'ord.projects',
      JSON.stringify({
        projects: [
          ['replay:1', { ...project, youtube: { title: 'x'.repeat(501), description: '' } }],
          ['replay:2', before],
          ['replay:3', { ...project, youtube: { title: 'Two\nlines', description: '' } }],
        ],
        last: null,
      }),
    );
    for (const key of ['replay:1', 'replay:2', 'replay:3']) {
      const read = loadProject(key, DEFAULT_PROGRAM_SETTINGS, CENTRED, store);
      expect(read.youtube, key).toEqual(DEFAULT_YOUTUBE_TEMPLATES);
      expect(read.layout, key).toEqual(project.layout);
    }
  });

  it('is undone as one step of the history', () => {
    const state = new StudioState(
      loadProject('replay:1', DEFAULT_PROGRAM_SETTINGS, CENTRED, memory()),
    );
    state.commit({ youtube: { ...state.project.youtube, title: 'New' } }, 'YouTube title', false);
    expect(state.project.youtube.title).toBe('New');
    expect(state.project.edited).toBe(false);
    expect(state.undo()).toBe('YouTube title');
    expect(state.project.youtube).toEqual(DEFAULT_YOUTUBE_TEMPLATES);
  });
});
