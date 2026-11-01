/**
 * The scenes of a studio project: a new project takes those of the export settings, a stored
 * project missing a scene (or any field) is rebuilt, presets set them, stored styles this version
 * does not have fall back, and changing a scene marks the look edited.
 */
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SCENE_STYLE,
  DEFAULT_YOUTUBE_TEMPLATES,
  defaultLayout,
  templateDesign,
} from '@ord/core';
import { DEFAULT_TIMELINE_RULES } from '@ord/core/edit';
import {
  openProject,
  presetLook,
  projectOf,
  saveProject,
  settingsScenes,
} from '../src/studio/project.ts';
import type { StudioProject } from '../src/studio/project.ts';
import { FACTS, loadProject, newState } from './project-fixtures.ts';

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

/** A stored project that lacks its scenes. */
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
    const fresh = loadProject('replay:1', LEFT_CLASSIC, memory());
    expect(fresh.scenes).toEqual(LEFT_CLASSIC);
    // A copy: changing the project leaves the defaults.
    fresh.scenes.results.styleId = 'x';
    expect(LEFT_CLASSIC.results.styleId).toBe('builtin:results.classic');
  });

  it('start the project afresh when a stored project has none', () => {
    const store = memory();
    const old = storedWithoutScenes({
      ...loadProject('replay:1', CENTRED, memory()),
      edited: true,
    });
    store.setItem(
      'ord.projects',
      JSON.stringify({ version: 1, projects: [['replay:1', old]], last: { notALook: true } }),
    );
    const first = loadProject('replay:1', LEFT_CLASSIC, store);
    expect(first.scenes).toEqual(LEFT_CLASSIC);
    expect(first.edited).toBe(false);
  });

  it('come from the settings for a new project when the last look has none', () => {
    const store = memory();
    const kept = loadProject('replay:1', CENTRED, store);
    store.setItem(
      'ord.projects',
      JSON.stringify({ version: 1, projects: [], last: storedWithoutScenes(kept) }),
    );
    expect(loadProject('replay:2', LEFT_CLASSIC, store).scenes).toEqual(LEFT_CLASSIC);
  });

  it('are kept with the project and given to the next new one', () => {
    const store = memory();
    const project = loadProject('replay:1', CENTRED, store);
    const scenes = {
      ...project.scenes,
      failCard: { styleId: 'builtin:failCard.failed', options: {} },
    };
    saveProject('replay:1', { ...project, scenes }, store);
    expect(loadProject('replay:1', CENTRED, store).scenes).toEqual(scenes);
    expect(loadProject('replay:2', CENTRED, store).scenes).toEqual(scenes);
  });

  it('fall back to the scene’s default for a style this version does not have', () => {
    const store = memory();
    const project = loadProject('replay:1', CENTRED, store);
    const scenes = {
      ...project.scenes,
      results: { styleId: 'builtin:results.poster', options: { big: true } },
    };
    saveProject('replay:1', { ...project, scenes }, store);
    const read = loadProject('replay:1', CENTRED, store);
    expect(read.scenes.results).toEqual({ styleId: 'builtin:results.classic', options: {} });
    expect(read.layout).toEqual(defaultLayout());
  });

  it('drop a stored project whose scenes are not scenes', () => {
    const store = memory();
    const project = loadProject('replay:1', CENTRED, store);
    store.setItem(
      'ord.projects',
      JSON.stringify({
        version: 1,
        projects: [['replay:1', { ...project, edited: true, scenes: 5 }]],
        last: null,
      }),
    );
    expect(loadProject('replay:1', CENTRED, store).edited).toBe(false);
  });

  it('start the project afresh when a stored project is missing a scene', () => {
    const store = memory();
    const project = loadProject('replay:1', CENTRED, store);
    const { playerCard: _gone, ...partial } = project.scenes;
    store.setItem(
      'ord.projects',
      JSON.stringify({
        version: 1,
        projects: [['replay:1', { ...project, edited: true, scenes: partial }]],
        last: null,
      }),
    );
    const read = loadProject('replay:1', LEFT_CLASSIC, store);
    expect(read.edited).toBe(false);
    expect(read.scenes).toEqual(LEFT_CLASSIC);
  });

  it('start the project afresh when a stored project lacks its thumbnail', () => {
    const store = memory();
    const project = loadProject('replay:1', CENTRED, store);
    const { thumbnail: _thumbnail, ...partial } = project;
    store.setItem(
      'ord.projects',
      JSON.stringify({
        version: 1,
        projects: [['replay:1', { ...partial, edited: true }]],
        last: null,
      }),
    );
    expect(loadProject('replay:1', CENTRED, store).edited).toBe(false);
  });
});

