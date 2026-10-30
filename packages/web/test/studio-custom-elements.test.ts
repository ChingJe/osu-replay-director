/**
 * The elements the user adds in the studio: adding (at the middle, in the default style, at most
 * 100), deleting (only those), undoing; the files their layouts name, as style profiles pack
 * them; and the files the page's projects keep.
 */
import { describe, expect, it } from 'vitest';
import {
  checkProfile,
  DEFAULT_PROGRAM_SETTINGS,
  DEFAULT_SCENE_STYLE,
  DEFAULT_YOUTUBE_TEMPLATES,
  defaultLayout,
  MAX_ADDED_ELEMENTS,
  templateDesign,
  timelineFromProgram,
} from '@ord/core';
import type { AssetInfo, VideoLayout } from '@ord/core';
import { newProfile, profileSavedTo } from '../src/profiles-ui/profile-look.ts';
import { profileAssets } from '../src/assets/asset-catalogue.ts';
import {
  addCustomElement,
  toggleScene,
  canDelete,
  deleteElement,
  elementOf,
  setOption,
} from '../src/studio/layout-edit.ts';
import { saveProject, settingsScenes, storedAssetHashes } from '../src/studio/project.ts';
import type { StudioProject } from '../src/studio/project.ts';
import { StudioState } from '../src/studio/studio-state.ts';

const PICTURE: AssetInfo = { sha256: 'a'.repeat(64), type: 'gif', name: 'wave.gif', bytes: 1234 };
const LIBRARY = new Map([[PICTURE.sha256, PICTURE]]);

function memory() {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  };
}

function project(layout: VideoLayout = defaultLayout()): StudioProject {
  return {
    layout,
    theme: null,
    scenes: settingsScenes({ scenes: DEFAULT_SCENE_STYLE }),
    timeline: timelineFromProgram({ ...DEFAULT_PROGRAM_SETTINGS, segments: [] }),
    presetId: null,
    edited: false,
    thumbnail: templateDesign(),
    thumbnailSource: { kind: 'project' },
    youtube: { ...DEFAULT_YOUTUBE_TEMPLATES },
  };
}

/** The default layout with an image of {@link PICTURE}. */
function withPicture(): VideoLayout {
  const added = addCustomElement(defaultLayout(), 'image')!;
  return setOption(added.layout, added.id, 'file', PICTURE.sha256);
}

describe('adding the elements of the user', () => {
  it('adds each kind on top, at the middle, in its default style, with an id of its own', () => {
    const text = addCustomElement(defaultLayout(), 'text')!;
    const logo = addCustomElement(text.layout, 'logo')!;
    expect([text.id, logo.id]).toEqual(['custom-1', 'custom-2']);
    expect(logo.layout.elements.at(-1)).toMatchObject({
      id: 'custom-2',
      type: 'logo',
      styleId: 'builtin:logo.ring',
      options: { channel: 'My Channel', colour: 'accent' },
      rect: { x: 885, y: 465, width: 150, height: 150 },
      scenes: ['gameplay'],
      visible: true,
    });
    expect(elementOf(text.layout, 'custom-1').options.text).toBe('New text');
    // A freed id is taken again.
    const image = addCustomElement(deleteElement(logo.layout, 'custom-1'), 'image')!;
    expect(image.id).toBe('custom-1');
  });

  it('adds one to the scene the monitor shows, which it can then show in any scene', () => {
    const { layout, id } = addCustomElement(defaultLayout(), 'text', 'results')!;
    expect(elementOf(layout, id).scenes).toEqual(['results']);
    // Every scene, in the time line's order.
    const all = (['failCard', 'playerCard', 'gameplay', 'beatmapCard'] as const).reduce(
      (next, scene) => toggleScene(next, id, scene),
      layout,
    );
    expect(elementOf(all, id).scenes).toEqual([
      'gameplay',
      'playerCard',
      'beatmapCard',
      'results',
      'failCard',
    ]);
  });

  it('adds a video muted, looping and fitted whole, with no file yet', () => {
    const video = addCustomElement(defaultLayout(), 'video')!;
    expect(video.layout.elements.at(-1)).toMatchObject({
      type: 'video',
      styleId: 'builtin:video.plain',
      options: { file: '', fit: 'contain', loop: true, audio: 'muted', volume: 100 },
      rect: { x: 800, y: 450, width: 320, height: 180 },
      scenes: ['gameplay'],
    });
  });

  it(`refuses more than ${MAX_ADDED_ELEMENTS}`, () => {
    let layout = defaultLayout();
    for (let n = 0; n < MAX_ADDED_ELEMENTS; n++) layout = addCustomElement(layout, 'text')!.layout;
    expect(addCustomElement(layout, 'logo')).toBeNull();
  });

  it('deletes only them: a built-in element is hidden instead', () => {
    const { layout, id } = addCustomElement(defaultLayout(), 'text')!;
    expect(canDelete(elementOf(layout, id))).toBe(true);
    expect(canDelete(elementOf(layout, 'pp'))).toBe(false);
    expect(deleteElement(layout, id).elements.some((element) => element.id === id)).toBe(false);
    expect(() => deleteElement(layout, 'pp')).toThrow(/hide it instead/);
  });

  it('is undone and redone as one step each, the element spans going with it', () => {
    const state = new StudioState(project());
    const { layout, id } = addCustomElement(state.layout, 'image')!;
    state.commit({ layout }, 'Add Image');
    state.commit(
      {
        timeline: {
          ...state.timeline,
          spans: [{ elementId: id, clipId: 'results', start: 0, end: 1000 }],
        },
      },
      'Span',
    );
    state.commit({ layout: deleteElement(state.layout, id) }, 'Delete Image');
    expect(state.timeline.spans).toEqual([]);
    state.undo();
    expect(state.layout.elements.some((element) => element.id === id)).toBe(true);
    state.undo();
    state.undo();
    expect(state.layout.elements.some((element) => element.id === id)).toBe(false);
    state.redo();
    expect(state.layout.elements.at(-1)!.id).toBe(id);
    // Every project of the history, for the files to keep.
    expect(state.projects.length).toBe(4);
  });
});

describe('the files of a layout', () => {
  it('are packed by a style profile, which cannot be saved without one of them', () => {
    const layout = withPicture();
    const assets = profileAssets({ layout }, LIBRARY)!;
    expect(assets).toEqual([PICTURE]);
    const profile = newProfile('Mine', { layout }, '0.1.0', null, assets);
    expect(checkProfile(profile)).toBeNull();
    expect(profileAssets({ layout }, new Map())).toBeNull();
    // Saved again without the picture, the profile no longer packs it.
    const saved = profileSavedTo(profile, { layout: defaultLayout() }, []);
    expect(saved.assets).toEqual([]);
    expect(profileSavedTo(profile, { layout }, assets).assets).toEqual([PICTURE]);
  });

  it('are kept while a kept project names them', () => {
    const store = memory();
    expect(storedAssetHashes(store)).toEqual(new Set());
    saveProject('replay:1', project(withPicture()), store);
    expect(storedAssetHashes(store)).toEqual(new Set([PICTURE.sha256]));
  });
});
