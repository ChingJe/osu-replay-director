/**
 * The thumbnail's `Mods size` and the skin of its mod icons are each thumbnail's own: a new
 * thumbnail writes 72, `Reset options` and another style give 52, a change in one project's
 * thumbnail leaves the other's as it was, and a design saved before the option is left alone.
 */
import { describe, expect, it } from 'vitest';
import {
  BUILTIN_THEMES,
  builtinSceneLooks,
  newThumbnailDesign,
  thumbnailData,
  withThumbnailSkin,
} from '@ord/core';
import type { ThumbnailDesign } from '@ord/core';
import { loadProject, newState, projectMemory } from './project-fixtures.ts';
import { thumbnailStyleInput } from '../src/thumbnail/style-input.ts';
import type { ThumbnailScene } from '../src/thumbnail/render.ts';

/** A thumbnail of a project, with the input its style rows work through; each has its own design. */
function project(start: ThumbnailDesign = newThumbnailDesign()) {
  let design = start;
  const input = thumbnailStyleInput({
    scene: (): ThumbnailScene => ({
      design,
      data: thumbnailData(
        { values: {}, status: { rank: null, topPlay: null, misses: null, sliderBreaks: null } },
        {},
      ),
      pictures: { background: null, avatar: null, assets: new Map() },
    }),
    committed: () => design,
    commit: (next) => {
      design = next;
    },
    preview: () => undefined,
    finish: () => undefined,
    cancel: () => undefined,
    replayMods: () => [],
    picture: () => null,
  });
  return { input, design: () => design };
}

describe('the thumbnail’s theme', () => {
  it('is the Arc theme in a new thumbnail, and Reset options and another style leave it as it is', () => {
    const one = project();
    expect(one.design().theme).toEqual(BUILTIN_THEMES.arc);
    const mine = { ...one.design().theme, accent: '#12ab34' };
    const edited = project({ ...newThumbnailDesign(), theme: mine });
    edited.input.onReset();
    expect(edited.design().theme).toEqual(mine);
    edited.input.onStyle('builtin:thumbnail.hairline');
    expect(edited.design().theme).toEqual(mine);
  });
});

describe('the thumbnail’s Mods size', () => {
  it('is 72 in a new thumbnail and 52 after Reset options and after another style', () => {
    const one = project();
    expect(one.design().options.modsSize).toBe(72);
    one.input.onOption('modsSize', 60);
    expect(one.design().options.modsSize).toBe(60);
    one.input.onReset();
    expect(one.design().options.modsSize).toBe(52);
    one.input.onOption('modsSize', 90);
    one.input.onStyle('builtin:thumbnail.block');
    expect(one.design().styleId).toBe('builtin:thumbnail.block');
    expect(one.design().options.modsSize).toBe(52);
  });

  it('is changed in one project’s thumbnail alone', () => {
    const one = project();
    const other = project();
    const before = JSON.stringify(other.design());
    one.input.onOption('modsSize', 44);
    expect(one.design().options.modsSize).toBe(44);
    expect(JSON.stringify(other.design())).toBe(before);
    expect(other.design().options.modsSize).toBe(72);
    // The two do not share their options either.
    expect(one.design().options).not.toBe(other.design().options);
  });

  it('is not written into a thumbnail saved before it, until the user changes an option', () => {
    const old = newThumbnailDesign();
    const { modsSize: _size, ...options } = old.options;
    const saved: ThumbnailDesign = { ...old, options };
    const one = project(saved);
    expect(Object.hasOwn(one.design().options, 'modsSize')).toBe(false);
  });
});

describe('the skin of the thumbnail’s mod icons', () => {
  it('is the thumbnail’s own: choosing it on one design changes no other', () => {
    const one = newThumbnailDesign();
    const other = newThumbnailDesign();
    const chosen = withThumbnailSkin(one, 'imported:mine');
    expect(chosen.skinId).toBe('imported:mine');
    expect(Object.hasOwn(one, 'skinId')).toBe(false);
    expect(Object.hasOwn(other, 'skinId')).toBe(false);
    expect(Object.hasOwn(withThumbnailSkin(chosen, null), 'skinId')).toBe(false);
  });

  it('leaves every clip of the video as it was when it is chosen', () => {
    const state = newState(loadProject('replay:1', builtinSceneLooks(), projectMemory()));
    const before = JSON.stringify(state.timeline);
    state.commit(
      { thumbnail: withThumbnailSkin(state.project.thumbnail, 'imported:mine') },
      'Mod icons of Thumbnail',
    );
    expect(state.project.thumbnail.skinId).toBe('imported:mine');
    expect(JSON.stringify(state.timeline)).toBe(before);
  });

  it('is not written into a new thumbnail', () => {
    expect(Object.hasOwn(newThumbnailDesign(), 'skinId')).toBe(false);
  });
});
