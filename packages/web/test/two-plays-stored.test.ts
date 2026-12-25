import { expect, it } from 'vitest';
import { builtinSceneLooks } from '@ord/core';
import { projectOf } from '../src/project/project.ts';
import { LONG_INTRO_RULES } from '../../../test-support/long-intro-rules.ts';
import { second } from '../../core/test/two-plays-fixtures.ts';
import {
  FACTS,
  loadProject,
  openProject,
  PLAYER_DIM,
  projectMemory,
  saveProject,
} from './project-fixtures.ts';

it('makes the time line of a stored project with another play again, as for an unknown field', () => {
  const scenes = builtinSceneLooks();
  const project = loadProject('replay:x', scenes);
  const originWith = (extra: object): string => {
    const store = projectMemory();
    saveProject('x', { ...project, timeline: { ...project.timeline, ...extra } }, store);
    return projectOf(openProject('x', scenes, store), LONG_INTRO_RULES, FACTS, PLAYER_DIM).origin;
  };
  expect(originWith({})).toBe('kept');
  expect(originWith({ nobody: 1 })).toBe('rebuilt');
  expect(originWith({ others: second(0, 9000) })).toBe('rebuilt');
});
