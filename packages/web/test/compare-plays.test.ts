/** What the studio does with the replay picked in the dialog, with stand-ins for the dialog and the reading. */
import { beforeEach, expect, it, vi } from 'vitest';
import type { KeptWebsite, ReplayInfo } from '@ord/core';
import type { TimelineEdit } from '@ord/core/edit';
import type { CompareDialogOptions } from '../src/shell/compare/compare-dialog.ts';
import { comparePlay, opponentOf } from '../src/play/compare-plays.ts';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import { savePrefs } from '../src/prefs/prefs-store.ts';
import { md5, replay } from './library-fixtures.ts';
import { FACTS } from './project-fixtures.ts';

const stage = vi.hoisted(() => ({
  dialog: null as CompareDialogOptions | null,
  read: async (): Promise<void> => {},
  told: [] as string[],
}));
vi.mock('../src/shell/compare/compare-dialog.ts', () => ({
  openCompareDialog: (options: CompareDialogOptions) => {
    stage.dialog = options;
  },
}));
const made = vi.hoisted(() => ({ from: [] as unknown[] }));
vi.mock('../src/shell/compare/create-two-plays.ts', () => ({
  createTwoPlays: async (first: unknown) => {
    made.from.push(first);
    return { id: 'made', name: 'Song (vs Nerisse)' };
  },
}));
vi.mock('../src/ui/toast.ts', () => ({ showToast: (text: string) => stage.told.push(text) }));
vi.mock('../src/shell/compare/read-beside.ts', () => ({
  readPlay: async () => {
    await stage.read();
    return { played: {}, facts: FACTS };
  },
}));

const of = (playerName: string): ReplayInfo =>
  replay({ id: `imported:${md5(playerName)}`, playerName });
const WEBSITE = {
  boards: [],
  avatars: [],
  pictures: [],
  others: [{ play: 2 }],
} as unknown as KeptWebsite;

const FAILURE = { effectMs: 3000, out: null };

const edits: { edit: TimelineEdit; also: { website?: KeptWebsite } }[] = [];
let known: string[];

beforeEach(() => {
  edits.length = 0;
  known = [];
  stage.dialog = null;
  stage.told = [];
  stage.read = async () => {};
  made.from = [];
  savePrefs(DEFAULT_PREFS);
});

function opponent(website?: KeptWebsite) {
  const project = {
    state: {
      committed: { website },
      edit: (edit: TimelineEdit, also: { website?: KeptWebsite }) => {
        edits.push({ edit, also });
        return { ok: true };
      },
    },
    knowReplay: (hash: string) => known.push(hash),
  };
  const ctx = { options: { replay: of('Ostrelle') }, project, look: { skipIntro: true } };
  const others = [{ info: of('Marlowick') }];
  return opponentOf(ctx as never, { target: {}, data: {}, others } as never)!;
}

it('puts the other replay in, in one edit without the website data of the one before', async () => {
  const timeline = { ...DEFAULT_PREFS.export.timeline, failure: FAILURE };
  savePrefs({ ...DEFAULT_PREFS, export: { ...DEFAULT_PREFS.export, timeline } });
  const { name, change } = opponent(WEBSITE);
  expect(name).toBe('Marlowick');
  change();
  expect(stage.dialog).toMatchObject({ title: 'Change Marlowick…', current: of('Marlowick') });
  const goOn = await stage.dialog!.take(of('Nerisse'), new AbortController().signal);
  expect(edits).toEqual([]);
  goOn!();
  const hash = md5('Nerisse');
  expect(known).toEqual([hash]);
  expect(edits).toEqual([
    {
      edit: {
        op: 'setOpponent',
        replay: { kind: 'replay', hash },
        facts: FACTS,
        names: { was: ['Ostrelle', 'Marlowick'], now: ['Ostrelle', 'Nerisse'] },
        rules: timeline,
      },
      also: { website: { boards: [], avatars: [], pictures: [] } },
    },
  ]);
});

it('changes nothing when the dialog is closed while the replay is read', async () => {
  opponent().change();
  const closed = new AbortController();
  stage.read = async () => closed.abort();
  expect(await stage.dialog!.take(of('Nerisse'), closed.signal)).toBeNull();
  expect([edits, known]).toEqual([[], []]);
});

it('says that a project was made when it cannot be opened', async () => {
  const switched: string[] = [];
  const file = {
    name: () => 'Song',
    switchTo: async (id: string) => {
      switched.push(id);
      throw new Error('That version was made by a newer version of the program.');
    },
  };
  const options = { replay: of('Ostrelle'), target: {}, title: 'Song', beatmapMd5: md5('map') };
  comparePlay({ options, project: { file } } as never);
  const goOn = await stage.dialog!.take(of('Nerisse'), new AbortController().signal);
  goOn!();
  await vi.waitFor(() => expect(stage.told).toHaveLength(1));
  expect(switched).toEqual(['made']);
  expect(stage.told).toEqual([
    'Created “Song (vs Nerisse)”, but it could not be opened: That version was made by a newer version of the program.',
  ]);
});

it('tells who the open project compares with, for the new name, and the offset of its song', async () => {
  const file = { name: () => 'Song (vs Marlowick)', switchTo: async () => {} };
  const options = { replay: of('Ostrelle'), target: {}, title: 'Song', beatmapMd5: md5('map') };
  const loaded = { others: [{ info: of('Marlowick') }] };
  const state = { committed: { songOffsetMs: 24 } };
  comparePlay({ options, project: { file, state }, loaded } as never);
  await stage.dialog!.take(of('Nerisse'), new AbortController().signal);
  comparePlay({ options, project: { file }, loaded: null } as never);
  await stage.dialog!.take(of('Nerisse'), new AbortController().signal);
  expect(made.from).toMatchObject([
    { projectName: 'Song (vs Marlowick)', opponent: 'Marlowick', songOffsetMs: 24 },
    { projectName: 'Song (vs Marlowick)' },
  ]);
  expect(made.from[1]).not.toHaveProperty('opponent');
});
