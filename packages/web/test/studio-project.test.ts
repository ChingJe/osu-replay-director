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
import { layoutPresetLook, projectOf, settingsScenes } from '../src/project/project.ts';
import type { StudioProject } from '../src/project/project.ts';
import {
  FACTS,
  loadProject,
  newState,
  openProject,
  projectMemory,
  saveProject,
} from './project-fixtures.ts';

const CENTRED = settingsScenes({ scenes: DEFAULT_SCENE_STYLE });
const LEFT_CLASSIC = settingsScenes({ scenes: { ...DEFAULT_SCENE_STYLE, align: 'left' } });

/** A stored project that lacks its scenes. */
function storedWithoutScenes(project: StudioProject): unknown {
  const { scenes: _scenes, ...rest } = project;
  return rest;
}

describe('the scenes of a project', () => {
  it('come from the export settings for a new project', () => {
    expect(CENTRED.playerCard).toEqual({
      styleId: 'builtin:playerCard.classic',
      options: { align: 'center', accent: 'accent' },
    });
    // The left-aligned card is the classic card with its alignment option.
    expect(LEFT_CLASSIC.playerCard).toEqual({
      styleId: 'builtin:playerCard.classic',
      options: { align: 'left', accent: 'accent' },
    });
    expect(LEFT_CLASSIC.beatmapCard).toEqual({
      styleId: 'builtin:beatmapCard.classic',
      options: { align: 'left', accent: 'accent' },
    });
    // There is no scene of its own for a failure: the results come after the failure effect.
    expect(Object.keys(CENTRED).sort()).toEqual(['beatmapCard', 'playerCard', 'results']);
    const fresh = loadProject('replay:1', LEFT_CLASSIC, projectMemory());
    expect(fresh.scenes).toEqual(LEFT_CLASSIC);
    // A copy: changing the project leaves the defaults.
    fresh.scenes.results.styleId = 'x';
    expect(LEFT_CLASSIC.results.styleId).toBe('builtin:results.classic');
  });

  it('start the project afresh when a stored project has none', () => {
    const store = projectMemory();
    const old = storedWithoutScenes({
      ...loadProject('replay:1', CENTRED, projectMemory()),
      edited: true,
    });
    store.set('replay:1', old);
    const first = loadProject('replay:1', LEFT_CLASSIC, store);
    expect(first.scenes).toEqual(LEFT_CLASSIC);
    expect(first.edited).toBe(false);
  });

  it('are kept with the project, and are not given to the next new one', () => {
    const store = projectMemory();
    const project = loadProject('replay:1', CENTRED, store);
    const scenes = {
      ...project.scenes,
      playerCard: {
        styleId: 'builtin:playerCard.compact',
        options: { stats: true, playCount: false, accent: 'accent' },
      },
    };
    saveProject('replay:1', { ...project, scenes }, store);
    expect(loadProject('replay:1', CENTRED, store).scenes).toEqual(scenes);
    // A new project starts from the settings (or the preset chosen), not from this look.
    expect(loadProject('replay:2', LEFT_CLASSIC, store).scenes).toEqual(LEFT_CLASSIC);
  });

  it('fall back to the scene’s default for a style this version does not have', () => {
    const store = projectMemory();
    const project = loadProject('replay:1', CENTRED, store);
    const scenes = {
      ...project.scenes,
      results: { styleId: 'builtin:results.poster', options: { big: true } },
    };
    saveProject('replay:1', { ...project, scenes }, store);
    const read = loadProject('replay:1', CENTRED, store);
    expect(read.scenes.results).toEqual({
      styleId: 'builtin:results.arc',
      options: { accent: 'accent', topPlays: true, ppSource: true },
    });
    expect(read.layout).toEqual(defaultLayout());
  });

  it('drop a stored project whose scenes are not scenes', () => {
    const store = projectMemory();
    const project = loadProject('replay:1', CENTRED, store);
    store.set('replay:1', { ...project, edited: true, scenes: 5 });
    expect(loadProject('replay:1', CENTRED, store).edited).toBe(false);
  });

  it('start the project afresh when a stored project is missing a scene', () => {
    const store = projectMemory();
    const project = loadProject('replay:1', CENTRED, store);
    const { playerCard: _gone, ...partial } = project.scenes;
    store.set('replay:1', { ...project, edited: true, scenes: partial });
    const read = loadProject('replay:1', LEFT_CLASSIC, store);
    expect(read.edited).toBe(false);
    expect(read.scenes).toEqual(LEFT_CLASSIC);
  });

  it('start the project afresh when a stored project lacks its thumbnail', () => {
    const store = projectMemory();
    const project = loadProject('replay:1', CENTRED, store);
    const { thumbnail: _thumbnail, ...partial } = project;
    store.set('replay:1', { ...partial, edited: true });
    expect(loadProject('replay:1', CENTRED, store).edited).toBe(false);
  });
});

