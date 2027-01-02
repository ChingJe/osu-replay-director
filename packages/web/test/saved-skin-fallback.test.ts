/**
 * The skin a layout preset saved before skin elements had a skin of their own is compared with
 * (`savedSkinFallback`): the library's name of the skin the same layout preset's skin part gives
 * the playfield clips (the part's name may differ in case, or name a skin the library lacks), else
 * the project's own. Applying such a layout preset leaves it not Modified.
 */
import { describe, expect, it } from 'vitest';
import { builtinSceneLooks } from '@ord/core';
import type { LayoutPreset, LayoutPresetParts, SkinInfo } from '@ord/core';
import { layoutPresetChanges } from '@ord/core';
import { sampleLayoutPreset } from '../../../test-support/layout-presets.ts';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import {
  currentParts,
  partsAsApplied,
  prefsFromParts,
  projectFromParts,
  skinFromParts,
  withSkinGiven,
} from '../src/layout-presets/layout-preset-look.ts';
import { savedSkinFallback } from '../src/layout-presets/saved-skin-fallback.ts';
import type { StudioProject } from '../src/project/project.ts';
import { timelineStructure } from '@ord/core/edit';
import { loadProject, newState, projectMemory } from './project-fixtures.ts';

const SKINS: SkinInfo[] = [
  { id: 'builtin:clean', name: 'Clean', author: '', builtin: true },
  { id: 'imported:some', name: 'Some Skin', author: '', builtin: false },
];
const FRAME_MS = 1000 / 60;

const project = (): StudioProject => ({
  ...loadProject('replay:1', builtinSceneLooks(), projectMemory()),
  auto: DEFAULT_PREFS.auto,
});

/** The sample layout preset (saved before skin elements named a skin) with its skin part's name `name`, or without a skin part. */
function legacy(name: string | null): LayoutPreset {
  const preset = sampleLayoutPreset();
  const parts: LayoutPresetParts = { ...preset.parts };
  if (name === null) delete parts.skin;
  else parts.skin = { ...parts.skin!, name };
  return { ...preset, parts };
}

describe('the skin saved skin elements without one are compared with', () => {
  it('is the library’s name of the skin of the skin part, whatever case the part wrote it in', () => {
    const fallback = savedSkinFallback(legacy('some skin').parts, project().timeline, SKINS, 1);
    expect(fallback.skinName).toBe('Some Skin');
  });

  it('is the default skin’s name when the skin part names a skin the library lacks', () => {
    const fallback = savedSkinFallback(legacy('Gone').parts, project().timeline, SKINS, 1);
    expect(fallback.skinName).toBe('Clean');
  });

  it('is the project’s own skin without a skin part, with its switch', () => {
    const base = project();
    const fallback = savedSkinFallback(legacy(null).parts, base.timeline, SKINS, 1);
    expect(fallback).toMatchObject({
      skinName: 'Clean',
      ignoreBeatmapSkin: DEFAULT_PREFS.playback.ignoreBeatmapSkin,
    });
  });

  it('has the switch of the skin part', () => {
    const preset = legacy('Some Skin');
    const fallback = savedSkinFallback(preset.parts, project().timeline, SKINS, 1);
    expect(fallback.ignoreBeatmapSkin).toBe(preset.parts.skin!.gameplay.ignoreBeatmapSkin);
  });
});

describe('a layout preset saved before skin elements named a skin, applied', () => {
  /** Applies `preset` as the studio does, and the changes of the tracks it then shows. */
  function trackChanges(preset: LayoutPreset): string[] {
    const base = project();
    const skin = skinFromParts(preset.parts, SKINS);
    const given = {
      ...base,
      ...projectFromParts(
        preset.parts,
        base,
        DEFAULT_PREFS,
        newState(base).editContext(),
        () => {},
        () => {},
        SKINS,
      ),
    };
    const next = skin === null ? given : { ...given, ...withSkinGiven(given, skin.skin) };
    const prefs = prefsFromParts(preset.parts, DEFAULT_PREFS);
    const now = currentParts({
      project: next,
      prefs,
      skinName: SKINS.find((entry) => entry.id === skinIdOf(next))?.name ?? null,
      skinNameOf: (id) => SKINS.find((entry) => entry.id === id)?.name ?? null,
      rules: { base: prefs.export.timeline, failed: false },
      frameMs: FRAME_MS,
    });
    return layoutPresetChanges(partsAsApplied(preset.parts, prefs), now, {
      shape: 'horizontal',
      structure: timelineStructure(next.timeline),
      frameMs: FRAME_MS,
      timeline: next.timeline,
      skinFallback: savedSkinFallback(preset.parts, next.timeline, SKINS, 1),
    })
      .filter((change) => change.part === 'tracks')
      .map((change) => `${change.label}: ${change.to}`);
  }

  it.each([
    ['its skin part names a skin of the library', 'Some Skin'],
    ['its skin part writes the skin’s name in another case', 'some skin'],
    ['its skin part names a skin the library lacks', 'Gone'],
    ['it has no skin part', null],
  ])('is not Modified when %s', (_name, skinName) => {
    expect(trackChanges(legacy(skinName))).toEqual([]);
  });
});

/** The skin of the first playfield clip of `project`. */
function skinIdOf(project: Pick<StudioProject, 'timeline'>): string {
  for (const track of project.timeline.video) {
    for (const clip of track.clips) if (clip.kind === 'playfield') return clip.look.skinId;
  }
  return 'builtin:clean';
}
