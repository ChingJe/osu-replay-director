import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { builtinSceneLooks } from '@ord/core';
import type { KeptWebsite } from '@ord/core';
import { projectOf } from '../src/project/project-of.ts';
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

it('starts a new project of two plays from no layout preset, whatever the settings start one from', () => {
  const opened = openProject('new', builtinSceneLooks(), projectMemory());
  const [other] = second(-1000, 9000);
  const beside = { replay: other!.replay, players: ['A', 'B'], look: 'arc', left: 1 } as const;
  const look = { ...opened.look, layoutPresetId: 'builtin:arc' };
  const { others } = twoPlays(FACTS, FACTS);
  const of = (start: object) =>
    projectOf({ ...opened, look, ...start }, LONG_INTRO_RULES, FACTS, PLAYER_DIM, others).project;
  expect(of({ beside }).layoutPresetId).toBeNull();
  expect(of({ beside }).timeline.others).toHaveLength(1);
  expect(of({}).layoutPresetId).toBe('builtin:arc');
});

it('makes a stored time line of two plays that cannot be used again with both plays', () => {
  const scenes = builtinSceneLooks();
  const project = loadProject('replay:x', scenes);
  const [other] = second(-1000, 9000);
  const beside = { replay: other!.replay, players: ['A', 'B'], look: 'block', left: 1 } as const;
  const { others } = twoPlays(FACTS, FACTS);
  const made = (shape: 'horizontal' | 'vertical') => {
    const store = projectMemory();
    const timeline = { ...project.timeline, shape, others: [other!], nobody: 1 };
    saveProject('x', { ...project, timeline }, store);
    const opened = openProject('x', scenes, store);
    return projectOf(opened, LONG_INTRO_RULES, FACTS, PLAYER_DIM, others, beside);
  };
  const { origin, project: rebuilt } = made('horizontal');
  expect(origin).toBe('rebuilt');
  expect(rebuilt.timeline.others).toEqual([expect.objectContaining({ play: 2 })]);
  expect(rebuilt.scenes).toEqual(project.scenes);
  expect(made('vertical').project.timeline).toMatchObject({ shape: 'vertical', others: [{}] });
});

it('keeps the website data of both plays when their time line is made again', () => {
  const scenes = builtinSceneLooks();
  const project = loadProject('replay:x', scenes);
  const [other] = second(-1000, 9000);
  const beside = { replay: other!.replay, players: ['A', 'B'], look: 'arc', left: 1 } as const;
  const kept = JSON.parse(
    readFileSync(new URL('../../core/test/fixtures/kept-website-1.json', import.meta.url), 'utf-8'),
  ) as KeptWebsite;
  const website = { ...kept, others: [{ play: 2 as const, player: kept.player }] };
  const store = projectMemory();
  const timeline = { ...project.timeline, others: [other!], nobody: 1 };
  saveProject('x', { ...project, timeline, website }, store);
  const opened = openProject('x', scenes, store);
  const { others } = twoPlays(FACTS, FACTS);
  const made = projectOf(opened, LONG_INTRO_RULES, FACTS, PLAYER_DIM, others, beside);
  expect(made.origin).toBe('rebuilt');
  expect(made.project.website).toEqual(website);
});
