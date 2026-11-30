/**
 * Loading a leaderboard again when the time line asks for another (`LeaderboardLoads`,
 * `leaderboardQueryKey`, `debounced`), and the studio that follows the time line
 * (`LeaderboardFollow`): only the newest ask is ever shown, a slower older load never overwrites
 * a newer one, and a burst of changes makes one load.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { modsFilterFromOptions } from '@ord/core';
import { elementClipsOf } from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';
import type { LeaderboardQuery } from '../src/playback/online-play.ts';
import {
  LeaderboardLoads,
  debounced,
  leaderboardQueryKey,
} from '../src/playback/leaderboard-reload.ts';
import { readLeaderboardQuery } from '../src/playback/widget-sources.ts';
import { LeaderboardFollow } from '../src/studio/control/leaderboard-follow.ts';
import { newTimeline } from './project-fixtures.ts';

const global = (order: 'score' | 'pp' = 'score'): LeaderboardQuery => ({
  order,
  size: 100,
  mods: modsFilterFromOptions({}),
});
const custom = (combos: string, extra: Record<string, boolean> = {}): LeaderboardQuery => ({
  order: 'score',
  size: 100,
  mods: modsFilterFromOptions({ modsMode: 'custom', modsCombos: combos, ...extra }),
});

/** A load that waits until `finish(key)` is called for its query; logs what was asked. */
function slowLoads() {
  const waiting = new Map<string, (result: string) => void>();
  const asked: string[] = [];
  const shown: string[] = [];
  const key = (query: LeaderboardQuery): string => query.mods.combos.join('+') || query.mods.mode;
  const loads = new LeaderboardLoads<string>(
    (query) =>
      new Promise((resolve) => {
        asked.push(key(query));
        waiting.set(key(query), resolve);
      }),
    (query, result) => shown.push(`${key(query)}:${result}`),
  );
  return { loads, asked, shown, finish: (name: string) => waiting.get(name)!(`got ${name}`) };
}

