/**
 * The elements the user adds in the studio: adding (at the middle, in the default style, at most
 * 100), deleting (only those), undoing; the files their layouts name, as layout presets pack
 * them; and the files the page's projects keep.
 */
import { describe, expect, it } from 'vitest';
import {
  checkLayoutPreset,
  DEFAULT_SCENE_STYLE,
  DEFAULT_YOUTUBE_TEMPLATES,
  defaultLayout,
  MAX_ADDED_ELEMENTS,
  templateDesign,
} from '@ord/core';
import type { AssetInfo, VideoLayout } from '@ord/core';
import { newLayoutPreset, layoutPresetSavedTo } from '../src/layout-presets/layout-preset-look.ts';
import { layoutPresetAssets } from '../src/assets/asset-catalogue.ts';
import {
  addCustomElement,
  toggleScene,
  canDelete,
  deleteElement,
  elementOf,
  setOption,
} from '../src/project/layout-edit.ts';
import { settingsScenes } from '../src/project/project.ts';
import type { StudioProject } from '../src/project/project.ts';
import { newState, newTimeline } from './project-fixtures.ts';

const PICTURE: AssetInfo = {
  sha256: 'a'.repeat(64),
  type: 'gif',
  name: 'wave.gif',
  bytes: 1234,
  durationMs: null,
  lastUsedMs: 0,
};
const LIBRARY = new Map([[PICTURE.sha256, PICTURE]]);

