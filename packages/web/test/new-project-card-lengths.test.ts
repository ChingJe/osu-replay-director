import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  BUILTIN_LAYOUT_PRESETS,
  BUILTIN_STYLES,
  CLASSIC_THEME,
  builtinAsLayoutPreset,
  builtinSceneLooks,
  upgradeStoredProject,
} from '@ord/core';
import type { LayoutPreset } from '@ord/core';
import { DEFAULT_TIMELINE_RULES, cardClipsOf } from '@ord/core/edit';
import type { EditTimeline, TimelineRules } from '@ord/core/edit';
import { startNewProject } from '../src/layout-presets/project-start.ts';
import { parsePrefs } from '../src/prefs/prefs.ts';
import { projectOf } from '../src/project/project-of.ts';
import type { OpenedProject } from '../src/project/project.ts';
import { FACTS, openProject, projectMemory, PLAYER_DIM } from './project-fixtures.ts';

const SCENES = builtinSceneLooks();

const lengths = (timeline: EditTimeline) =>
  cardClipsOf(timeline).map((card) => [card.scene, card.duration]);

const cards = (player: number, beatmap: number, results: number) => [
  ['playerCard', player],
  ['beatmapCard', beatmap],
  ['results', results],
];

async function cardLengths(
  opened: OpenedProject,
  autoPlay: boolean,
  given?: LayoutPreset,
): Promise<unknown[]> {
  const started = await startNewProject(
    opened,
    { scenes: SCENES, autoPlay, prefs: parsePrefs({}) },
    { source: async () => null, given },
  );
  return lengths(projectOf(started, DEFAULT_TIMELINE_RULES, FACTS, PLAYER_DIM).project.timeline);
}

const newProject = () => openProject('replay:1', SCENES, projectMemory());

const STARTS = [
  { name: 'Default', preset: undefined },
  ...BUILTIN_LAYOUT_PRESETS.map((preset) => ({
    name: preset.name,
    preset: builtinAsLayoutPreset(preset),
  })),
];

describe.each([
  { play: 'a replay', autoPlay: false },
  { play: 'Auto', autoPlay: true },
])('a new project of $play', ({ autoPlay }) => {
  it.each(STARTS)('from $name has 3 s intro cards and 9 s results', async ({ preset }) => {
    expect(await cardLengths(newProject(), autoPlay, preset)).toEqual(cards(3000, 3000, 9000));
  });
});

describe('stored data with 5 s intro cards', () => {
  it('keeps them in a project an earlier version saved', async () => {
    const file: unknown = JSON.parse(
      readFileSync(
        fileURLToPath(
          new URL('../../core/test/fixtures/v0.2.2/project-stored-by-0-1-0.json', import.meta.url),
        ),
        'utf-8',
      ),
    );
    const upgraded = upgradeStoredProject(file, 1, {
      styles: BUILTIN_STYLES,
      accent: CLASSIC_THEME.accent,
      auto: null,
    });
    const opened = openProject('replay:1', SCENES, new Map([['replay:1', upgraded]]));
    expect(opened.kept).not.toBeNull();
    expect(await cardLengths(opened, false)).toEqual(cards(5000, 5000, 9000));
  });

  it('gives them to a new project from a layout preset that stores its own rules', async () => {
    const rules = structuredClone(DEFAULT_TIMELINE_RULES) as TimelineRules;
    rules.intro.playerCard.duration = 5000;
    rules.intro.beatmapCard.duration = 5000;
    const preset = builtinAsLayoutPreset(BUILTIN_LAYOUT_PRESETS[0]!);
    preset.parts.timeline = rules;
    expect(await cardLengths(newProject(), false, preset)).toEqual(cards(5000, 5000, 9000));
  });
});
