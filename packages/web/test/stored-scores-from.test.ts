/**
 * A leaderboard's source through what is stored: 0.3.0 wrote `website` on every leaderboard, which
 * is read as nobody's choice, and a choice of the website made since stays one.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import {
  BUILTIN_STYLES,
  boardQueryOf,
  builtinSceneLooks,
  readLayoutPresetJson,
  scoresFromOf,
  sourcedQuery,
} from '@ord/core';
import type { LayoutPreset, OsuApiState } from '@ord/core';
import { elementClipsOf } from '@ord/core/edit';
import { sampleLayoutPreset } from '../../../test-support/layout-presets.ts';
import { lookChanges, lookMadeChanges, nowPartsOf } from '../src/layout-presets/look-changes.ts';
import type { ComparedLookSource } from '../src/layout-presets/look-changes.ts';
import { projectFromParts } from '../src/layout-presets/layout-preset-look.ts';
import { PlayWebsite } from '../src/playback/play-website.ts';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import { createProjectNow, loadStoredProject } from '../src/project/project-files.ts';
import type { StudioProject } from '../src/project/project.ts';
import type { StudioState } from '../src/project/studio-state.ts';
import { ID_A, ID_B, META, OTHER_META, page } from './project-files-fake.ts';
import { loadProject, newState, projectMemory, saveProject } from './project-fixtures.ts';

const SCENES = builtinSceneLooks();
const CHOSEN = 'osuWebsite';

afterEach(() => {
  delete (globalThis as unknown as { window?: unknown }).window;
});

const boardsOf = (project: Pick<StudioProject, 'timeline'>) =>
  elementClipsOf(project.timeline).filter((clip) => clip.type === 'leaderboard');

/** The project of `stored` as the studio opens it. */
function opened(stored: unknown): StudioProject {
  const memory = projectMemory();
  saveProject('p', stored, memory);
  return loadProject('p', SCENES, memory);
}

async function reopened(id: string): Promise<StudioProject> {
  const file = await loadStoredProject(id);
  if (file.status !== 'ok') throw new Error(file.status);
  return opened(file.project);
}

async function sourceAt(state: OsuApiState, project: StudioProject): Promise<string[]> {
  const invoke = async () => ({ ok: true, value: { state } });
  const website = new PlayWebsite({ invoke } as never);
  await website.learnState();
  return boardsOf(project).map(({ styleId, options }) =>
    scoresFromOf(
      sourcedQuery(
        boardQueryOf(BUILTIN_STYLES, {
          shape: 'horizontal',
          type: 'leaderboard',
          styleId,
          options,
        }),
        website.unsetScoresFrom,
      ),
    ),
  );
}

/** `value` as 0.3.0 stored it: every leaderboard with the default written out. */
function asIn030<T>(value: T): T {
  const older = JSON.parse(JSON.stringify(value)) as T;
  const walk = (node: unknown): void => {
    if (typeof node !== 'object' || node === null) return;
    const { type, options } = node as { type?: unknown; options?: Record<string, unknown> };
    if (type === 'leaderboard' && options !== undefined) options.scoresFrom ??= 'website';
    for (const inner of Object.values(node)) walk(inner);
  };
  walk(older);
  return older;
}

function lookOf(project: StudioProject): ComparedLookSource {
  const { frameMs, styles, facts } = newState(project).editContext();
  return {
    project,
    prefs: DEFAULT_PREFS,
    skins: [],
    context: { frameMs, styles, facts },
    layoutPresets: { find: () => null },
  };
}

function presetOf(project: StudioProject): LayoutPreset {
  const parts = nowPartsOf(lookOf(project), null);
  return { ...sampleLayoutPreset(), parts, assets: [], stylePacks: [] };
}

function read(preset: LayoutPreset): LayoutPreset {
  const answer = readLayoutPresetJson(JSON.stringify(preset));
  if (!('layoutPreset' in answer)) throw new Error(answer.error);
  return answer.layoutPreset;
}

function chosenIn(project: StudioProject): StudioState {
  const state = newState(project);
  const [board] = boardsOf(project);
  const option = { key: 'scoresFrom', value: CHOSEN };
  expect(state.edit({ op: 'setLook', clips: [board!.id], option }).ok).toBe(true);
  return state;
}

describe('a project of 0.3.0', () => {
  const sample = JSON.parse(
    readFileSync(
      fileURLToPath(new URL('../../core/test/fixtures/format-2/project.json', import.meta.url)),
      'utf-8',
    ),
  ) as { project: unknown };

  it('lists the library’s replays without credentials and the website’s scores with them', async () => {
    page().files.set(ID_A, sample.project);
    const project = await reopened(ID_A);
    expect(boardsOf(project).length).toBeGreaterThan(0);
    expect(new Set(await sourceAt('notConfigured', project))).toEqual(new Set(['local']));
    expect(new Set(await sourceAt('connected', project))).toEqual(new Set([CHOSEN]));
  });

  it('is not modified by being opened, beside the preset 0.3.0 saved and with its record', async () => {
    const { files } = page();
    const made = loadProject('new', SCENES);
    const preset = presetOf(made);
    files.set(ID_A, asIn030(made));
    const project = await reopened(ID_A);
    const saved = read(asIn030(preset)).parts;
    expect(JSON.stringify(asIn030(preset))).toContain('"scoresFrom":"website"');
    expect(lookChanges(saved, lookOf(project))).toEqual([]);
    // What the project was made with is remembered by digests, which 0.3.0 made.
    const other = read(asIn030(presetOf(chosenIn(made).committed))).parts;
    const record = lookMadeChanges(other, lookOf(asIn030(made)));
    expect(record).not.toBeNull();
    expect(lookChanges(other, lookOf({ ...project, madeChanges: record! }))).toEqual([]);
  });
});

describe('a choice of the website', () => {
  it('is one after any number of saves, a save under another name and a split of the clip', async () => {
    const { files } = page();
    const state = chosenIn(loadProject('new', SCENES));
    const [board] = boardsOf(state.committed);
    const at = board!.start + 2000;
    expect(state.edit({ op: 'split', clips: [board!.id], at, alone: true }).ok).toBe(true);
    const chosen = () => boardsOf(state.committed).map(({ options }) => options.scoresFrom);
    expect(chosen().filter((from) => from === CHOSEN)).toHaveLength(2);
    files.set(ID_A, JSON.parse(JSON.stringify(state.committed)));
    const once = await reopened(ID_A);
    await createProjectNow(ID_B, OTHER_META, once);
    const again = await reopened(ID_B);
    expect(boardsOf(again).map(({ options }) => options.scoresFrom)).toEqual(chosen());
    expect(await sourceAt('notConfigured', again)).toContain(CHOSEN);
    expect(META.name).not.toBe(OTHER_META.name);
  });

  it('is one in a layout preset and in the project it is applied to', () => {
    const state = chosenIn(loadProject('new', SCENES));
    const preset = read(read(presetOf(state.committed)));
    expect(JSON.stringify(preset)).toContain(`"scoresFrom":"${CHOSEN}"`);
    const base = loadProject('other', SCENES);
    const applied = projectFromParts(
      preset.parts,
      base,
      DEFAULT_PREFS,
      newState(base).editContext(),
    );
    expect(boardsOf({ ...base, ...applied })[0]!.options.scoresFrom).toBe(CHOSEN);
    // A choice is a change of a look nobody chose a source in.
    const labels = lookChanges(presetOf(base).parts, lookOf(state.committed as StudioProject));
    expect(labels.length).toBeGreaterThan(0);
  });
});
