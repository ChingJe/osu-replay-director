/**
 * The project's "Skin & gameplay" section: what each edit makes of the history, the reset to the
 * settings' values, the skin shared with the top bar, and what the settings do not touch.
 */
import { describe, expect, it } from 'vitest';
import { builtinSceneChoices, defaultLayout } from '@ord/core';
import { DEFAULT_TIMELINE_RULES } from '@ord/core/edit';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import type { Prefs } from '../src/prefs/prefs.ts';
import { openProject, projectOf, skinOfPrefs } from '../src/project/project.ts';
import type { StudioProject } from '../src/project/project.ts';
import {
  CURSOR_SIZE_STEP,
  RESET_STEP,
  SKIN_STEP,
  SWITCH_ROWS,
  sameAsDefaults,
  skinGameplayActions,
  switchShown,
  withSwitch,
} from '../src/project/skin-gameplay.ts';
import { FACTS, SKIN_LOOK, newState, newTimeline } from './project-fixtures.ts';

function project(): StudioProject {
  return {
    layout: defaultLayout(),
    theme: null,
    scenes: {} as StudioProject['scenes'],
    timeline: newTimeline(),
    inOut: { in: null, out: null },
    loudness: null,
    ...SKIN_LOOK,
    layoutPresetId: null,
    edited: false,
    thumbnail: {} as StudioProject['thumbnail'],
    media: [],
    youtube: {} as StudioProject['youtube'],
  };
}

/** The section's own handlers over a state, and the steps of the history they made (the labels, oldest first). */
function section(state: ReturnType<typeof newState>, defaults: Prefs = DEFAULT_PREFS) {
  const actions = skinGameplayActions(state, () => defaults);
  const row = (key: (typeof SWITCH_ROWS)[number]['key']) => SWITCH_ROWS.find((r) => r.key === key)!;
  /** Undoes until nothing is left, giving the labels from the newest. */
  const undone = (): string[] => {
    const labels: string[] = [];
    for (let label = state.undo(); label !== null; label = state.undo()) labels.push(label);
    return labels;
  };
  return { actions, row, undone };
}

describe('the edits of the section', () => {
  it('are one named step of the history each, and undo puts the value back', () => {
    const state = newState(project());
    const { actions, undone } = section(state);
    actions.chooseSkin('imported:other');
    actions.setCursorSize(1.5);
    for (const row of SWITCH_ROWS) {
      actions.setSwitch(row, !switchShown(state.committed.gameplay, row));
    }
    expect(state.committed.gameplay).toEqual({
      cursorSize: 1.5,
      automaticCursorSize: true,
      hideHit300: false,
      skipIntro: false,
      ignoreBeatmapSkin: true,
      ignoreBeatmapColours: true,
      ignoreBeatmapHitsounds: true,
    });
    // Exactly one step per handler, with the names the section promises.
    expect(undone()).toEqual([
      'Ignore beatmap hitsounds',
      'Ignore beatmap colours',
      'Ignore beatmap skin',
      'Skip intro',
      'Show 300s',
      'Follow circle size',
      CURSOR_SIZE_STEP,
      SKIN_STEP,
    ]);
    expect(state.committed.skinId).toBe(SKIN_LOOK.skinId);
    expect(state.committed.gameplay).toEqual(SKIN_LOOK.gameplay);
  });

  it('make no step when the value is the one the project has', () => {
    const state = newState(project());
    const { actions } = section(state);
    actions.chooseSkin(state.committed.skinId);
    actions.setCursorSize(state.committed.gameplay.cursorSize);
    expect(state.undoLabel).toBeNull();
  });

  it('show 300s is the opposite of the stored hideHit300', () => {
    const row = SWITCH_ROWS.find((entry) => entry.key === 'hideHit300')!;
    const hidden = { ...SKIN_LOOK.gameplay, hideHit300: true };
    expect(switchShown(hidden, row)).toBe(false);
    expect(withSwitch(hidden, row, true).hideHit300).toBe(false);
  });

  it('no stored gameplay look has a background dim', () => {
    expect(Object.keys(SKIN_LOOK.gameplay)).not.toContain('backgroundDim');
  });
});

describe('the reset to the settings’ values', () => {
  const settings: Prefs = {
    ...DEFAULT_PREFS,
    skinId: 'imported:favourite',
    showHit300: true,
    playback: { ...DEFAULT_PREFS.playback, cursorSize: 1.25, skipIntro: false },
  };

  it('is disabled while the project has the settings’ values and enabled after any edit', () => {
    const state = newState({ ...project(), ...skinOfPrefs(settings) });
    const { actions, row } = section(state, settings);
    expect(sameAsDefaults(state.committed, settings)).toBe(true);
    actions.setSwitch(row('skipIntro'), true);
    expect(sameAsDefaults(state.committed, settings)).toBe(false);
    state.undo();
    actions.chooseSkin('imported:other');
    expect(sameAsDefaults(state.committed, settings)).toBe(false);
  });

  it('brings the section to the settings’ values as one step called Reset skin & gameplay', () => {
    const state = newState(project());
    const { actions } = section(state, settings);
    expect(sameAsDefaults(state.committed, settings)).toBe(false);
    actions.reset();
    expect(state.committed.skinId).toBe('imported:favourite');
    expect(state.committed.gameplay).toEqual(skinOfPrefs(settings).gameplay);
    expect(sameAsDefaults(state.committed, settings)).toBe(true);
    expect(state.undo()).toBe(RESET_STEP);
    expect(state.undoLabel).toBeNull();
    expect(state.committed.skinId).toBe(SKIN_LOOK.skinId);
  });
});

describe('a new project’s Background clip', () => {
  const dimOf = (gameplayDim: number): number => {
    const opened = openProject(builtinSceneChoices(), null);
    const { project: made } = projectOf(opened, DEFAULT_TIMELINE_RULES, FACTS, gameplayDim);
    const clips = made.timeline.video.flatMap((track) => track.clips);
    const background = clips.find((clip) => clip.id === 'background-gameplay');
    return background?.kind === 'background' ? background.dim : -1;
  };

  it('starts with the Dim the settings have (their percent over 100)', () => {
    expect(dimOf(0.4)).toBeCloseTo(0.4);
    expect(dimOf(DEFAULT_PREFS.playback.backgroundDim / 100)).toBeCloseTo(0.7);
  });
});