describe('the media list of a project', () => {
  const PICTURE = { sha256: 'a'.repeat(64), type: 'png' as const, name: 'logo.png' };
  const SOUND = { sha256: 'b'.repeat(64), type: 'mp3' as const, name: 'voice.mp3' };

  it('is empty for a new project', () => {
    expect(loadProject('replay:1', CENTRED, projectMemory()).media).toEqual([]);
  });

  it('is kept, in its order, with the project', () => {
    const store = projectMemory();
    const project = loadProject('replay:1', CENTRED, store);
    saveProject('replay:1', { ...project, media: [SOUND, PICTURE] }, store);
    expect(loadProject('replay:1', CENTRED, store).media).toEqual([SOUND, PICTURE]);
  });

  it('is the project’s own: another project does not get it', () => {
    const store = projectMemory();
    const project = loadProject('replay:1', CENTRED, store);
    saveProject('replay:1', { ...project, media: [PICTURE] }, store);
    expect(loadProject('replay:2', CENTRED, store).media).toEqual([]);
  });

  it('starts the project afresh when a stored project has none', () => {
    const store = projectMemory();
    const project = loadProject('replay:1', CENTRED, store);
    const { media: _media, ...partial } = project;
    store.set('replay:1', { ...partial, edited: true });
    const opened = openProject('replay:1', CENTRED, store);
    expect(opened.kept).toBeNull();
    expect(opened.notice).toContain('could not be used');
    expect(loadProject('replay:1', CENTRED, store).edited).toBe(false);
  });

  it('starts the project afresh when it is not a list of files', () => {
    for (const bad of [5, [{ sha256: 'nope', type: 'png', name: 'x' }], [PICTURE, PICTURE]]) {
      const store = projectMemory();
      const project = loadProject('replay:1', CENTRED, store);
      store.set('replay:1', { ...project, edited: true, media: bad });
      expect(openProject('replay:1', CENTRED, store).kept, JSON.stringify(bad)).toBeNull();
    }
  });

  it('is kept when the time line is made again, and when the play changes', () => {
    const store = projectMemory();
    const project = loadProject('replay:1', CENTRED, store);
    saveProject('replay:1', { ...project, media: [PICTURE], timeline: 5 }, store);
    const rebuilt = projectOf(
      openProject('replay:1', CENTRED, store),
      DEFAULT_TIMELINE_RULES,
      FACTS,
    );
    expect(rebuilt.origin).toBe('rebuilt');
    expect(rebuilt.project.media).toEqual([PICTURE]);
    saveProject('replay:1', { ...project, media: [PICTURE] }, store);
    const longer = { ...FACTS, play: { ...FACTS.play, end: 12_000 } };
    const fitted = projectOf(
      openProject('replay:1', CENTRED, store),
      DEFAULT_TIMELINE_RULES,
      longer,
    );
    expect(fitted.origin).toBe('fitted');
    expect(fitted.project.media).toEqual([PICTURE]);
  });
});

