/**
 * Loading the boards again when the project asks for others (`debounced`, `LeaderboardFollow`):
 * a burst of changes makes one load, only the boards the playback has not loaded are asked for,
 * and each clip's board is its own.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { boardQueryKey } from '@ord/core';
import type { BoardQuery } from '@ord/core';
import { elementClipsOf } from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';
import { debounced } from '../src/playback/leaderboard-reload.ts';
import { everyBoard, projectBoards, projectBoardQueries } from '../src/playback/project-boards.ts';
import { LeaderboardFollow } from '../src/studio/control/leaderboard-follow.ts';
import { newTimeline } from './project-fixtures.ts';

describe('debounced', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('runs once, a delay after the last call', () => {
    const run = vi.fn();
    const call = debounced(run, 400);
    call();
    vi.advanceTimersByTime(300);
    call();
    vi.advanceTimersByTime(300);
    expect(run).not.toHaveBeenCalled();
    vi.advanceTimersByTime(100);
    expect(run).toHaveBeenCalledOnce();
  });

  it('drops a call that is waiting when cancelled', () => {
    const run = vi.fn();
    const call = debounced(run, 400);
    call();
    call.cancel();
    vi.advanceTimersByTime(1000);
    expect(run).not.toHaveBeenCalled();
  });
});

describe('LeaderboardFollow', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  /** A time line whose leaderboard clip has `options`. */
  function timelineWith(options: Record<string, string | number | boolean>): EditTimeline {
    const timeline = newTimeline();
    const board = elementClipsOf(timeline).find((clip) => clip.type === 'leaderboard')!;
    board.options = { ...board.options, ...options };
    return timeline;
  }

  /**
   * A follow over a fake feed that has the boards it was last asked for (`has`) unless a load
   * fails (`fail`); `present` false stands for no playback. `shown` are the boards the playback
   * has when it is not the time line's.
   */
  function follow(initial: EditTimeline, shown?: EditTimeline) {
    let timeline = initial;
    const asked: BoardQuery[][] = [];
    const failures: unknown[] = [];
    const state = {
      has: new Set(projectBoardQueries(shown ?? initial, 'horizontal').map(boardQueryKey)),
      fail: false,
      present: true,
    };
    const parts = new LeaderboardFollow({
      boards: () => projectBoards(timeline, 'horizontal'),
      feed: () =>
        state.present
          ? {
              leaderboardAsked: (wanted) =>
                everyBoard(wanted).every((query) => state.has.has(boardQueryKey(query))),
              ensure: (wanted) => {
                const queries = everyBoard(typeof wanted === 'function' ? wanted() : wanted);
                asked.push([...queries]);
                if (state.fail) return Promise.reject(new Error('down'));
                for (const query of queries) state.has.add(boardQueryKey(query));
                return Promise.resolve();
              },
            }
          : null,
      failed: (error) => failures.push(error),
    });
    return {
      parts,
      asked,
      failures,
      state,
      set(next: EditTimeline) {
        timeline = next;
        parts.changed();
      },
    };
  }

  it('asks for the new board 400 ms after the last change of the filter or the order', () => {
    const { asked, set } = follow(timelineWith({}));
    set(timelineWith({ modsMode: 'custom', modsCombos: 'DT' }));
    vi.advanceTimersByTime(399);
    expect(asked).toEqual([]);
    set(timelineWith({ modsMode: 'custom', modsCombos: 'DT', order: 'score' }));
    vi.advanceTimersByTime(399);
    expect(asked).toEqual([]);
    vi.advanceTimersByTime(1);
    // One load for the burst, of the last time line.
    expect(asked).toHaveLength(1);
    expect(asked[0]).toContainEqual(
      expect.objectContaining({
        order: 'score',
        mods: expect.objectContaining({ mode: 'custom' }),
      }),
    );
  });

  it('does nothing for a change that leaves the boards as they were', () => {
    const { asked, set } = follow(timelineWith({}));
    // Another option of the element, and a global filter's switch: nothing to load again.
    set(timelineWith({ rows: 7 }));
    set(timelineWith({ modsSd: false }));
    vi.advanceTimersByTime(2000);
    expect(asked).toEqual([]);
  });

  it('loads at once for a playback that has other boards than the project asks for', () => {
    const { asked, parts } = follow(timelineWith({ order: 'score' }), timelineWith({}));
    parts.changed();
    vi.advanceTimersByTime(400);
    expect(asked).toHaveLength(1);
    expect(asked[0]).toContainEqual(expect.objectContaining({ order: 'score' }));
  });

  it('asks for the board of a clip with another filter besides the ones it has', () => {
    const { asked, set, state } = follow(timelineWith({}));
    const timeline = timelineWith({});
    const board = elementClipsOf(timeline).find((clip) => clip.type === 'leaderboard')!;
    const track = timeline.video.find((entry) => entry.clips.includes(board))!;
    track.clips.push({
      ...structuredClone(board),
      id: 'second-board',
      start: board.start + 1000,
      options: { ...board.options, modsMode: 'custom', modsCombos: 'HR' },
    });
    set(timeline);
    vi.advanceTimersByTime(400);
    expect(asked).toHaveLength(1);
    // The first clip's board is asked for again with the new one: the feed makes only what is missing.
    expect(asked[0]!.length).toBeGreaterThanOrEqual(2);
    expect(state.has.size).toBeGreaterThanOrEqual(2);
  });

  it('tries again at the next change after a load failed, and tells of the failure', async () => {
    const { asked, set, state, failures } = follow(timelineWith({}));
    state.fail = true;
    set(timelineWith({ order: 'score' }));
    await vi.advanceTimersByTimeAsync(400);
    expect(asked).toHaveLength(1);
    expect(failures).toHaveLength(1);
    // The same time line again (the user clicks the same value): the board is still not there.
    state.fail = false;
    set(timelineWith({ order: 'score' }));
    await vi.advanceTimersByTimeAsync(400);
    expect(asked).toHaveLength(2);
    expect(failures).toHaveLength(1);
    // Shown now: nothing more to load.
    set(timelineWith({ order: 'score' }));
    await vi.advanceTimersByTimeAsync(400);
    expect(asked).toHaveLength(2);
  });

  it('loads when the playback appears after the time line changed', async () => {
    const { asked, set, state } = follow(timelineWith({}));
    state.present = false;
    set(timelineWith({ order: 'score' }));
    await vi.advanceTimersByTimeAsync(2000);
    expect(asked).toEqual([]);
    state.present = true;
    await vi.advanceTimersByTimeAsync(400);
    expect(asked).toHaveLength(1);
    expect(asked[0]).toContainEqual(expect.objectContaining({ order: 'score' }));
  });

  it('is quiet once disposed', () => {
    const { asked, set, parts } = follow(timelineWith({}));
    set(timelineWith({ order: 'score' }));
    parts.dispose();
    vi.advanceTimersByTime(2000);
    expect(asked).toEqual([]);
  });

  it('gives up waiting for a playback after a while', () => {
    const parts = new LeaderboardFollow({
      boards: () => projectBoards(timelineWith({ order: 'score' }), 'horizontal'),
      feed: () => null,
    });
    parts.changed();
    expect(() => vi.advanceTimersByTime(60_000)).not.toThrow();
  });
});
