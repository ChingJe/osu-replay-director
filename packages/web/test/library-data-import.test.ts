/** The set an import brings takes the selection only while nothing else has happened since. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { BeatmapSetInfo } from '@ord/core';
import { LibraryData } from '../src/shell/screen/library-data.ts';
import type { LibraryDataHost } from '../src/shell/screen/library-data.ts';
import { DEFAULT_LIBRARY_PREFS } from '../src/prefs/library-prefs.ts';
import { initialState } from '../src/shell/screen/library-state.ts';
import type { ScreenState } from '../src/shell/screen/library-state.ts';
import { beatmapSet, md5 } from './library-fixtures.ts';

let sets: BeatmapSetInfo[];
let answerImport: () => void;

vi.mock('../src/ipc.ts', () => ({
  call: vi.fn(async (channel: string) => {
    if (channel === 'library.listBeatmapSets') return sets;
    if (channel !== 'library.import') return [];
    await new Promise<void>((resolve) => (answerImport = resolve));
    return [{ ok: true, type: 'beatmapset', id: NEW_ID }];
  }),
}));

const toasts = vi.hoisted((): string[] => []);
vi.mock('../src/ui/toast.ts', () => ({
  showToast: (text: string) => toasts.push(text),
}));

const NEW_ID = 'imported:new';
const set = (id: string, title: string) =>
  beatmapSet({ id, title }, [{ version: 'Easy', md5: md5(title[0]!.toLowerCase()) }]);
const ALPHA = set('stable:a', 'Alpha');
const BETA = set('stable:b', 'Beta');
const ADDED = set(NEW_ID, 'Delta');

let state: ScreenState;
let selected: string[];
let data: LibraryData;

const select = (setId: string): void => {
  state = { ...state, selection: { setId, md5: md5(setId === ALPHA.id ? 'a' : 'b') } };
};
const search = (text: string): void => {
  state = { ...state, filter: { ...state.filter, text } };
  data.recompute(true);
};

/** Starts an import; the returned function lets the main process answer it. */
async function startImport(): Promise<() => Promise<void>> {
  const imported = data.importFiles(['token']);
  await new Promise((resolve) => setImmediate(resolve));
  return () => {
    answerImport();
    return imported;
  };
}

beforeEach(async () => {
  sets = [ALPHA, BETA];
  state = initialState(DEFAULT_LIBRARY_PREFS);
  selected = [];
  const host: LibraryDataHost = {
    state: () => state,
    setState: (next) => {
      state = next;
    },
    render: () => {},
    onSkins: () => {},
    onListed: () => {},
    onImported: () => {},
    chooseVideos: async () => false,
    selectSet: (setId) => {
      selected.push(setId);
    },
    reading: () => false,
  };
  data = new LibraryData(host);
  await data.refresh();
  toasts.length = 0;
});

describe('files imported while the library folder moves', () => {
  it('says to try again after the move', async () => {
    data.moving = true;
    await data.importFiles(['token']);
    expect(toasts).toEqual(['The library is being moved. Try again when the move has finished.']);
  });
});

describe('the selection after an import', () => {
  it('goes to the new set when the list arrives after the answer', async () => {
    await (
      await startImport()
    )();
    sets = [ALPHA, BETA, ADDED];
    await data.refresh();
    expect(selected).toEqual([NEW_ID]);
  });

  it('goes to the new set when the list arrived before the answer', async () => {
    const answer = await startImport();
    sets = [ALPHA, BETA, ADDED];
    await data.refresh();
    await answer();
    expect(selected).toEqual([NEW_ID]);
  });

  it('stays when the search hid the new set, also after the search is cleared', async () => {
    search('Alpha');
    await (
      await startImport()
    )();
    sets = [ALPHA, BETA, ADDED];
    await data.refresh();
    search('');
    await data.refresh();
    expect(selected).toEqual([]);
  });

  it('stays on a set the user selected while the list was on its way', async () => {
    await (
      await startImport()
    )();
    select(BETA.id);
    sets = [ALPHA, BETA, ADDED];
    await data.refresh();
    expect(selected).toEqual([]);
  });

  it('stays on a set the user selected while the import ran', async () => {
    const answer = await startImport();
    select(BETA.id);
    await answer();
    sets = [ALPHA, BETA, ADDED];
    await data.refresh();
    expect(selected).toEqual([]);
  });

  it('is not taken by a set that comes only after the first list since the import', async () => {
    await (
      await startImport()
    )();
    await data.refresh();
    sets = [ALPHA, BETA, ADDED];
    await data.refresh();
    expect(selected).toEqual([]);
  });
});
