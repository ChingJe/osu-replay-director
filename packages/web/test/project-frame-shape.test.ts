import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { BUILTIN_STYLES, CLASSIC_THEME, builtinSceneLooks, upgradeStoredProject } from '@ord/core';
import { DEFAULT_TIMELINE_RULES, withClipSkins } from '@ord/core/edit';
import type { EditTimeline, PlayFacts } from '@ord/core/edit';
import { openProject } from '../src/project/project.ts';
import { projectOf } from '../src/project/project-of.ts';
import type { StudioProject } from '../src/project/project.ts';
import { FACTS, PLAYER_DIM, loadProject } from './project-fixtures.ts';
import { SAMPLE_FACTS } from './format-sample.ts';
import { withoutStoredFailStyle } from '../../../test-support/stored-failure.ts';

const read = (name: string) =>
  JSON.parse(
    readFileSync(
      fileURLToPath(new URL(`../../core/test/fixtures/${name}`, import.meta.url)),
      'utf-8',
    ),
  );
const context = { styles: BUILTIN_STYLES, accent: CLASSIC_THEME.accent, auto: null };
const v022 = (name: string) => upgradeStoredProject(read(`v0.2.2/${name}.json`), 1, context);

const play = (failTime: number | null) => ({ ...FACTS, play: { ...FACTS.play, failTime } });

/** The samples whose time line is usable today, and the play each was made for. */
const USABLE: [string, () => unknown, PlayFacts][] = [
  ['project-filtered-by-replay-mods', () => v022('project-filtered-by-replay-mods'), play(null)],
  ['project-game-sound-levels', () => v022('project-game-sound-levels'), play(null)],
  ['project-stored-by-0-1-0', () => v022('project-stored-by-0-1-0'), play(null)],
  ['format 2', () => read('format-2/project.json').project, SAMPLE_FACTS],
];

const open = (stored: unknown, facts: PlayFacts) =>
  projectOf(openProject(builtinSceneLooks(), stored), DEFAULT_TIMELINE_RULES, facts, PLAYER_DIM);

describe('a project stored before videos had a shape', () => {
  it.each(USABLE)('%s: is written back without one, not a byte changed', (_name, stored, facts) => {
    const before = (stored() as { timeline: EditTimeline }).timeline;
    const { project, origin } = open(stored(), facts);
    expect(origin).toBe('kept');
    expect(project.timeline).not.toHaveProperty('shape');
    // The skins a clip without one is given when it is read are the only thing added, and the
    // style and theme of a failure effect the only thing dropped.
    expect(JSON.stringify(project.timeline)).toBe(
      JSON.stringify(withClipSkins(withoutStoredFailStyle(before), BUILTIN_STYLES)),
    );
  });

  it.each([
    'project-two-leaderboards',
    'project-leaderboard-on-second-track',
    'project-no-leaderboard',
  ])('%s: is mended or made again without one', (name) => {
    expect(open(v022(name), FACTS).project.timeline).not.toHaveProperty('shape');
  });
});

describe('a vertical project', () => {
  const vertical = (): StudioProject => {
    const project = loadProject('replay:x', builtinSceneLooks());
    return { ...project, timeline: { shape: 'vertical', ...project.timeline } };
  };

  it('keeps its shape when it is opened', () => {
    const stored = vertical();
    const { project, origin } = open(JSON.parse(JSON.stringify(stored)), FACTS);
    expect(origin).toBe('kept');
    expect(JSON.stringify(project.timeline)).toBe(JSON.stringify(stored.timeline));
  });

  it('keeps its shape when its time line cannot be used and is made again', () => {
    const damaged = { ...vertical(), timeline: { shape: 'vertical', video: [{ id: 'x' }] } };
    const { project, origin } = open(damaged, FACTS);
    expect(origin).toBe('rebuilt');
    expect(project.timeline.shape).toBe('vertical');
    const other = { ...damaged, timeline: { shape: 'round', video: [{ id: 'x' }] } };
    expect(open(other, FACTS).project.timeline).not.toHaveProperty('shape');
  });
});