describe('leaderboardQueryKey', () => {
  it('is the same for queries that list the same scores in the same order', () => {
    expect(leaderboardQueryKey(global())).toBe(leaderboardQueryKey(global()));
    // A global filter has no use for its switches or combinations.
    const left: LeaderboardQuery = {
      order: 'score',
      size: 100,
      mods: modsFilterFromOptions({ modsSd: false, modsCombos: 'DT' }),
    };
    expect(leaderboardQueryKey(left)).toBe(leaderboardQueryKey(global()));
    // Same as replay has no use for the combinations.
    const replay = (combos: string): LeaderboardQuery => ({
      order: 'score',
      size: 100,
      mods: modsFilterFromOptions({ modsMode: 'replay', modsCombos: combos }),
    });
    expect(leaderboardQueryKey(replay('DT'))).toBe(leaderboardQueryKey(replay('')));
  });

  it('differs by order, size, mode, combinations and the switches that count', () => {
    const keys = [
      global(),
      global('pp'),
      { ...global(), size: 50 as const },
      custom('DT'),
      custom('HR'),
      custom('DT', { modsHd: false }),
      custom('DT', { modsSd: false }),
      custom('DT', { modsPf: false }),
    ].map(leaderboardQueryKey);
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe('LeaderboardLoads', () => {
  it('loads for a new query and shows the result', async () => {
    const { loads, asked, shown, finish } = slowLoads();
    loads.loadedFor(global());
    const done = loads.request(custom('DT'));
    expect(loads.isShown(custom('DT'))).toBe(false);
    finish('DT');
    await done;
    expect(asked).toEqual(['DT']);
    expect(shown).toEqual(['DT:got DT']);
    expect(loads.isShown(custom('DT'))).toBe(true);
  });

  it('loads nothing for what is shown already, or is being loaded', async () => {
    const { loads, asked, finish } = slowLoads();
    loads.loadedFor(global());
    await loads.request(global());
    const first = loads.request(custom('DT'));
    const again = loads.request(custom('DT'));
    expect(again).toBe(first);
    finish('DT');
    await Promise.all([first, again]);
    expect(asked).toEqual(['DT']);
  });

  it('never lets an older, slower load overwrite a newer one', async () => {
    const { loads, asked, shown, finish } = slowLoads();
    loads.loadedFor(global());
    const older = loads.request(custom('DT'));
    const newer = loads.request(custom('HR'));
    // The newer answers first, the older later.
    finish('HR');
    await newer;
    finish('DT');
    await older;
    expect(asked).toEqual(['DT', 'HR']);
    expect(shown).toEqual(['HR:got HR']);
  });

  it('resolves an older ask when the newest is shown, so that a waiting export gets the newest', async () => {
    const { loads, shown, finish } = slowLoads();
    loads.loadedFor(global());
    const older = loads.request(custom('DT'));
    let olderDone = false;
    void older.then(() => {
      olderDone = true;
    });
    const newer = loads.request(custom('HR'));
    finish('DT');
    await Promise.resolve();
    await Promise.resolve();
    // The older load came, but the export waiting on it waits for the newest still.
    expect(olderDone).toBe(false);
    finish('HR');
    await older;
    await newer;
    expect(shown).toEqual(['HR:got HR']);
  });

  it('drops a load in flight when the query goes back to the one shown', async () => {
    const { loads, shown, finish } = slowLoads();
    loads.loadedFor(global());
    const pending = loads.request(custom('DT'));
    await loads.request(global());
    finish('DT');
    await pending;
    expect(shown).toEqual([]);
    expect(loads.isShown(global())).toBe(true);
  });

  it('lets the next ask try again after a load fails', async () => {
    const calls: string[] = [];
    let fail = true;
    const loads = new LeaderboardLoads<string>(
      async () => {
        calls.push('load');
        if (fail) throw new Error('no network');
        return 'ok';
      },
      () => calls.push('show'),
    );
    loads.loadedFor(global());
    await expect(loads.request(custom('DT'))).rejects.toThrow('no network');
    fail = false;
    await loads.request(custom('DT'));
    expect(calls).toEqual(['load', 'load', 'show']);
  });
});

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
   * A follow over a fake feed that shows what it was last asked for (`showing`) unless a load
   * fails (`fail`); `present` false stands for no playback.
   */
  function follow(initial: EditTimeline, shown?: EditTimeline) {
    let timeline = initial;
    const asked: LeaderboardQuery[] = [];
    const failures: unknown[] = [];
    const state = {
      showing: leaderboardQueryKey(readLeaderboardQuery(shown ?? initial).query),
      fail: false,
      present: true,
    };
    const parts = new LeaderboardFollow({
      timeline: () => timeline,
      feed: () =>
        state.present
          ? {
              leaderboardAsked: (query) => leaderboardQueryKey(query) === state.showing,
              reloadLeaderboard: (query) => {
                asked.push(query);
                if (state.fail) return Promise.reject(new Error('down'));
                state.showing = leaderboardQueryKey(query);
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

  it('asks for the new leaderboard 400 ms after the last change of the filter or the order', () => {
    const { asked, set } = follow(timelineWith({}));
    set(timelineWith({ modsMode: 'custom', modsCombos: 'DT' }));
    vi.advanceTimersByTime(399);
    expect(asked).toEqual([]);
    set(timelineWith({ modsMode: 'custom', modsCombos: 'DT', order: 'pp' }));
    vi.advanceTimersByTime(399);
    expect(asked).toEqual([]);
    vi.advanceTimersByTime(1);
    // One load for the burst, of the last time line.
    expect(asked).toHaveLength(1);
    expect(asked[0]).toMatchObject({ order: 'pp', mods: { mode: 'custom', combos: ['DT'] } });
  });

  it('does nothing for a change that leaves the leaderboard as it was', () => {
    const { asked, set } = follow(timelineWith({}));
    // Another option of the element, and a global filter's switch: nothing to load again.
    set(timelineWith({ rows: 7 }));
    set(timelineWith({ modsSd: false }));
    vi.advanceTimersByTime(2000);
    expect(asked).toEqual([]);
  });

  it('loads at once for a playback that shows another board than the time line names', () => {
    const { asked, parts } = follow(timelineWith({ order: 'score' }), timelineWith({}));
    parts.changed();
    vi.advanceTimersByTime(400);
    expect(asked).toHaveLength(1);
    expect(asked[0]).toMatchObject({ order: 'score' });
  });

  it('tries again at the next change after a load failed, and tells of the failure', async () => {
    const { asked, set, state, failures } = follow(timelineWith({}));
    state.fail = true;
    set(timelineWith({ order: 'score' }));
    await vi.advanceTimersByTimeAsync(400);
    expect(asked).toHaveLength(1);
    expect(failures).toHaveLength(1);
    // The same time line again (the user clicks the same value): the board is still the old one.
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
    expect(asked[0]).toMatchObject({ order: 'score' });
  });

  it('is quiet once disposed', () => {
    const { asked, set, parts } = follow(timelineWith({}));
    set(timelineWith({ order: 'pp' }));
    parts.dispose();
    vi.advanceTimersByTime(2000);
    expect(asked).toEqual([]);
  });

  it('gives up waiting for a playback after a while', () => {
    const parts = new LeaderboardFollow({
      timeline: () => timelineWith({ order: 'pp' }),
      feed: () => null,
    });
    parts.changed();
    expect(() => vi.advanceTimersByTime(60_000)).not.toThrow();
  });
});