describe('presets and scenes', () => {
  it('apply the scenes a built-in preset names', () => {
    for (const id of ['builtin:stable-plus', 'builtin:showcase', 'builtin:no-hud']) {
      const look = layoutPresetLook(id)!;
      expect(Object.keys(look.scenes).sort(), id).toEqual(
        ['beatmapCard', 'playerCard', 'results'].sort(),
      );
    }
  });

  it('let go of a built-in preset this version does not have, keeping the look', () => {
    const store = projectMemory();
    const project = loadProject('replay:1', CENTRED, store);
    // Minimal was a built-in preset of an earlier version.
    const kept = { ...project, layoutPresetId: 'builtin:minimal', edited: false };
    saveProject('replay:1', kept, store);
    const read = loadProject('replay:1', CENTRED, store);
    expect(read.layoutPresetId).toBeNull();
    expect(read.edited).toBe(true);
    expect(read.layout).toEqual(project.layout);
    // A layout preset's id is kept as it is.
    saveProject('replay:1', { ...project, layoutPresetId: 'layoutPreset:3' }, store);
    expect(loadProject('replay:1', CENTRED, store).layoutPresetId).toBe('layoutPreset:3');
    expect(layoutPresetLook('builtin:minimal')).toBeNull();
  });

  it('give the results of the preset, which a failed play shows too', () => {
    expect(layoutPresetLook('builtin:stable-plus')!.scenes.results.styleId).toBe(
      'builtin:results.classic',
    );
    expect(layoutPresetLook('builtin:showcase')!.scenes.results.styleId).toBe(
      'builtin:results.showcase',
    );
  });

  it('rebuild the time line of a stored project that still has a failure card, keeping its look', () => {
    const store = projectMemory();
    const project = loadProject('replay:1', LEFT_CLASSIC, store);
    // A project saved before the failure card went: its time line has the card.
    const stored = structuredClone(project);
    for (const track of stored.timeline.video) {
      for (const clip of track.clips) {
        if (clip.kind === 'scene' && clip.scene === 'results') {
          (clip as { scene: string }).scene = 'failCard';
        }
      }
    }
    saveProject('replay:1', stored, store);
    const opened = openProject('replay:1', CENTRED, store);
    const { project: read, origin } = projectOf(opened, DEFAULT_TIMELINE_RULES, FACTS);
    expect(origin).toBe('rebuilt');
    expect(read.scenes).toEqual(LEFT_CLASSIC);
    const scenes = read.timeline.video.flatMap((track) =>
      track.clips.flatMap((clip) => (clip.kind === 'scene' ? [clip.scene] : [])),
    );
    expect(scenes).toEqual(['playerCard', 'beatmapCard', 'results']);
  });

  it('mark the look edited when a scene changes, and keep no step for a drag that changed nothing', () => {
    const base = loadProject('replay:1', CENTRED, projectMemory());
    const state = newState({ ...base, layoutPresetId: 'builtin:stable-plus' });
    state.commit(
      {
        scenes: {
          ...state.project.scenes,
          results: { styleId: 'builtin:results.showcase', options: {} },
        },
      },
      'Style of Results',
    );
    expect(state.project.edited).toBe(true);
    expect(state.undo()).toBe('Style of Results');
    expect(state.project.scenes.results.styleId).toBe('builtin:results.classic');
    state.preview({ scenes: structuredClone(state.committed.scenes) });
    state.finish('Nothing');
    expect(state.undoLabel).toBeNull();
  });
});

describe('the stored projects', () => {
  it('are made afresh for a time line that no longer passes', () => {
    const store = projectMemory();
    const project = loadProject('replay:1', CENTRED, projectMemory());
    const broken = { ...project, timeline: { ...project.timeline, video: [{ id: 'x' }] } };
    store.set('replay:1', broken);
    expect(loadProject('replay:1', CENTRED, store).timeline.video.length).toBeGreaterThan(1);
  });

  it.each([
    ['audio missing', undefined],
    ['audio not a list', 5],
    ['a null audio track', [null]],
    ['a null clip', [{ id: 'a', clips: [null] }]],
  ])('are rebuilt, not failed, for a badly shaped time line (%s)', (_name, audio) => {
    const store = projectMemory();
    const project = loadProject('replay:1', CENTRED, projectMemory());
    const broken = { ...project, timeline: { ...project.timeline, audio } };
    store.set('replay:1', broken);
    const opened = openProject('replay:1', CENTRED, store);
    const result = projectOf(opened, DEFAULT_TIMELINE_RULES, FACTS);
    expect(result.origin).toBe('rebuilt');
    expect(result.project.timeline.audio.length).toBeGreaterThan(0);
  });

  it('are kept when the time line passes, and made new when there is none', () => {
    const store = projectMemory();
    saveProject('replay:1', loadProject('replay:1', CENTRED, projectMemory()), store);
    const kept = projectOf(openProject('replay:1', CENTRED, store), DEFAULT_TIMELINE_RULES, FACTS);
    expect(kept.origin).toBe('kept');
    const none = projectOf(openProject('replay:2', CENTRED, store), DEFAULT_TIMELINE_RULES, FACTS);
    expect(none.origin).toBe('new');
  });

  it('fit their time line to the play they are opened for', () => {
    const store = projectMemory();
    const project = loadProject('replay:1', CENTRED, projectMemory());
    saveProject('replay:1', project, store);
    const longer = { ...FACTS, play: { ...FACTS.play, end: FACTS.play.end + 4000 } };
    const read = loadProject('replay:1', CENTRED, store, longer);
    const play = (timeline: typeof read.timeline) =>
      timeline.video.flatMap((t) => t.clips).find((clip) => clip.kind === 'playfield')!;
    expect(play(read.timeline)).toMatchObject({ outPoint: longer.play.end });
  });
});

