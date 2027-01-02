import { expect, it, vi } from 'vitest';
import { boardQueryOf } from '@ord/core';
import { elementClipsOf } from '@ord/core/edit';
import type { StudioProject } from '../src/project/project.ts';
import { pictureUrl } from '../src/render/media/pictures.ts';
import { currentStyles } from '../src/render/pack/installed-packs.ts';
import { playDataOfSelection } from '../src/studio/panel/play-data.ts';
import { toSecondPlay, withSecondPlay } from './clip-independence-world.ts';
import { SKIN_LOOK, newState, newTimeline } from './project-fixtures.ts';

// How the row and the place are worked out is tested with them: here, of which play.
vi.mock('@ord/core', async (original) => ({
  ...(await original<typeof import('@ord/core')>()),
  playEndPlace: (sources: { player: object }, record: unknown) => [sources.player, record],
  addedRowAtPlayEnd: (
    _id: string,
    sources: { player: object },
    record: unknown,
    grade: unknown,
  ) => [sources.player, record, grade],
  replayGradeOf: (grade: unknown) => grade,
}));

const QUERY = boardQueryOf(currentStyles(), {
  shape: 'horizontal',
  type: 'leaderboard',
  styleId: 'builtin:leaderboard.arc',
  options: {},
});

/** A play with `mods` whose board has `count` scores. */
const playWith = (mods: readonly string[], count: number, playerName?: string) => ({
  info: { playerName, mods: mods.map((acronym) => ({ acronym })) },
  parts: {
    rules: { mods: mods.map((acronym) => ({ acronym })), client: 'stable' },
  },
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
  const first = playWith(['HD'], 1, 'Ann');
  const data = playDataOfSelection({
    state,
    controller: { current: first },
    parts: () => first.parts,
    replay: first.info,
    others: [{ play: 2, ...playWith(['HR', 'DT'], 2) }],
  } as never);
  const read = () => [data.replayMods(), data.drawnMods().length];
  const boardsOf = (play: 1 | 2) => [
    data.boardRows(QUERY, play)?.length,
    data.boardOrder(QUERY, play),
  ];
  expect(read()).toEqual([['HD'], 1]);
  state.selectClip(two!.id);
  expect(read()).toEqual([['HR', 'DT'], 2]);
  expect([boardsOf(1), boardsOf(2)]).toEqual([
    [1, 'score'],
    [2, 'pp'],
  ]);
  expect(data.boardsVersion()).toBe(3);
  expect(data.playNames()).toEqual([
    { play: 1, name: 'Ann · HD' },
    { play: 2, name: 'Unknown player · DTHR' },
  ]);
  state.selectClip(one!.id);
  expect(read()).toEqual([['HD'], 1]);
});

it('has the place, the added row and the pictures of the play of the selected clip', () => {
  const made = newTimeline();
  const [, two] = elementClipsOf(made);
  const timeline = toSecondPlay(withSecondPlay(made), two!.id);
  const state = newState({ timeline, thumbnail: null, ...SKIN_LOOK } as unknown as StudioProject);
  const finished = (name: string) => {
    const sources = { player: { name }, avatars: [{ userId: 7, sha256: name }] };
    const play = playWith([], 1);
    const widgetFeed = { ...play.session.widgetFeed, sources };
    return {
      ...play,
      session: { widgetFeed, record: `${name}'s`, result: { grade: `${name} S` } },
    };
  };
  const first = finished('Ann');
  const data = playDataOfSelection({
    state,
    controller: { current: first },
    parts: () => first.parts,
    others: [{ play: 2, ...finished('Bo') }],
  } as never);
  const read = () => {
    const play = state.clip === null ? 1 : 2;
    return [
      data.playEndPlace(QUERY, play),
      data.newRow(play)!('7'),
      data.rowPictures().avatarUrl(7),
    ];
  };
  const of = (name: string) => [
    [{ name }, `${name}'s`],
    [{ name }, `${name}'s`, `${name} S`],
    pictureUrl(name),
  ];
  expect(read()).toEqual(of('Ann'));
  state.selectClip(two!.id);
  expect(read()).toEqual(of('Bo'));
});
