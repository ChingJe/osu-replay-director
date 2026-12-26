import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { BeatmapSetInfo, ReplayInfo } from '@ord/core';
import { LibraryData } from '../src/shell/screen/library-data.ts';
import type { LibraryDataHost } from '../src/shell/screen/library-data.ts';
import { DEFAULT_LIBRARY_PREFS } from '../src/prefs/library-prefs.ts';
import { initialState } from '../src/shell/screen/library-state.ts';
import type { ScreenState } from '../src/shell/screen/library-state.ts';
import { beatmapSet, md5, replay } from './library-fixtures.ts';

const lists: { sets: BeatmapSetInfo[]; replays: ReplayInfo[] } = { sets: [], replays: [] };

vi.mock('../src/ipc.ts', () => ({
  call: vi.fn(async (channel: string) =>
    channel === 'library.listBeatmapSets'
      ? lists.sets
      : channel === 'library.listReplays'
        ? lists.replays
        : [],
  ),
}));

const sets = [
  beatmapSet({ id: 'stable:a', title: 'Alpha' }, [{ version: 'Easy', md5: md5('a') }]),
  beatmapSet({ id: 'stable:b', title: 'Beta' }, [{ version: 'Easy', md5: md5('b') }]),
];
const replays = [
  replay({ id: 'stable:r1', beatmapMd5: md5('b'), timestamp: 2 }),
  replay({ id: 'stable:r2', beatmapMd5: md5('b'), timestamp: 1 }),
];

let state: ScreenState;
let reading: boolean;
let listed: boolean[];

function makeData(): LibraryData {
  const host: LibraryDataHost = {
    state: () => state,
    setState: (next) => {
      state = next;
    },
    render: () => {},
    onSkins: () => {},
    onListed: (firstShow) => listed.push(firstShow),
    onImported: () => {},
    chooseVideos: async () => false,
    choices: () => 0,
    selectSet: () => {},
    reading: () => reading,
  };
  return new LibraryData(host);
}

beforeEach(() => {
  // The user left set Beta (difficulty b) and replay r2 selected, and the first start after a
  // cache clear has only the first set of the scan.
  state = {
    ...initialState(DEFAULT_LIBRARY_PREFS),
    selection: { setId: 'stable:b', md5: md5('b') },
    replayId: 'stable:r2',
    scroll: { beatmaps: 300, replays: 100, projects: 0 },
  };
  reading = true;
  listed = [];
  lists.sets = [sets[0]!];
  lists.replays = [];
});

describe('LibraryData while a source is read for the first time', () => {
  it('keeps the remembered selection and shows nothing as the first show until the full list', async () => {
    const data = makeData();
    await data.refresh();
    // The partial list has only Alpha: that is what is selected until the full list arrives, and
    // it is not the first show (which restores scroll and reveals the selection).
    expect(state.selection?.setId).toBe('stable:a');
    expect(listed).toEqual([false]);
    expect(state.scroll.beatmaps).toBe(300);

    lists.sets = [...sets];
    lists.replays = [...replays];
    reading = false;
    await data.refresh();
    expect(state.selection).toEqual({ setId: 'stable:b', md5: md5('b') });
    expect(state.replayId).toBe('stable:r2');
    expect(listed).toEqual([false, true]);
  });

  it('does not put back a replay selection the user changed meanwhile', async () => {
    const data = makeData();
    await data.refresh();
    // The user picks the other replay, which the partial list did not choose.
    state = { ...state, replayId: 'stable:r1' };
    lists.sets = [...sets];
    lists.replays = [...replays];
    reading = false;
    await data.refresh();
    expect(state.replayId).toBe('stable:r1');
    // The selection was not touched by the user: the remembered one comes back.
    expect(state.selection).toEqual({ setId: 'stable:b', md5: md5('b') });
  });

  it('shows the first list at once when nothing is being read', async () => {
    reading = false;
    lists.sets = [...sets];
    lists.replays = [...replays];
    const data = makeData();
    await data.refresh();
    expect(listed).toEqual([true]);
    expect(state.selection?.setId).toBe('stable:b');
    expect(state.replayId).toBe('stable:r2');
  });
});
