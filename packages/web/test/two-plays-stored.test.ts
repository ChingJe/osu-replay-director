import { expect, it } from 'vitest';
import { builtinSceneLooks } from '@ord/core';
import { projectOf } from '../src/project/project.ts';
import { LONG_INTRO_RULES } from '../../../test-support/long-intro-rules.ts';
import { second, twoPlays } from '../../core/test/two-plays-fixtures.ts';
import {
  FACTS,
  loadProject,
  openProject,
  PLAYER_DIM,
  projectMemory,
  saveProject,
} from './project-fixtures.ts';

it('keeps the time line of a stored project with another play, and makes one with an unknown field again', () => {
  const scenes = builtinSceneLooks();
  const project = loadProject('replay:x', scenes);
  const originWith = (extra: object): string => {
    const store = projectMemory();
    saveProject('x', { ...project, timeline: { ...project.timeline, ...extra } }, store);
    const others = 'others' in extra ? twoPlays(FACTS, FACTS).others : [];
    const opened = openProject('x', scenes, store);
    return projectOf(opened, LONG_INTRO_RULES, FACTS, PLAYER_DIM, others).origin;
  };
  expect(originWith({})).toBe('kept');
  expect(originWith({ nobody: 1 })).toBe('rebuilt');
  expect(originWith({ others: second(-1000, 9000) })).toBe('kept');
});
