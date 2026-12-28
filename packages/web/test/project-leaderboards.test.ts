import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { BoardQuery } from '@ord/core';
import { elementClipsOf } from '@ord/core/edit';
import { everyBoard } from '../src/playback/project-boards.ts';
import type { ProjectBoards } from '../src/playback/project-boards.ts';
import type { StudioProject } from '../src/project/project.ts';
import { projectLeaderboards } from '../src/studio/control/project-leaderboards.ts';
import { withSecondPlay } from './clip-independence-world.ts';
import { SKIN_LOOK, newState, newTimeline } from './project-fixtures.ts';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

/** A feed that has no board, and what it was asked for. */
function feedOf() {
  const asked: BoardQuery[][] = [];
  const ensure = async (wanted: ProjectBoards | (() => ProjectBoards)): Promise<void> => {
    asked.push(everyBoard(typeof wanted === 'function' ? wanted() : wanted));
  };
  return { asked, feed: { leaderboardAsked: () => false, ensure } };
}

it('has the leaderboards of each play loaded in the feed of that play', () => {
  const timeline = withSecondPlay(newTimeline());
  const board = elementClipsOf(timeline).find((clip) => clip.type === 'leaderboard')!;
  const track = timeline.video.find(({ clips }) => clips.includes(board))!;
  const filtered = (combos: string) => ({
    ...board.options,
    modsMode: 'custom',
    modsCombos: combos,
  });
  const other = { ...structuredClone(board), id: 'board-2', play: 2 as const };
  board.options = filtered('DT');
  other.options = filtered('HR');
  for (const each of timeline.video) each.clips = each.clips.filter(({ kind }) => kind !== 'scene');
  timeline.video.push({ ...track, id: 'other', group: null, transitions: [], clips: [other] });
  const [first, second] = [feedOf(), feedOf()];
  const follows = projectLeaderboards(
    {
      state: newState({ timeline, thumbnail: null, ...SKIN_LOOK } as unknown as StudioProject),
      controller: { current: { session: { widgetFeed: first.feed } } },
      others: [{ play: 2, session: { widgetFeed: second.feed } }],
      toast: () => {},
    } as never,
    () => undefined,
  );
  follows.changed();
  vi.runAllTimers();
  const combosOf = ({ asked }: typeof first) => JSON.stringify(asked);
  expect(first.asked).toHaveLength(1);
  expect(combosOf(first)).toContain('DT');
  expect(combosOf(first)).not.toContain('HR');
  expect(combosOf(second)).toContain('HR');
  expect(combosOf(second)).not.toContain('DT');
  follows.changed();
  follows.dispose();
  vi.runAllTimers();
  expect([first.asked.length, second.asked.length]).toEqual([1, 1]);
});
