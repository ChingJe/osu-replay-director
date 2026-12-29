/** What the studio does with the replay picked in the dialog, with stand-ins for the dialog and the reading. */
import { beforeEach, expect, it, vi } from 'vitest';
import type { KeptWebsite, ReplayInfo } from '@ord/core';
import { DEFAULT_TIMELINE_RULES } from '@ord/core/edit';
import type { TimelineEdit } from '@ord/core/edit';
import type { CompareDialogOptions } from '../src/shell/compare/compare-dialog.ts';
import { opponentOf } from '../src/play/compare-plays.ts';
import { md5, replay } from './library-fixtures.ts';
import { FACTS } from './project-fixtures.ts';

const stage = vi.hoisted(() => ({
  dialog: null as CompareDialogOptions | null,
  read: async (): Promise<void> => {},
}));
vi.mock('../src/shell/compare/compare-dialog.ts', () => ({
  openCompareDialog: (options: CompareDialogOptions) => {
    stage.dialog = options;
  },
}));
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

const edits: { edit: TimelineEdit; also: { website?: KeptWebsite } }[] = [];
let known: string[];

beforeEach(() => {
  edits.length = 0;
  known = [];
  stage.dialog = null;
  stage.read = async () => {};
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
        failure: DEFAULT_TIMELINE_RULES.failure,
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
