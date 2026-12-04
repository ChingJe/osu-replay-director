/**
 * The skin and gameplay look of a studio project's clips: a new project's playfield and game sound
 * clips each take a copy of the choices the player has, once; the clips keep them through a save
 * and a read (a stored project with a bad look starts afresh), and a layout preset's skin part gives
 * them to every clip.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { builtinSceneLooks } from '@ord/core';
import type { LayoutPresetParts, SkinInfo } from '@ord/core';
import { skinFromParts, withSkinGiven } from '../src/layout-presets/layout-preset-look.ts';
import { startNewProject } from '../src/layout-presets/project-start.ts';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import type { Prefs } from '../src/prefs/prefs.ts';
import { forgetLayoutPreset } from '../src/prefs/prefs-store.ts';
import { projectOf } from '../src/project/project.ts';
import { DEFAULT_TIMELINE_RULES, playfieldClipsOf } from '@ord/core/edit';
import { gameSoundClips } from '../../../test-support/game-sound-clips.ts';
import type { EditTimeline } from '@ord/core/edit';
import { playfieldSeed } from '../src/prefs/gameplay-look.ts';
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

/** The looks of every playfield clip of `project`, and the hit sound choice of every game sound clip. */
function looksOf(timeline: EditTimeline) {
  return {
    looks: playfieldClipsOf(timeline).map((clip) => clip.look),
    hitsounds: gameSoundClips(timeline).map((clip) => clip.ignoreBeatmapHitsounds),
  };
}

describe('the skin of a project’s clips', () => {
  it('is the default skin and look until a new project is started from the settings', () => {
    const fresh = loadProject('replay:1', SCENES, projectMemory());
    const { looks, hitsounds } = looksOf(fresh.timeline);
    expect(looks.length).toBeGreaterThan(0);
    for (const look of looks) expect(look).toEqual(playfieldSeed(DEFAULT_PREFS).look);
    expect(hitsounds.every((ignored) => ignored === false)).toBe(true);
  });

  it('is taken from the settings by every clip when a new project starts, each with its own copy', async () => {
    const started = await startNewProject(
      openProject('replay:1', SCENES, projectMemory()),
      { scenes: SCENES, prefs: CHOSEN },
      { source: async () => null },
    );
    const { project } = projectOf(started, DEFAULT_TIMELINE_RULES, FACTS, PLAYER_DIM);
    const { looks, hitsounds } = looksOf(project.timeline);
    expect(looks.length).toBeGreaterThan(0);
    for (const look of looks) {
      expect(look).toMatchObject({
        skinId: 'imported:chosen',
        cursorSize: 0.8,
        hideHit300: false,
        ignoreBeatmapSkin: true,
        ignoreBeatmapColours: true,
      });
    }
    expect(new Set(looks).size).toBe(looks.length);
    expect(hitsounds.every((ignored) => ignored === false)).toBe(true);
    expect(project.skipIntro).toBe(CHOSEN.playback.skipIntro);
  });

  it('stays the clips’ own when the settings change after the project was made', async () => {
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
    expect(looksOf(project.timeline)).toEqual(looksOf(made.timeline));
    expect(playfieldClipsOf(project.timeline)[0]!.look.skinId).toBe('imported:chosen');
  });

  it('starts the project afresh when a stored project lacks its intro skip', () => {
    const store = projectMemory();
    const made = loadProject('replay:1', SCENES, store);
    const { skipIntro: _skip, ...without } = made;
    store.set('replay:1', JSON.parse(JSON.stringify({ ...without, edited: true })));
    expect(openProject('replay:1', SCENES, store).kept).toBeNull();
  });

  it('keeps a time line whose clip has a bad look out of use: it is made again from the settings', () => {
    const store = projectMemory();
    const made = loadProject('replay:1', SCENES, store);
    const broken = JSON.parse(JSON.stringify(made)) as typeof made;
    playfieldClipsOf(broken.timeline)[0]!.look.cursorSize = 9;
    store.set('replay:1', { ...broken, edited: true });
    const reopened = projectOf(
      openProject('replay:1', SCENES, store),
      DEFAULT_TIMELINE_RULES,
      FACTS,
      PLAYER_DIM,
    );
    expect(reopened.origin).toBe('rebuilt');
    expect(playfieldClipsOf(reopened.project.timeline)[0]!.look.cursorSize).toBe(1);
  });

  it('changes by clip in one step of the history, which undo takes back', () => {
    const project = loadProject('replay:1', SCENES, projectMemory());
    const state = newState(project);
    const [clip] = playfieldClipsOf(state.committed.timeline);
    state.edit({ op: 'setPlayfieldLook', clips: [clip!.id], patch: { skinId: 'imported:next' } });
    expect(playfieldClipsOf(state.project.timeline)[0]!.look.skinId).toBe('imported:next');
    expect(state.undoLabel).toMatch(/^Change skin/);
    state.undo();
    expect(playfieldClipsOf(state.project.timeline)[0]!.look.skinId).toBe(DEFAULT_PREFS.skinId);
    state.redo();
    expect(playfieldClipsOf(state.project.timeline)[0]!.look.skinId).toBe('imported:next');
  });
});

