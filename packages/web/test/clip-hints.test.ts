/** What the panel says under a clip's name of what the clip lacks. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SceneData, UnsetScoresFrom } from '@ord/core';
import { builtinSceneLooks } from '@ord/core';
import { elementClipsOf, styledClipsOf } from '@ord/core/edit';
import { sampleSceneData } from '../../../test-support/scene-data.ts';
import type { PanelContext } from '../src/studio/panel/context.ts';
import { clipHints, clipWebsiteNeeds } from '../src/studio/panel/clip-hints.ts';
import type { StudioState } from '../src/project/studio-state.ts';
import type { SectionNeeds } from '../src/project/website-hint.ts';
import { installFakeDom } from './fake-dom.ts';
import type { FakeElement } from './fake-dom.ts';
import { loadProject, newState } from './project-fixtures.ts';

beforeEach(() => void installFakeDom());
afterEach(() => vi.unstubAllGlobals());

const DATA = sampleSceneData({ online: true, failed: false });
const FAILED = sampleSceneData({ online: true, failed: true });

const element = (state: StudioState, type: string) =>
  elementClipsOf(state.timeline).find((clip) => clip.type === type)!;
const card = (state: StudioState, scene: string) =>
  styledClipsOf(state.timeline).find((clip) => clip.kind === 'scene' && clip.scene === scene)!;

/** The sections of `needs` that draw anything of the website, or say something of their own. */
const drawn = (needs: readonly SectionNeeds[]) =>
  needs
    .filter(
      ({ section, needs: own }) =>
        section === 'localBoard' ||
        own.player ||
        own.beatmap ||
        own.topPlays ||
        own.boards.length > 0,
    )
    .map(({ section }) => section);

const project = () => newState(loadProject('p', builtinSceneLooks()));

function sections(
  clips: Parameters<typeof clipWebsiteNeeds>[0],
  unsetScoresFrom: UnsetScoresFrom = 'osuWebsite',
  sceneData: SceneData | null = DATA,
) {
  return drawn(clipWebsiteNeeds(clips, 'horizontal', { sceneData, unsetScoresFrom }));
}

describe('what a clip draws of the website', () => {
  it('is, for a leaderboard, its scores, or that it lists the library’s replays', () => {
    const board = element(project(), 'leaderboard');
    expect(sections([board])).toContain('board');
    expect(sections([board], 'local')).toContain('localBoard');
    expect(sections([board], 'local')).not.toContain('board');
    // What the user chose stays as it is once the API is set up: nothing to say.
    const chosen = { ...board, options: { ...board.options, scoresFrom: 'local' } };
    expect(sections([chosen], 'local')).toEqual([]);
    expect(sections([chosen, board], 'local')).toEqual(['localBoard']);
    const both = { ...board, options: { ...board.options, scoresFrom: 'both' } };
    expect(sections([both], 'local')).toContain('board');
  });

  it('is, for a card, every section its style shows', () => {
    const state = project();
    expect(sections([card(state, 'playerCard')])).toContain('player');
    expect(sections([card(state, 'beatmapCard')])).toContain('beatmap');
  });

  it('is no board of a card of a play that failed, whose Data is off', () => {
    const results = card(project(), 'results');
    expect(sections([results])).toContain('board');
    expect(sections([results], 'osuWebsite', FAILED)).not.toContain('board');
  });

  it('is what any of several clips draws', () => {
    const state = project();
    const several = [element(state, 'leaderboard'), card(state, 'beatmapCard')];
    expect(sections(several)).toEqual(expect.arrayContaining(['board', 'beatmap']));
  });
});

describe('the lines under a clip’s name', () => {
  const mods = (state: StudioState) => {
    expect(state.edit({ op: 'addElement', type: 'mods', at: 0 }).ok).toBe(true);
    return element(state, 'mods');
  };
  const hints = (clips: readonly { kind: string }[], drawnMods: string[], line: unknown = null) =>
    clipHints(
      {
        sceneData: DATA,
        unsetScoresFrom: 'osuWebsite',
        websiteLine: () => line,
        drawnMods,
      } as unknown as PanelContext,
      clips,
    ) as unknown as FakeElement[];

  it('say that a play has no mods, for the Mods element alone', () => {
    const state = project();
    const clip = mods(state);
    const [line] = hints([clip], []);
    expect(line!.textContent).toBe('This play has no mods');
    expect(line!.querySelector('.hint-mark')!.getAttribute('aria-label')).toBe(
      'This play has no mods, so nothing is drawn.',
    );
    expect(hints([clip], ['HD'])).toEqual([]);
    expect(hints([clip, element(state, 'leaderboard')], [])).toEqual([]);
  });

  it('are the website’s one for several clips, and none for clips that draw nothing of it', () => {
    const state = project();
    const line = { drawn: true };
    const clips = [element(state, 'leaderboard'), card(state, 'results')];
    expect(hints(clips, [], line)).toEqual([line]);
    expect(hints([{ kind: 'playfield' }], [], line)).toEqual([]);
  });
});