function project(layout: VideoLayout = defaultLayout()): StudioProject {
  return {
    layout,
    theme: null,
    scenes: settingsScenes({ scenes: DEFAULT_SCENE_STYLE }),
    timeline: newTimeline(),
    inOut: { in: null, out: null },
    loudness: null,
    layoutPresetId: null,
    edited: false,
    thumbnail: templateDesign(),
    media: [],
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
    const all = (['playerCard', 'gameplay', 'beatmapCard'] as const).reduce(
      (next, scene) => toggleScene(next, id, scene),
      layout,
    );
    expect(elementOf(all, id).scenes).toEqual(['gameplay', 'playerCard', 'beatmapCard', 'results']);
  });

  it('shapes the box of a picture or video like the file, in the area of the default box', () => {
    const wide = addCustomElement(defaultLayout(), 'image', 'gameplay', {
      width: 400,
      height: 100,
    })!;
    const rect = wide.layout.elements.at(-1)!.rect!;
    expect(rect.width / rect.height).toBeCloseTo(4, 1);
    expect(rect.width * rect.height).toBeCloseTo(320 * 180, -2);
    expect(rect.x + rect.width / 2).toBeCloseTo(960, 1);
    expect(rect.y + rect.height / 2).toBeCloseTo(540, 1);
    // A 16:9 file gets the default box as it was.
    const same = addCustomElement(defaultLayout(), 'video', 'gameplay', {
      width: 1280,
      height: 720,
    })!;
    expect(same.layout.elements.at(-1)!.rect).toEqual({ x: 800, y: 450, width: 320, height: 180 });
  });

  it('keeps the box within the frame for a very long or tall file, and defaults without a size', () => {
    const boxOf = (shape: { width: number; height: number } | null) =>
      addCustomElement(defaultLayout(), 'image', 'gameplay', shape)!.layout.elements.at(-1)!.rect!;
    const banner = boxOf({ width: 100_000, height: 100 });
    expect(banner.width).toBeLessThanOrEqual(1920);
    expect(banner.height).toBeGreaterThan(0);
    expect(banner.x).toBeGreaterThanOrEqual(0);
    const tower = boxOf({ width: 100, height: 100_000 });
    expect(tower.height).toBeLessThanOrEqual(1080);
    expect(tower.y).toBeGreaterThanOrEqual(0);
    // However extreme, a side stays long enough to pick the box up by, inside the frame.
    for (const extreme of [
      boxOf({ width: 100_000, height: 100 }),
      boxOf({ width: 100, height: 100_000 }),
    ]) {
      expect(Math.min(extreme.width, extreme.height)).toBeGreaterThanOrEqual(16);
      expect(extreme.x).toBeGreaterThanOrEqual(0);
      expect(extreme.y).toBeGreaterThanOrEqual(0);
      expect(extreme.x + extreme.width).toBeLessThanOrEqual(1920);
      expect(extreme.y + extreme.height).toBeLessThanOrEqual(1080);
    }
    const fallback = { x: 800, y: 450, width: 320, height: 180 };
    expect(boxOf(null)).toEqual(fallback);
    expect(boxOf({ width: 0, height: 10 })).toEqual(fallback);
  });

  it('adds a video muted, looping and fitted whole, with no file yet', () => {
    const video = addCustomElement(defaultLayout(), 'video')!;
    expect(video.layout.elements.at(-1)).toMatchObject({
      type: 'video',
      styleId: 'builtin:video.plain',
      options: { file: '', fit: 'contain', loop: false, audio: 'muted', volume: 100 },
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

  it('is undone and redone as one step each, the element clips going with it', () => {
    const state = newState(project());
    const clipsOf = (id: string): number =>
      state.timeline.video
        .flatMap((track) => track.clips)
        .filter((clip) => clip.kind === 'element' && clip.elementId === id).length;
    const { layout, id } = addCustomElement(state.layout, 'image')!;
    state.commit({ layout }, 'Add Image');
    expect(clipsOf(id)).toBeGreaterThan(0);
    state.commit({ layout: deleteElement(state.layout, id) }, 'Delete Image');
    expect(clipsOf(id)).toBe(0);
    state.undo();
    expect(state.layout.elements.some((element) => element.id === id)).toBe(true);
    expect(clipsOf(id)).toBeGreaterThan(0);
    state.undo();
    expect(state.layout.elements.some((element) => element.id === id)).toBe(false);
    state.redo();
    state.redo();
    expect(clipsOf(id)).toBe(0);
    state.undo();
    expect(state.layout.elements.at(-1)!.id).toBe(id);
    // Every project of the history, for the files to keep.
    expect(state.projects.length).toBe(3);
  });
});

describe('the files of a layout', () => {
  it('are packed by a layout preset, which cannot be saved without one of them', () => {
    const layout = withPicture();
    const assets = layoutPresetAssets({ layout }, LIBRARY)!;
    // A layout preset packs the file's kind, name and size, not how long it plays or when it was used.
    const { durationMs: _length, lastUsedMs: _used, ...packed } = PICTURE;
    expect(assets).toEqual([{ ...packed, packed: true }]);
    const layoutPreset = newLayoutPreset('Mine', { layout }, '0.1.0', null, assets);
    expect(checkLayoutPreset(layoutPreset)).toBeNull();
    expect(layoutPresetAssets({ layout }, new Map())).toBeNull();
    // Saved again without the picture, the layout preset no longer packs it.
    const saved = layoutPresetSavedTo(layoutPreset, { layout: defaultLayout() }, []);
    expect(saved.assets).toEqual([]);
    expect(layoutPresetSavedTo(layoutPreset, { layout }, assets).assets).toEqual(assets);
  });

  it('are only named when the user unticks them, by the same rule as a project’s: the layout preset stays valid', () => {
    const layout = withPicture();
    const none = layoutPresetAssets({ layout }, LIBRARY, new Set([PICTURE.sha256]))!;
    expect(none.map((asset) => asset.packed)).toEqual([false]);
    const layoutPreset = newLayoutPreset('Mine', { layout }, '0.1.0', null, none);
    expect(checkLayoutPreset(layoutPreset)).toBeNull();
    // A file over the limit is named whether or not it was left out; a hash not used changes nothing.
    const big = new Map([[PICTURE.sha256, { ...PICTURE, bytes: 301 * 1024 * 1024 }]]);
    expect(layoutPresetAssets({ layout }, big)!.map((asset) => asset.packed)).toEqual([false]);
    expect(
      layoutPresetAssets({ layout }, LIBRARY, new Set(['z'.repeat(64)]))!.map((a) => a.packed),
    ).toEqual([true]);
  });
});