describe('the skin part of a layout preset', () => {
  const skins = [{ id: 'imported:named', name: 'Named' }] as unknown as SkinInfo[];
  const gameplay = {
    cursorSize: 1.6,
    automaticCursorSize: true,
    hideHit300: false,
    skipIntro: false,
    ignoreBeatmapHitsounds: true,
    ignoreBeatmapColours: true,
    ignoreBeatmapSkin: false,
  };
  const parts: LayoutPresetParts = { skin: { name: 'Named', gameplay } };

  it('gives the library’s skin of that name and its gameplay look to be copied into the clips', () => {
    const given = skinFromParts(parts, skins)!;
    expect(given.missingSkin).toBeNull();
    expect(given.skin.seed).toEqual({
      look: {
        skinId: 'imported:named',
        cursorSize: 1.6,
        automaticCursorSize: true,
        hideHit300: false,
        ignoreBeatmapColours: true,
        ignoreBeatmapSkin: false,
      },
      ignoreBeatmapHitsounds: true,
    });
    expect(given.skin.skipIntro).toBe(false);
  });

  it('names the skin the library lacks and uses the default one', () => {
    const given = skinFromParts({ skin: { name: 'Gone', gameplay } }, skins)!;
    expect(given.missingSkin).toBe('Gone');
    expect(given.skin.seed.look.skinId).toBe(DEFAULT_PREFS.skinId);
  });

  it('gives nothing without a skin part', () => {
    expect(skinFromParts({}, skins)).toBeNull();
  });

  it('is copied into every playfield and game sound clip once, each clip its own', () => {
    const project = loadProject('replay:1', SCENES, projectMemory());
    const change = withSkinGiven(project, skinFromParts(parts, skins)!.skin);
    const timeline = change.timeline!;
    const { looks, hitsounds } = looksOf(timeline);
    for (const look of looks) expect(look.skinId).toBe('imported:named');
    expect(new Set(looks).size).toBe(looks.length);
    expect(hitsounds.every((ignored) => ignored)).toBe(true);
    expect(change.skipIntro).toBe(false);
    // The project's own time line is not changed through it.
    expect(playfieldClipsOf(project.timeline)[0]!.look.skinId).toBe(DEFAULT_PREFS.skinId);
  });

  it('then lets each clip change on its own', () => {
    const project = loadProject('replay:1', SCENES, projectMemory());
    const applied = { ...project, ...withSkinGiven(project, skinFromParts(parts, skins)!.skin) };
    const state = newState(applied);
    const [clip] = playfieldClipsOf(state.committed.timeline);
    state.edit({ op: 'setPlayfieldLook', clips: [clip!.id], patch: { cursorSize: 0.7 } });
    const all = playfieldClipsOf(state.committed.timeline);
    expect(all[0]!.look.cursorSize).toBe(0.7);
    for (const other of all.slice(1)) expect(other.look.cursorSize).toBe(1.6);
  });
});
