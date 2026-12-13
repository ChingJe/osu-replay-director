/**
 * When a load that failed is the one a change of Auto's mods caused (the failure then offers an
 * Undo of that step): only the load right after `Apply`, while the mods step is still the last
 * step of the history.
 */
import { describe, expect, it } from 'vitest';
import { loadPrefs } from '../src/prefs/prefs-store.ts';
import type { AutoSettings } from '../src/prefs/prefs.ts';
import { AutoCommit } from '../src/play/auto-commit.ts';
import { builtinSceneLooks } from '@ord/core';
import { loadProject, newState } from './project-fixtures.ts';

const BASE: AutoSettings = { ...loadPrefs().auto, mods: [{ acronym: 'HR' }] };
const HIDDEN: AutoSettings = { ...BASE, mods: [{ acronym: 'HD' }] };

function rig() {
  const state = newState({ ...loadProject('k', builtinSceneLooks()), auto: BASE });
  return { state, commit: new AutoCommit(() => state) };
}

describe('the failed load that Undo is offered for', () => {
  it('is none before the mods were changed', () => {
    expect(rig().commit.undoesFailedLoad()).toBe(false);
  });

  it('is the load after Apply, and Undo takes back the mods step', () => {
    const { state, commit } = rig();
    commit.setMods(HIDDEN);
    expect(commit.undoesFailedLoad()).toBe(true);
    expect(state.undo()).toBe('Auto mods');
    expect(state.committed.auto).toEqual(BASE);
    // The step is on the redo side now: a failure that follows is not a change of mods any more.
    expect(commit.undoesFailedLoad()).toBe(false);
    state.redo();
    expect(commit.undoesFailedLoad()).toBe(true);
  });

  it('is not one once a load of those mods has succeeded', () => {
    const { commit } = rig();
    commit.setMods(HIDDEN);
    // A load that was under way with the old mods does not settle it.
    commit.loaded(BASE.mods);
    expect(commit.undoesFailedLoad()).toBe(true);
    commit.loaded(HIDDEN.mods);
    expect(commit.undoesFailedLoad()).toBe(false);
  });

  it('is not one when something else was changed after the mods', () => {
    const { state, commit } = rig();
    commit.setMods(HIDDEN);
    state.commit({ skipIntro: true }, 'Skip intro');
    expect(commit.undoesFailedLoad()).toBe(false);
    // Undoing that other step does not make a later failure the mods'.
    commit.loaded(HIDDEN.mods);
    state.undo();
    expect(commit.undoesFailedLoad()).toBe(false);
  });

  it('is not one for the cursor, which does not load again', () => {
    const { commit } = rig();
    commit.set({ ...BASE, cursor: { ...BASE.cursor, seed: 5 } });
    expect(commit.undoesFailedLoad()).toBe(false);
  });
});
