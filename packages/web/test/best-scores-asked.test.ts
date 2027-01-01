/** Whose best scores the scenes of a studio are loaded with. */
import { expect, it, vi } from 'vitest';
import type { EditTimeline } from '@ord/core/edit';
import { facts } from '../../core/test/edit-fixtures.ts';
import { newVideo } from '../../core/test/two-plays-fixtures.ts';
import { mountStudio } from '../src/play/mount-studio.ts';
import type { StudioHost } from '../src/play/mount-studio.ts';
import { newTimeline } from './project-fixtures.ts';

const asked = vi.hoisted(() => ({ load: null as unknown, bestScores: [] as boolean[] }));
vi.mock('../src/studio/studio.ts', () => ({
  Studio: class {
    workspaces = { element: {} };
  },
}));
vi.mock('../src/studio/preview/play-scenes.ts', () => ({
  PlayScenesCache: class {
    constructor({ load }: { load: unknown }) {
      asked.load = load;
    }
  },
  loadPlayScenes: ({ bestScores }: { bestScores: boolean }) => asked.bestScores.push(bestScores),
  scenesOfPlays: () => null,
}));
vi.mock('../src/play/test-hook.ts', () => ({ exposeScenesHook: () => {} }));
vi.mock('../src/assets/beatmap-video-import.ts', () => ({ beatmapVideoFile: () => null }));

function loadedWith(timeline: EditTimeline, others: readonly object[]): boolean[] {
  const bar = { insertBefore: () => {}, querySelector: () => null, prepend: () => {} };
  mountStudio({
    top: bar,
    panel: { insertControl: () => {}, onTime: () => {} },
    controller: {},
    timing: {},
    project: { timeline },
    setup: { data: { beatmap: { breaks: [] } }, range: {} },
    others,
  } as unknown as StudioHost);
  asked.bestScores = [];
  (asked.load as (signal: AbortSignal) => unknown)(new AbortController().signal);
  return asked.bestScores;
}

it('is the player’s of a project of one play, which has cards or may get one', () => {
  const withCards = newTimeline();
  const without = structuredClone(withCards);
  for (const track of without.video) {
    track.clips = track.clips.filter(({ kind }) => kind !== 'scene');
  }
  expect(without).not.toEqual(withCards);
  expect([withCards, without].map((timeline) => loadedWith(timeline, []))).toEqual([
    [true],
    [true],
  ]);
});

it('is nobody’s in a project of two plays', () => {
  const second = { parts: {}, session: {} };
  expect(loadedWith(newVideo(facts({}), facts({})), [second])).toEqual([false, false]);
});
