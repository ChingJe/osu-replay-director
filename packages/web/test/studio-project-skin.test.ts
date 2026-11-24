/**
 * The skin and gameplay look of a studio project: a new project takes the choices the player has,
 * the project keeps them through a save and a read (a stored project without them starts afresh),
 * changing the skin is one step of the history, and a layout preset's skin part gives them to the
 * project.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { builtinSceneLooks } from '@ord/core';
import type { LayoutPresetParts, SkinInfo } from '@ord/core';
import { skinFromParts } from '../src/layout-presets/layout-preset-look.ts';
import { startNewProject } from '../src/layout-presets/project-start.ts';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import type { Prefs } from '../src/prefs/prefs.ts';
import { forgetLayoutPreset } from '../src/prefs/prefs-store.ts';
import { projectOf, skinOfPrefs } from '../src/project/project.ts';
import { DEFAULT_TIMELINE_RULES } from '@ord/core/edit';
import {
  FACTS,
  loadProject,
  newState,
  openProject,
  projectMemory,
  saveProject,
  PLAYER_DIM,
} from './project-fixtures.ts';

beforeEach(() => forgetLayoutPreset());

const SCENES = builtinSceneLooks();

/** The settings of a player who chose another skin and a smaller cursor, and keeps the beatmap's skin out. */
const CHOSEN: Prefs = {
  ...DEFAULT_PREFS,
  skinId: 'imported:chosen',
  showHit300: true,
  playback: {
    ...DEFAULT_PREFS.playback,
    cursorSize: 0.8,
    ignoreBeatmapSkin: true,
    ignoreBeatmapColours: true,
  },
};

describe('the skin of a project', () => {
  it('is the default skin and look until a new project is started from the settings', () => {
    const fresh = loadProject('replay:1', SCENES, projectMemory());
    expect(fresh.skinId).toBe(DEFAULT_PREFS.skinId);
    expect(fresh.gameplay).toEqual(skinOfPrefs(DEFAULT_PREFS).gameplay);
  });

  it('is taken from the settings when a new project starts, with or without a layout preset', async () => {
    const started = await startNewProject(
      openProject('replay:1', SCENES, projectMemory()),
      { scenes: SCENES, prefs: CHOSEN },
      { source: async () => null },
    );
    const { project } = projectOf(started, DEFAULT_TIMELINE_RULES, FACTS, PLAYER_DIM);
    expect(project.skinId).toBe('imported:chosen');
    expect(project.gameplay).toMatchObject({
      cursorSize: 0.8,
      hideHit300: false,
      ignoreBeatmapSkin: true,
      ignoreBeatmapColours: true,
      ignoreBeatmapHitsounds: false,
    });
  });

  it('stays the project’s when the settings change after it was made', async () => {
    const store = projectMemory();
    const started = await startNewProject(
      openProject('replay:1', SCENES, store),
      { scenes: SCENES, prefs: CHOSEN },
      { source: async () => null },
    );
    const made = projectOf(started, DEFAULT_TIMELINE_RULES, FACTS, PLAYER_DIM).project;
    saveProject('replay:1', made, store);
    // The player has another skin by now; the stored project is not started again from it.
    const later: Prefs = { ...CHOSEN, skinId: 'imported:later', showHit300: false };
    const reopened = await startNewProject(
      openProject('replay:1', SCENES, store),
      { scenes: SCENES, prefs: later },
      { source: async () => null },
    );
    const project = projectOf(reopened, DEFAULT_TIMELINE_RULES, FACTS, PLAYER_DIM).project;
    expect(project.skinId).toBe('imported:chosen');
    expect(project.gameplay).toEqual(made.gameplay);
  });

  it('starts the project afresh when a stored project lacks its skin or has a bad look', () => {
    const store = projectMemory();
    const made = loadProject('replay:1', SCENES, store);
    const { skinId: _skin, ...withoutSkin } = made;
    const { gameplay: _look, ...withoutLook } = made;
    for (const bad of [
      withoutSkin,
      withoutLook,
      { ...made, skinId: 'no library id' },
      { ...made, gameplay: { ...made.gameplay, cursorSize: 9 } },
    ]) {
      store.set('replay:1', JSON.parse(JSON.stringify({ ...bad, edited: true })));
      expect(
        openProject('replay:1', SCENES, store).kept,
        JSON.stringify(Object.keys(bad)),
      ).toBeNull();
    }
  });

  it('changes in one step of the history, which undo takes back', () => {
    const project = { ...loadProject('replay:1', SCENES, projectMemory()), ...skinOfPrefs(CHOSEN) };
    const state = newState(project);
    state.commit({ skinId: 'imported:next' }, 'Change skin');
    expect(state.project.skinId).toBe('imported:next');
    expect(state.project.gameplay).toEqual(project.gameplay);
    expect(state.undoLabel).toBe('Change skin');
    state.undo();
    expect(state.project.skinId).toBe('imported:chosen');
    state.redo();
    expect(state.project.skinId).toBe('imported:next');
  });
});

describe('the skin part of a layout preset', () => {
  const skins = [{ id: 'imported:named', name: 'Named' }] as unknown as SkinInfo[];
  const gameplay = { ...skinOfPrefs(CHOSEN).gameplay, cursorSize: 1.6 };
  const parts: LayoutPresetParts = { skin: { name: 'Named', gameplay } };

  it('gives the project the library’s skin of that name and its gameplay look', () => {
    const given = skinFromParts(parts, skins)!;
    expect(given.missingSkin).toBeNull();
    expect(given.skin).toEqual({ skinId: 'imported:named', gameplay });
    // A copy: the layout preset is not changed through the project.
    expect(given.skin.gameplay).not.toBe(gameplay);
  });

  it('names the skin the library lacks and uses the default one', () => {
    const given = skinFromParts({ skin: { name: 'Gone', gameplay } }, skins)!;
    expect(given.missingSkin).toBe('Gone');
    expect(given.skin.skinId).toBe(DEFAULT_PREFS.skinId);
  });

  it('gives nothing without a skin part', () => {
    expect(skinFromParts({}, skins)).toBeNull();
  });
});
