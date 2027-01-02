import { describe, expect, it } from 'vitest';
import { elementClipsOf } from '@ord/core/edit';
import { ELEMENT_TYPE_INFO, builtinSceneLooks } from '@ord/core';
import { sizeKeepsAspect } from '../src/render/hud/hud-styles.ts';
import { loadProject, newState, projectMemory } from './project-fixtures.ts';

describe('the character in the studio', () => {
  it('has a colour set in one step of the history, which undo takes back and redo sets again', async () => {
    const state = newState(loadProject('replay:1', builtinSceneLooks(), projectMemory()));
    await state.edit({ op: 'addElement', type: 'character', at: 0 });
    const character = () => elementClipsOf(state.timeline).find(({ type }) => type === 'character');
    const { id, options } = character()!;
    await state.edit({ op: 'setLook', clips: [id], option: { key: 'body', value: '#203040' } });
    expect(character()!.options).toEqual({ ...options, body: '#203040' });
    state.undo();
    expect(character()!.options).toEqual(options);
    state.redo();
    expect(character()!.options.body).toBe('#203040');
    state.undo();
    state.undo();
    expect(character()).toBeUndefined();
  });

  it('keeps its proportions when it is sized', () => {
    expect(ELEMENT_TYPE_INFO.character.sizing).toBe('uniform');
    for (const style of ['ink', 'horns'])
      expect(sizeKeepsAspect('character', `builtin:character.${style}`), style).toBe(true);
  });
});
