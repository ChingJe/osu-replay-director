/** What a project does with the website's data it keeps: reading, fitting and writing it. */
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { builtinSceneLooks } from '@ord/core';
import type { KeptWebsite } from '@ord/core';
import { isGrownFrom } from '../src/playback/kept-website.ts';
import { projectOf } from '../src/project/project-of.ts';
import type { StudioProject } from '../src/project/project.ts';
import { WrittenParts } from '../src/studio/versions/written-parts.ts';
import { LONG_INTRO_RULES } from '../../../test-support/long-intro-rules.ts';
import {
  FACTS,
  PLAYER_DIM,
  loadProject,
  openProject,
  projectMemory,
  saveProject,
} from './project-fixtures.ts';

vi.mock('../src/page-log.ts', () => ({ logToApp: () => {} }));

const SCENES = builtinSceneLooks();
const LOST =
  'The website data kept in this project could not be read. The project follows the website again.';

const sample = (): KeptWebsite =>
  JSON.parse(
    readFileSync(new URL('../../core/test/fixtures/kept-website-1.json', import.meta.url), 'utf-8'),
  ) as KeptWebsite;

/** A saved project whose `website` is `website`, in a memory of its own. */
function stored(website: unknown) {
  const store = projectMemory();
  saveProject('replay:1', { ...loadProject('replay:1', SCENES, store), website }, store);
  return store;
}

const opened = (store: ReturnType<typeof projectMemory>, facts = FACTS) =>
  projectOf(openProject('replay:1', SCENES, store), LONG_INTRO_RULES, facts, PLAYER_DIM);

describe('a stored project with website data', () => {
  it('opens with it, nothing to tell', () => {
    const { project, notes, origin } = opened(stored(sample()));
    expect(origin).toBe('kept');
    expect(project.website).toEqual(sample());
    expect(notes).toEqual([]);
  });

  it('keeps it when the time line is fitted or made again', () => {
    const faster = { ...FACTS, play: { ...FACTS.play, clockRate: 1.5 } };
    expect(opened(stored(sample()), faster).project.website).toEqual(sample());
    const store = stored(sample());
    const file = store.get('replay:1') as { timeline: unknown };
    file.timeline = { clips: 'not a time line' };
    const rebuilt = opened(store);
    expect(rebuilt.origin).toBe('rebuilt');
    expect(rebuilt.project.website).toEqual(sample());
  });

  it('keeps nothing of a second play when the time line is made again for the first alone', () => {
    const { player } = sample();
    const store = stored({ ...sample(), others: [{ play: 2, player }] });
    const file = store.get('replay:1') as { timeline: unknown };
    file.timeline = { clips: 'not a time line' };
    const { project, notes } = opened(store);
    expect(notes).toEqual([]);
    expect(project.website).toEqual(sample());
    saveProject('replay:1', project, store);
    expect(JSON.stringify(store.get('replay:1'))).not.toContain('"others"');
  });

  it('loses only the data that cannot be read, and says so', () => {
    const before = opened(stored(undefined)).project;
    for (const bad of [null, 'x', { boards: [] }, { ...sample(), boards: 'none' }]) {
      const store = stored(bad);
      const file = JSON.stringify(store.get('replay:1'));
      const { project, notes, origin } = opened(store);
      expect(notes, JSON.stringify(bad)).toEqual([LOST]);
      expect(origin).toBe('kept');
      expect(project).not.toHaveProperty('website');
      expect(project.timeline).toEqual(before.timeline);
      // Reading changes nothing of the file.
      expect(JSON.stringify(store.get('replay:1'))).toBe(file);
    }
  });

  it('has none for a project that never kept it', () => {
    const { project, notes } = opened(stored(undefined));
    expect(project).not.toHaveProperty('website');
    expect(notes).toEqual([]);
  });
});

describe('writing the kept data', () => {
  const kept = sample();
  const project = { timeline: {}, scenes: {}, website: kept } as unknown as StudioProject;
  const unwritten = (website: KeptWebsite | undefined) =>
    new WrittenParts(project).unwritten({ ...project, website });
  const board = { mods: ['HR'], scores: null, fetchedAt: 1 };
  const grown = { ...kept, boards: [...kept.boards, board] };

  it('is no edit when data was only added', () => {
    expect(isGrownFrom(kept, grown)).toBe(true);
    expect(unwritten(grown)).toBe('measured');
    expect(unwritten(kept)).toBeNull();
  });

  it('is an edit when it was kept, replaced or given up', () => {
    const newer = { ...kept, player: { ...kept.player!, fetchedAt: 2 } };
    expect(unwritten(newer)).toBe('edited');
    expect(unwritten({ ...kept, boards: kept.boards.slice(1) })).toBe('edited');
    expect(unwritten(undefined)).toBe('edited');
    const without = { ...project, website: undefined };
    expect(new WrittenParts(without).unwritten(project)).toBe('edited');
  });
});
