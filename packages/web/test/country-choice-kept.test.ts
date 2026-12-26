/**
 * How a clip shows the player's country is the clip's own: an edit of one clip leaves the others,
 * Undo takes it back, and the project read again from its file keeps each choice.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { builtinSceneLooks, projectWithAddedOptions } from '@ord/core';
import { elementClipsOf } from '@ord/core/edit';
import type { StudioState } from '../src/project/studio-state.ts';
import { currentStyles } from '../src/render/pack/installed-packs.ts';
import { loadProject, newState, projectMemory } from './project-fixtures.ts';

afterEach(() => {
  vi.unstubAllGlobals();
});

const clips = (state: StudioState) =>
  elementClipsOf(state.timeline).filter((clip) => clip.type === 'playerInfo');

const choices = (state: StudioState): unknown[] =>
  clips(state).map((clip) => clip.options.countryAs);

/** A project with the player’s information cut in two, the first part set to show the code. */
function edited(): StudioState {
  const state = newState(loadProject('replay:1', builtinSceneLooks(), projectMemory()));
  const [info] = clips(state);
  const at = Math.round((info!.start + info!.duration / 2) / (1000 / 60)) * (1000 / 60);
  expect(state.edit({ op: 'split', clips: [info!.id], at, alone: true }).ok).toBe(true);
  expect(choices(state)).toEqual(['flag', 'flag']);
  const [first] = clips(state);
  const edit = state.edit({
    op: 'setLook',
    clips: [first!.id],
    option: { key: 'countryAs', value: 'code' },
  });
  expect(edit.ok).toBe(true);
  return state;
}

describe('how a clip shows the country', () => {
  it('changes for the edited clip alone, and Undo and Redo take it back and forth', () => {
    const state = edited();
    expect(choices(state)).toEqual(['code', 'flag']);
    state.undo();
    expect(choices(state)).toEqual(['flag', 'flag']);
    state.redo();
    expect(choices(state)).toEqual(['code', 'flag']);
  });

  it('is kept by the project read again from its file', () => {
    const stored: unknown = JSON.parse(JSON.stringify(edited().committed));
    const read = projectWithAddedOptions(stored, currentStyles());
    // Nothing is taken for an option the file did not have.
    expect(read).toBe(stored);
  });
});
