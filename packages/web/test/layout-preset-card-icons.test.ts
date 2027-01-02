/**
 * The skin of the mod icons of the cards and of the thumbnail in layout presets: a preset names
 * the skin and never keeps a library id; applying it gives the cards and the thumbnail the id of
 * the skin of that name in this library, a name the library lacks is told once and they draw text
 * badges; a preset saved before this existed applies as it did, and the built-in presets write the
 * thumbnail's `Mods size` 72.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { BUILTIN_LAYOUT_PRESETS, builtinSceneLooks, withThumbnailSkin } from '@ord/core';
import type { LayoutPreset, SkinInfo } from '@ord/core';
import { DEFAULT_TIMELINE_RULES } from '@ord/core/edit';
import type { EditTimeline, SceneClip } from '@ord/core/edit';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import { forgetLayoutPreset, rememberLayoutPreset } from '../src/prefs/prefs-store.ts';
import {
  currentParts,
  newLayoutPreset,
  projectFromParts,
} from '../src/layout-presets/layout-preset-look.ts';
import { startNewProject } from '../src/layout-presets/project-start.ts';
import { projectOf } from '../src/project/project-of.ts';
import type { StudioProject } from '../src/project/project.ts';
import {
  FACTS,
  PLAYER_DIM,
  loadProject,
  newState,
  openProject,
  projectMemory,
} from './project-fixtures.ts';

beforeEach(() => forgetLayoutPreset());

const SCENES = builtinSceneLooks();
const SKINS: SkinInfo[] = [
  { id: 'builtin:clean', name: 'Clean', author: '', builtin: true },
  { id: 'imported:mine', name: 'My Skin', author: '', builtin: false },
];
const MISSING = (name: string) =>
  `The skin “${name}” of the layout preset's mod icons is not in the library: text badges are used`;

const cardsOf = (timeline: EditTimeline): SceneClip[] =>
  timeline.video.flatMap((track) =>
    track.clips.filter((clip): clip is SceneClip => clip.kind === 'scene'),
  );

/** A project whose results cards have `cards` as skin and whose thumbnail has `thumbnail`. */
function projectWith(cards: string | null, thumbnail: string | null): StudioProject {
  const base = loadProject('replay:1', SCENES, projectMemory());
  const state = newState({
    ...base,
    auto: DEFAULT_PREFS.auto,
    thumbnail: thumbnail === null ? base.thumbnail : withThumbnailSkin(base.thumbnail, thumbnail),
  });
  const results = cardsOf(state.timeline).filter((clip) => clip.scene === 'results');
  if (cards !== null) {
    state.edit({ op: 'setModIcons', clips: results.map((clip) => clip.id), skinId: cards });
  }
  return state.committed;
}

function savedFrom(project: StudioProject) {
  return currentParts({
    project,
    prefs: DEFAULT_PREFS,
    skinName: null,
    skinNameOf: (id: string) => SKINS.find((s) => s.id === id)?.name ?? null,
    rules: { base: DEFAULT_PREFS.export.timeline, failed: false },
    frameMs: 1000 / 60,
  });
}

describe('saving a layout preset from cards and a thumbnail with mod icons', () => {
  it('keeps the name of the skin and no library id anywhere in the file', () => {
    const parts = savedFrom(projectWith('imported:mine', 'builtin:clean'));
    const saved = JSON.stringify(parts);
    expect(JSON.stringify(parts.scenes)).toContain('"skinName":"My Skin"');
    expect(parts.thumb?.skinName).toBe('Clean');
    expect(saved).not.toContain('imported:mine');
    expect(saved).not.toContain('builtin:clean');
    expect(saved).not.toContain('"skinId"');
  });

  it('keeps nothing for text badges and for a skin the library has no name of', () => {
    for (const parts of [
      savedFrom(projectWith(null, null)),
      savedFrom(projectWith('imported:gone', 'imported:gone')),
    ]) {
      expect(JSON.stringify(parts.scenes)).not.toContain('skinName');
      expect(Object.hasOwn(parts.thumb!, 'skinName')).toBe(false);
    }
  });
});