describe('presets and scenes', () => {
  it('apply the scenes a built-in preset names', () => {
    for (const id of ['builtin:stable-plus', 'builtin:showcase', 'builtin:no-hud']) {
      const look = presetLook(id)!;
      expect(Object.keys(look.scenes).sort(), id).toEqual(
        ['beatmapCard', 'failCard', 'playerCard', 'results'].sort(),
      );
    }
  });

  it('let go of a built-in preset this version does not have, keeping the look', () => {
    const store = memory();
    const project = loadProject('replay:1', CENTRED, store);
    // Minimal was a built-in preset of an earlier version.
    const kept = { ...project, presetId: 'builtin:minimal', edited: false };
    saveProject('replay:1', kept, store);
    const read = loadProject('replay:1', CENTRED, store);
    expect(read.presetId).toBeNull();
    expect(read.edited).toBe(true);
    expect(read.layout).toEqual(project.layout);
    // A new project from that look too; a profile's id is kept as it is.
    expect(loadProject('replay:2', CENTRED, store).presetId).toBeNull();
    saveProject('replay:1', { ...project, presetId: 'profile:3' }, store);
    expect(loadProject('replay:1', CENTRED, store).presetId).toBe('profile:3');
    expect(presetLook('builtin:minimal')).toBeNull();
  });

  it('let the failure card follow the effect unless the preset has a card of its own', () => {
    // Stable+ names the partial result, which belongs to the freeze effect: it follows.
    expect(presetLook('builtin:stable-plus')!.scenes.failCard).toBeNull();
    expect(presetLook('builtin:no-hud')!.scenes.failCard).toBeNull();
    // Showcase's compact card belongs to its look: it is chosen.
    expect(presetLook('builtin:showcase')!.scenes.failCard).toEqual({
      styleId: 'builtin:failCard.compact',
      options: { judgements: true },
    });
  });

  it('keep a chosen failure card, and read one stored as null or not at all as following', () => {
    const store = memory();
    const project = loadProject('replay:1', CENTRED, store);
    const chosen = { styleId: 'builtin:failCard.failed', options: {} };
    saveProject('replay:1', { ...project, scenes: { ...project.scenes, failCard: chosen } }, store);
    expect(loadProject('replay:1', CENTRED, store).scenes.failCard).toEqual(chosen);
    const { failCard: _card, ...withoutCard } = project.scenes;
    saveProject('replay:1', { ...project, scenes: withoutCard as typeof project.scenes }, store);
    expect(loadProject('replay:1', CENTRED, store).scenes.failCard).toBeNull();
  });

  it('mark the look edited when a scene changes, and keep no step for a drag that changed nothing', () => {
    const base = loadProject('replay:1', CENTRED, memory());
    const state = newState({ ...base, presetId: 'builtin:stable-plus' });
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

describe('the stored projects', () => {
  it('are dropped whole when they were stored in another format', () => {
    const store = memory();
    const project = loadProject('replay:1', CENTRED, memory());
    saveProject('replay:1', { ...project, edited: true }, store);
    expect(loadProject('replay:1', CENTRED, store).edited).toBe(true);
    const stored = JSON.parse(store.getItem('ord.projects')!);
    for (const version of [undefined, 0, 2]) {
      store.setItem('ord.projects', JSON.stringify({ ...stored, version }));
      const read = loadProject('replay:1', CENTRED, store);
      expect(read.edited).toBe(false);
      expect(read.timeline.video.length).toBeGreaterThan(0);
    }
  });

  it('are made afresh for a time line that no longer passes', () => {
    const store = memory();
    const project = loadProject('replay:1', CENTRED, memory());
    const broken = { ...project, timeline: { ...project.timeline, video: [{ id: 'x' }] } };
    store.setItem(
      'ord.projects',
      JSON.stringify({ version: 1, projects: [['replay:1', broken]], last: null }),
    );
    expect(loadProject('replay:1', CENTRED, store).timeline.video.length).toBeGreaterThan(1);
  });

  it.each([
    ['audio missing', undefined],
    ['audio not a list', 5],
    ['a null audio track', [null]],
    ['a null clip', [{ id: 'a', clips: [null] }]],
  ])('are rebuilt, not failed, for a badly shaped time line (%s)', (_name, audio) => {
    const store = memory();
    const project = loadProject('replay:1', CENTRED, memory());
    const broken = { ...project, timeline: { ...project.timeline, audio } };
    store.setItem(
      'ord.projects',
      JSON.stringify({ version: 1, projects: [['replay:1', broken]], last: null }),
    );
    const opened = openProject('replay:1', CENTRED, store);
    const result = projectOf(opened, DEFAULT_TIMELINE_RULES, FACTS);
    expect(result.origin).toBe('rebuilt');
    expect(result.project.timeline.audio.length).toBeGreaterThan(0);
  });

  it('are kept when the time line passes, and made new when there is none', () => {
    const store = memory();
    saveProject('replay:1', loadProject('replay:1', CENTRED, memory()), store);
    const kept = projectOf(openProject('replay:1', CENTRED, store), DEFAULT_TIMELINE_RULES, FACTS);
    expect(kept.origin).toBe('kept');
    const none = projectOf(openProject('replay:2', CENTRED, store), DEFAULT_TIMELINE_RULES, FACTS);
    expect(none.origin).toBe('new');
  });

  it('fit their time line to the play they are opened for', () => {
    const store = memory();
    const project = loadProject('replay:1', CENTRED, memory());
    saveProject('replay:1', project, store);
    const longer = { ...FACTS, play: { ...FACTS.play, end: FACTS.play.end + 4000 } };
    const read = loadProject('replay:1', CENTRED, store, longer);
    const play = (timeline: typeof read.timeline) =>
      timeline.video.flatMap((t) => t.clips).find((clip) => clip.kind === 'gameplay')!;
    expect(play(read.timeline)).toMatchObject({ outPoint: longer.play.end });
  });
});

describe('the thumbnail of a project', () => {
  it('keeps what can be read of a stored thumbnail that does not pass', () => {
    const store = memory();
    const project = loadProject('replay:1', CENTRED, memory());
    const thumbnail = templateDesign('minimal');
    const broken = {
      ...thumbnail,
      elements: [...thumbnail.elements, { ...thumbnail.elements[1], id: 'user-1', rotation: 720 }],
    };
    store.setItem(
      'ord.projects',
      JSON.stringify({
        version: 1,
        projects: [['replay:1', { ...project, thumbnail: broken }]],
        last: null,
      }),
    );
    const read = loadProject('replay:1', CENTRED, store);
    expect(read.thumbnail).toEqual(thumbnail);
    expect(read.thumbnail.templateId).toBe('minimal');
  });
});

describe('the YouTube text of a project', () => {
  it('starts as the default templates, and carries to the next replay', () => {
    const store = memory();
    const project = loadProject('replay:1', CENTRED, store);
    expect(project.youtube).toEqual(DEFAULT_YOUTUBE_TEMPLATES);
    const youtube = { title: '{player} {pp}pp', description: 'Mine' };
    saveProject('replay:1', { ...project, youtube }, store);
    expect(loadProject('replay:1', CENTRED, store).youtube).toEqual(youtube);
    expect(loadProject('replay:2', CENTRED, store).youtube).toEqual(youtube);
  });

  it('takes the default templates for stored ones that do not pass, or none', () => {
    const store = memory();
    const project = loadProject('replay:1', CENTRED, memory());
    const { youtube: _youtube, ...before } = project;
    store.setItem(
      'ord.projects',
      JSON.stringify({
        version: 1,
        projects: [
          ['replay:1', { ...project, youtube: { title: 'x'.repeat(501), description: '' } }],
          ['replay:2', before],
          ['replay:3', { ...project, youtube: { title: 'Two\nlines', description: '' } }],
        ],
        last: null,
      }),
    );
    for (const key of ['replay:1', 'replay:2', 'replay:3']) {
      const read = loadProject(key, CENTRED, store);
      expect(read.youtube, key).toEqual(DEFAULT_YOUTUBE_TEMPLATES);
      expect(read.layout, key).toEqual(project.layout);
    }
  });

  it('is undone as one step of the history', () => {
    const state = newState(loadProject('replay:1', CENTRED, memory()));
    state.commit({ youtube: { ...state.project.youtube, title: 'New' } }, 'YouTube title', false);
    expect(state.project.youtube.title).toBe('New');
    expect(state.project.edited).toBe(false);
    expect(state.undo()).toBe('YouTube title');
    expect(state.project.youtube).toEqual(DEFAULT_YOUTUBE_TEMPLATES);
  });
});
