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
let answerImport: (setId: string) => void;

vi.mock('../src/ipc.ts', () => ({
  call: vi.fn(async (channel: string) => {
    if (channel === 'library.listBeatmapSets') return sets;
    if (channel !== 'library.import') return [];
    const id = await new Promise<string>((resolve) => (answerImport = resolve));
    return [{ ok: true, type: 'beatmapset', id }];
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

const OTHER = set('imported:other', 'Epsilon');

let state: ScreenState;
let selected: string[];
let choices: number;
let data: LibraryData;

/** The user clicks a set. */
const select = (setId: string): void => {
  choices++;
  state = { ...state, selection: { setId, md5: md5(setId === ALPHA.id ? 'a' : 'b') } };
};
const search = (text: string): void => {
  state = { ...state, filter: { ...state.filter, text } };
  data.recompute(true);
};

/** Starts an import; the returned function lets the main process answer it. */
async function startImport(setId = NEW_ID): Promise<() => Promise<void>> {
  const imported = data.importFiles(['token']);
  await new Promise((resolve) => setImmediate(resolve));
  const answer = answerImport;
  return () => {
    answer(setId);
    return imported;
  };
}

beforeEach(async () => {
  sets = [ALPHA, BETA];
  state = initialState(DEFAULT_LIBRARY_PREFS);
  selected = [];
  choices = 0;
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
    choices: () => choices,
    selectSet: (setId) => {
      selected.push(setId);
      state = { ...state, selection: { setId, md5: md5(setId === NEW_ID ? 'd' : 'e') } };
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

  it('stays on a set the user selected when nothing was selected before', async () => {
    search('nothing like this');
    expect(state.selection).toBeNull();
    const answer = await startImport();
    search('');
    select(BETA.id);
    await answer();
    sets = [ALPHA, BETA, ADDED];
    await data.refresh();
    expect(selected).toEqual([]);
  });

  it('stays when the user went to another set and back while the import ran', async () => {
    select(ALPHA.id);
    const answer = await startImport();
    select(BETA.id);
    select(ALPHA.id);
    await answer();
    sets = [ALPHA, BETA, ADDED];
    await data.refresh();
    expect(selected).toEqual([]);
  });

  it('goes to the new set when the list without the selected set moved the selection', async () => {
    select(BETA.id);
    const answer = await startImport();
    sets = [ALPHA];
    await data.refresh();
    expect(state.selection?.setId).toBe(ALPHA.id);
    await answer();
    sets = [ALPHA, ADDED];
    await data.refresh();
    expect(selected).toEqual([NEW_ID]);
  });

  it('waits past a list asked for before the answer and shown after it', async () => {
    const answer = await startImport();
    const early = data.refresh();
    await answer();
    sets = [ALPHA, BETA, ADDED];
    await early;
    expect(selected).toEqual([]);
    await data.refresh();
    expect(selected).toEqual([NEW_ID]);
  });

  it('goes to the set of the import asked for after the user selected, whichever ends first', async () => {
    const answerFirst = await startImport(OTHER.id);
    select(BETA.id);
    const answerSecond = await startImport();
    await answerSecond();
    await answerFirst();
    sets = [ALPHA, BETA, OTHER, ADDED];
    await data.refresh();
    expect(selected).toEqual([NEW_ID]);
  });

  it('goes to the set of each of two imports as they end', async () => {
    const answerFirst = await startImport(OTHER.id);
    const answerSecond = await startImport();
    await answerFirst();
    sets = [ALPHA, BETA, OTHER];
    await data.refresh();
    await answerSecond();
    sets = [ALPHA, BETA, OTHER, ADDED];
    await data.refresh();
    expect(selected).toEqual([OTHER.id, NEW_ID]);
  });

  it('goes to the set of the import that ends last, not of the one started last', async () => {
    const answerFirst = await startImport(OTHER.id);
    const answerSecond = await startImport();
    await answerSecond();
    await answerFirst();
    sets = [ALPHA, BETA, OTHER, ADDED];
    await data.refresh();
    expect(selected).toEqual([OTHER.id]);
  });

  it('stays on a set the user selected between the ends of two imports', async () => {
    const answerFirst = await startImport(OTHER.id);
    const answerSecond = await startImport();
    await answerFirst();
    sets = [ALPHA, BETA, OTHER];
    await data.refresh();
    select(BETA.id);
    await answerSecond();
    sets = [ALPHA, BETA, OTHER, ADDED];
    await data.refresh();
    expect(selected).toEqual([OTHER.id]);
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
