/** What the Media tab says of the song's own media in a project of two plays. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { builtinSceneChoices } from '@ord/core';
import { DEFAULT_BACKGROUNDS, DEFAULT_TIMELINE_RULES, onePlay } from '@ord/core/edit';
import type { EditTimeline, PlaysFacts } from '@ord/core/edit';
import { facts } from '../../core/test/edit-fixtures.ts';
import { newVideo, twoPlays } from '../../core/test/two-plays-fixtures.ts';
import { projectSection } from '../src/studio/media/project-section.ts';
import type { ProjectSectionConfig } from '../src/studio/media/project-section.ts';
import { FakeElement, installFakeDom } from './fake-dom.ts';

beforeEach(() => {
  installFakeDom();
});
afterEach(() => vi.unstubAllGlobals());

const STORYBOARD = { storyboard: { back: true, front: false, samples: [] } };
const PASSED = facts({}, STORYBOARD);
const FAILED = facts({ end: 40_000, failTime: 40_000 }, STORYBOARD);

function lengths(timeline: EditTimeline, plays: PlaysFacts): Record<string, string | undefined> {
  const config = {
    state: { committed: { timeline }, editContext: () => ({ facts: plays }) },
    bins: { isOpen: () => true, setOpen: () => {} },
    params: () => ({
      rules: DEFAULT_TIMELINE_RULES,
      cards: builtinSceneChoices(),
      gameplayBackground: DEFAULT_BACKGROUNDS.gameplay,
    }),
    add: async () => {},
    draggable: () => {},
    beatmapVideo: { kind: 'none' },
    addBeatmapVideo: async () => {},
  } as unknown as ProjectSectionConfig;
  const root = new FakeElement('div');
  root.append(...(projectSection(config) as unknown as FakeElement[]));
  return Object.fromEntries(
    ['gameplayAudio', 'playfield', 'background', 'storyboard', 'playerCard'].map((item) => [
      item,
      root.querySelector(`[data-project="${item}"]`)?.querySelector('.studio-media__detail')
        ?.textContent,
    ]),
  );
}

describe('the lengths in the Project section', () => {
  it('are those of both plays together', () => {
    const both = twoPlays(FAILED, PASSED);
    expect(lengths(newVideo(FAILED, PASSED), both)).toEqual({
      gameplayAudio: '1:00',
      playfield: '39.0 s',
      background: '1:00',
      storyboard: '1:00',
      playerCard: undefined,
    });
  });

  it('are the play’s own with one, the failure effect under the background alone', () => {
    const { others: _, ...one } = newVideo(FAILED, PASSED);
    expect(lengths(one, onePlay(FAILED))).toEqual({
      gameplayAudio: '39.0 s',
      playfield: '39.0 s',
      background: '40.5 s',
      storyboard: '39.0 s',
      playerCard: '3.0 s',
    });
  });
});