describe('the thumbnail of a project', () => {
  it('keeps what can be read of a stored thumbnail that does not pass', () => {
    const store = projectMemory();
    const project = loadProject('replay:1', CENTRED, projectMemory());
    const thumbnail = templateDesign('minimal');
    const broken = {
      ...thumbnail,
      elements: [...thumbnail.elements, { ...thumbnail.elements[1], id: 'user-1', rotation: 720 }],
    };
    store.set('replay:1', { ...project, thumbnail: broken });
    const read = loadProject('replay:1', CENTRED, store);
    expect(read.thumbnail).toEqual(thumbnail);
    expect(read.thumbnail.templateId).toBe('minimal');
  });
});

describe('the YouTube text of a project', () => {
  it('starts as the default templates, and stays with the replay', () => {
    const store = projectMemory();
    const project = loadProject('replay:1', CENTRED, store);
    expect(project.youtube).toEqual(DEFAULT_YOUTUBE_TEMPLATES);
    const youtube = { title: '{player} {pp}pp', description: 'Mine' };
    saveProject('replay:1', { ...project, youtube }, store);
    expect(loadProject('replay:1', CENTRED, store).youtube).toEqual(youtube);
    expect(loadProject('replay:2', CENTRED, store).youtube).toEqual(DEFAULT_YOUTUBE_TEMPLATES);
  });

  it('takes the default templates for stored ones that do not pass, or none', () => {
    const store = projectMemory();
    const project = loadProject('replay:1', CENTRED, projectMemory());
    const { youtube: _youtube, ...before } = project;
    store.set('replay:1', { ...project, youtube: { title: 'x'.repeat(501), description: '' } });
    store.set('replay:2', before);
    store.set('replay:3', { ...project, youtube: { title: 'Two\nlines', description: '' } });
    for (const key of ['replay:1', 'replay:2', 'replay:3']) {
      const read = loadProject(key, CENTRED, store);
      expect(read.youtube, key).toEqual(DEFAULT_YOUTUBE_TEMPLATES);
      expect(read.layout, key).toEqual(project.layout);
    }
  });

  it('is undone as one step of the history', () => {
    const state = newState(loadProject('replay:1', CENTRED, projectMemory()));
    state.commit({ youtube: { ...state.project.youtube, title: 'New' } }, 'YouTube title', false);
    expect(state.project.youtube.title).toBe('New');
    expect(state.project.edited).toBe(false);
    expect(state.undo()).toBe('YouTube title');
    expect(state.project.youtube).toEqual(DEFAULT_YOUTUBE_TEMPLATES);
  });

  it('keep the loudness measured for the mix, when the time line passes, and not when it is fitted', () => {
    const KEY = 'a'.repeat(64);
    const store = projectMemory();
    const project = loadProject('replay:1', CENTRED, projectMemory());
    saveProject('replay:1', { ...project, loudness: { key: KEY, lufs: -17.5, peak: 0.8 } }, store);
    const kept = loadProject('replay:1', CENTRED, store);
    expect(kept.loudness).toEqual({ key: KEY, lufs: -17.5, peak: 0.8 });
    // A play that is longer fits the time line: it sounds different, and is measured again.
    const longer = { ...FACTS, play: { ...FACTS.play, end: FACTS.play.end + 4000 } };
    expect(loadProject('replay:1', CENTRED, store, longer).loudness).toBeNull();
  });

  it('read a stored loudness that does not pass as none', () => {
    const store = projectMemory();
    const project = loadProject('replay:1', CENTRED, projectMemory());
    for (const bad of [
      { key: 'short', lufs: -17, peak: 0.5 },
      { key: 'b'.repeat(64), lufs: 'loud', peak: 0.5 },
      { key: 'b'.repeat(64), lufs: -17, peak: -1 },
      { key: 'b'.repeat(64), lufs: -17 },
      // Out of the range the export job accepts: a project value the job would refuse is not kept.
      { key: 'b'.repeat(64), lufs: 500, peak: 0.5 },
      { key: 'b'.repeat(64), lufs: -17, peak: 1e9 },
      'text',
    ]) {
      saveProject('replay:1', { ...project, loudness: bad } as never, store);
      expect(loadProject('replay:1', CENTRED, store).loudness, JSON.stringify(bad)).toBeNull();
    }
    // Silence is stored as null.
    saveProject(
      'replay:1',
      { ...project, loudness: { key: 'c'.repeat(64), lufs: null, peak: 0 } },
      store,
    );
    expect(loadProject('replay:1', CENTRED, store).loudness).toEqual({
      key: 'c'.repeat(64),
      lufs: null,
      peak: 0,
    });
  });
});