describe('applying a layout preset with mod icons on its cards and thumbnail', () => {
  const preset: LayoutPreset = newLayoutPreset(
    'Mine',
    savedFrom(projectWith('imported:mine', 'imported:mine')),
    '1.0.0',
    null,
  );

  function apply(skins: readonly SkinInfo[] | null) {
    const base = projectWith(null, null);
    const warned: string[] = [];
    const change = projectFromParts(
      preset.parts,
      base,
      DEFAULT_PREFS,
      newState(base).editContext(),
      (message) => warned.push(message),
      () => {},
      skins,
    );
    return {
      cards: cardsOf(change.timeline ?? base.timeline).filter((c) => c.scene === 'results'),
      scenes: change.scenes,
      thumbnail: change.thumbnail,
      warned: warned.filter((message) => message.includes('mod icons')),
    };
  }

  it('gives the cards and the thumbnail the id of the skin of that name in this library', () => {
    const { cards, thumbnail, warned } = apply([
      SKINS[0]!,
      { id: 'imported:other-id', name: 'My Skin', author: '', builtin: false },
    ]);
    expect(cards.length).toBeGreaterThan(0);
    for (const card of cards) expect(card.skinId).toBe('imported:other-id');
    expect(thumbnail?.skinId).toBe('imported:other-id');
    expect(Object.hasOwn(thumbnail!, 'skinName')).toBe(false);
    expect(warned).toEqual([]);
  });

  it('leaves text badges and tells the missing name once for the cards and the thumbnail', () => {
    const { cards, scenes, thumbnail, warned } = apply([SKINS[0]!]);
    for (const card of cards) expect(Object.hasOwn(card, 'skinId')).toBe(false);
    expect(JSON.stringify(scenes)).not.toContain('skin');
    expect(Object.hasOwn(thumbnail!, 'skinId')).toBe(false);
    expect(warned).toEqual([MISSING('My Skin')]);
  });

  it('draws text badges without telling when the skins could not be listed', () => {
    const { cards, thumbnail, warned } = apply(null);
    for (const card of cards) expect(Object.hasOwn(card, 'skinId')).toBe(false);
    expect(Object.hasOwn(thumbnail!, 'skinId')).toBe(false);
    expect(warned).toEqual([]);
  });

  it('applies a preset saved before mod icons as it did: no skin and no Mods size written', () => {
    const saved = savedFrom(projectWith(null, null));
    const { modsSize: _size, ...options } = saved.thumb!.options;
    const old = newLayoutPreset(
      'Old',
      { ...saved, thumb: { ...saved.thumb!, options } },
      '0.2.0',
      null,
    );
    const base = projectWith('imported:mine', 'imported:mine');
    const change = projectFromParts(
      old.parts,
      base,
      DEFAULT_PREFS,
      newState(base).editContext(),
      () => {},
      () => {},
      SKINS,
    );
    expect(JSON.stringify(change.thumbnail)).not.toContain('skinId');
    expect(JSON.stringify(change.thumbnail)).not.toContain('modsSize');
    expect(JSON.stringify(change.scenes)).not.toContain('skin');
  });
});

describe('a new project from a layout preset', () => {
  const INPUTS = { scenes: SCENES, autoPlay: true, prefs: DEFAULT_PREFS };

  async function started(given: LayoutPreset | null, skins: SkinInfo[]) {
    const open = await startNewProject(openProject('replay:1', SCENES, projectMemory()), INPUTS, {
      source: async () => null,
      ...(given === null ? {} : { given }),
      skins: async () => skins,
    });
    return { open, project: projectOf(open, DEFAULT_TIMELINE_RULES, FACTS, PLAYER_DIM).project };
  }

  it('starts its cards and thumbnail with the skin of the saved name, or tells it is missing', async () => {
    const preset = newLayoutPreset(
      'Mine',
      savedFrom(projectWith('imported:mine', 'imported:mine')),
      '1.0.0',
      null,
    );
    const found = await started(preset, SKINS);
    expect(cardsOf(found.project.timeline).some((c) => c.skinId === 'imported:mine')).toBe(true);
    expect(found.project.thumbnail.skinId).toBe('imported:mine');
    const lacking = await started(preset, [SKINS[0]!]);
    expect(cardsOf(lacking.project.timeline).every((c) => c.skinId === undefined)).toBe(true);
    expect(lacking.project.thumbnail.skinId).toBeUndefined();
    const told = lacking.open.notice?.split(MISSING('My Skin')).length ?? 0;
    expect(told).toBe(2);
  });

  it('starts with text badges and Mods size 72 from every built-in layout preset', async () => {
    for (const builtin of BUILTIN_LAYOUT_PRESETS) {
      rememberLayoutPreset({ id: builtin.id, name: builtin.name });
      const { project } = await started(null, SKINS);
      expect(project.thumbnail.skinId, builtin.name).toBeUndefined();
      expect(project.thumbnail.options.modsSize, builtin.name).toBe(72);
      for (const card of cardsOf(project.timeline)) {
        expect(Object.hasOwn(card, 'skinId'), builtin.name).toBe(false);
      }
    }
  });
});
