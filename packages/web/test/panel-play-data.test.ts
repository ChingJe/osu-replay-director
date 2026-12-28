import { expect, it } from 'vitest';
import { boardQueryOf } from '@ord/core';
import { elementClipsOf } from '@ord/core/edit';
import type { StudioProject } from '../src/project/project.ts';
import { currentStyles } from '../src/render/pack/installed-packs.ts';
import { playDataOfSelection } from '../src/studio/panel/play-data.ts';
import { toSecondPlay, withSecondPlay } from './clip-independence-world.ts';
import { SKIN_LOOK, newState, newTimeline } from './project-fixtures.ts';

const QUERY = boardQueryOf(currentStyles(), {
  type: 'leaderboard',
  styleId: 'builtin:leaderboard.arc',
  options: {},
});

/** A play with `mods` whose board has `count` scores. */
const playWith = (mods: readonly string[], count: number) => ({
  parts: { rules: { mods: mods.map((acronym) => ({ acronym })), client: 'stable' } },
  session: {
    widgetFeed: {
      sources: null,
      boardsVersion: count,
      rowsOf: () => Array.from({ length: count }, (_, i) => i),
      orderOf: () => (count === 1 ? 'score' : 'pp'),
    },
  },
});

it('is of the play of the selected clip, and of the first with no clip', () => {
  const made = newTimeline();
  const [one, two] = elementClipsOf(made);
  const timeline = toSecondPlay(withSecondPlay(made), two!.id);
  const state = newState({ timeline, thumbnail: null, ...SKIN_LOOK } as unknown as StudioProject);
  const first = playWith(['HD'], 1);
  const data = playDataOfSelection({
    state,
    controller: { current: first },
    parts: () => first.parts,
    others: [{ play: 2, ...playWith(['HR', 'DT'], 2) }],
  } as never);
  const read = () => [
    data.replayMods(),
    data.boardRows(QUERY)?.length,
    data.boardOrder(QUERY),
    data.boardsVersion(),
  ];
  expect(read()).toEqual([['HD'], 1, 'score', 1]);
  state.selectClip(two!.id);
  expect(read()).toEqual([['HR', 'DT'], 2, 'pp', 2]);
  expect(data.drawnMods()).toHaveLength(2);
  state.selectClip(one!.id);
  expect(read()).toEqual([['HD'], 1, 'score', 1]);
});
