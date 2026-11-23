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

/** What the section does to the state when a switch is flipped (as `skin-section.ts` does). */
function flip(state: ReturnType<typeof newState>, key: (typeof SWITCH_ROWS)[number]['key']): void {
  const row = SWITCH_ROWS.find((entry) => entry.key === key)!;
  state.commit(
    {
      gameplay: withSwitch(
        state.committed.gameplay,
        row,
        !switchShown(state.committed.gameplay, row),
      ),
    },
    row.step,
  );
}

describe('the edits of the section', () => {
  it('are one named step of the history each, and undo puts the value back', () => {
    const state = newState(project());
    const names: string[] = [];
    state.commit({ skinId: 'imported:other' }, SKIN_STEP);
    names.push(SKIN_STEP);
    state.commit({ gameplay: { ...state.committed.gameplay, cursorSize: 1.5 } }, CURSOR_SIZE_STEP);
    names.push(CURSOR_SIZE_STEP);
    for (const row of SWITCH_ROWS) {
      flip(state, row.key);
      names.push(row.step);
    }
    expect(names.slice(2)).toEqual([
      'Follow circle size',
      'Show 300s',
      'Skip intro',
      'Ignore beatmap skin',
      'Ignore beatmap colours',
      'Ignore beatmap hitsounds',
    ]);
    expect(state.committed.gameplay).toEqual({
      cursorSize: 1.5,
      automaticCursorSize: true,
      hideHit300: false,
      skipIntro: false,
      ignoreBeatmapSkin: true,
      ignoreBeatmapColours: true,
      ignoreBeatmapHitsounds: true,
    });
    for (const name of [...names].reverse()) expect(state.undo()).toBe(name);
    expect(state.undo()).toBeNull();
    expect(state.committed.skinId).toBe(SKIN_LOOK.skinId);
    expect(state.committed.gameplay).toEqual(SKIN_LOOK.gameplay);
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
    expect(sameAsDefaults(state.committed, settings)).toBe(true);
    flip(state, 'skipIntro');
    expect(sameAsDefaults(state.committed, settings)).toBe(false);
    state.undo();
    state.commit({ skinId: 'imported:other' }, SKIN_STEP);
    expect(sameAsDefaults(state.committed, settings)).toBe(false);
  });

  it('brings the section to the settings’ values as one step called Reset skin & gameplay', () => {
    const state = newState(project());
    expect(sameAsDefaults(state.committed, settings)).toBe(false);
    state.commit(skinOfPrefs(settings), RESET_STEP);
    expect(state.committed.skinId).toBe('imported:favourite');
    expect(state.committed.gameplay).toEqual(skinOfPrefs(settings).gameplay);
    expect(sameAsDefaults(state.committed, settings)).toBe(true);
    expect(state.undo()).toBe(RESET_STEP);
    expect(state.committed.skinId).toBe(SKIN_LOOK.skinId);
  });

  it('does not change when the settings change: an open project keeps its own values', () => {
    const state = newState(project());
    const before = JSON.stringify([state.committed.skinId, state.committed.gameplay]);
    // The settings are another value; nothing the section reads from them is written to the project.
    sameAsDefaults(state.committed, settings);
    expect(JSON.stringify([state.committed.skinId, state.committed.gameplay])).toBe(before);
  });
});

describe('the skin', () => {
  it('is the project’s skinId, the value the top bar’s Skin menu changes', () => {
    const state = newState(project());
    // The top bar commits the same step (see `chooseSkin` in the playback view).
    state.commit({ skinId: 'imported:from-top-bar' }, SKIN_STEP);
    expect(state.committed.skinId).toBe('imported:from-top-bar');
    expect(state.undo()).toBe(SKIN_STEP);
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
