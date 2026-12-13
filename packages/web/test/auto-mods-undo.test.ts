/**
 * When a load that failed gets an Undo in its message: the last step an undo would take back is a
 * change of the mods, and the mods the project has now have not loaded since the project was
 * opened. The button takes back that step only.
 */
import { describe, expect, it } from 'vitest';
import { builtinSceneLooks } from '@ord/core';
import { loadPrefs } from '../src/prefs/prefs-store.ts';
import type { AutoSettings } from '../src/prefs/prefs.ts';
import { AutoCommit } from '../src/play/auto-commit.ts';
import { loadProject, newState } from './project-fixtures.ts';

const BASE: AutoSettings = { ...loadPrefs().auto, mods: [{ acronym: 'HR' }] };
const withMods = (...acronyms: string[]): AutoSettings => ({
  ...BASE,
  mods: acronyms.map((acronym) => ({ acronym })),
});
const HD = withMods('HD');
const FL = withMods('FL');

function rig() {
  const state = newState({ ...loadProject('k', builtinSceneLooks()), auto: BASE });
  const commit = new AutoCommit(() => state);
  // The project was opened and loaded with its own mods.
  commit.loaded(BASE.mods);
  return { state, commit };
}

describe('the failed load that Undo is offered for', () => {
  it('is none before the mods were changed', () => {
    expect(rig().commit.failedLoadStep()).toBeNull();
  });

  it('is the load after Apply, and Undo takes back the mods step', () => {
    const { state, commit } = rig();
    commit.setMods(HD);
    const step = commit.failedLoadStep();
    expect(step).not.toBeNull();
    expect(commit.undoStep(step!)).toBe('Auto mods');
    expect(state.committed.auto).toEqual(BASE);
    // The mods before were loaded: the step on the redo side offers nothing.
    expect(commit.failedLoadStep()).toBeNull();
  });

  it('is there again after Redo gives mods that do not load, though Undo loaded the old ones', () => {
    const { state, commit } = rig();
    commit.setMods(HD);
    state.undo();
    commit.loaded(BASE.mods);
    state.redo();
    expect(commit.failedLoadStep()).not.toBeNull();
  });

  it('is there after two failed changes, one Undo after the other', () => {
    const { state, commit } = rig();
    commit.setMods(HD);
    commit.setMods(FL);
    expect(commit.failedLoadStep()).not.toBeNull();
    state.undo();
    // Back at the first change, which has not loaded either.
    expect(state.committed.auto).toEqual(HD);
    expect(commit.failedLoadStep()).not.toBeNull();
    state.undo();
    expect(commit.failedLoadStep()).toBeNull();
  });

  it('is none once the mods have loaded', () => {
    const { commit } = rig();
    commit.setMods(HD);
    // A load that was under way with the old mods does not count.
    commit.loaded(BASE.mods);
    expect(commit.failedLoadStep()).not.toBeNull();
    commit.loaded(HD.mods);
    expect(commit.failedLoadStep()).toBeNull();
  });

  it('is none when another step was made on top of the mods step', () => {
    const { state, commit } = rig();
    commit.setMods(HD);
    state.commit({ skipIntro: true }, 'Skip intro');
    expect(commit.failedLoadStep()).toBeNull();
  });

  it('is none for the cursor, which does not load again', () => {
    const { commit } = rig();
    commit.set({ ...BASE, cursor: { ...BASE.cursor, seed: 5 } });
    expect(commit.failedLoadStep()).toBeNull();
  });

  it('takes nothing back when another step came on top before the button was pressed', () => {
    const { state, commit } = rig();
    commit.setMods(HD);
    const step = commit.failedLoadStep()!;
    state.commit({ skipIntro: true }, 'Skip intro');
    expect(commit.undoStep(step)).toBeNull();
    expect(state.committed.skipIntro).toBe(true);
  });
});
