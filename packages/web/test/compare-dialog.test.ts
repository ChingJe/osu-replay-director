/** The dialog that picks another replay, while what it is for is under way. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { el } from '../src/dom.ts';
import { openCompareDialog } from '../src/shell/compare/compare-dialog.ts';
import { quietFor, until } from '../../../test-support/timing.ts';
import { installFakeDom } from './fake-dom.ts';
import type { FakeElement } from './fake-dom.ts';
import { beatmapSet, md5, replay } from './library-fixtures.ts';

const parts = vi.hoisted(() => ({ body: null as unknown, footer: null as unknown }));
const shut = vi.hoisted(() => ({ close: () => {} }));
vi.mock('../src/ui/dialog.ts', () => ({
  openDialog: ({ onClose }: { onClose: () => void }) => {
    shut.close = onClose;
    return { ...parts, close: onClose };
  },
}));
const notices = vi.hoisted(() => [] as string[]);
vi.mock('../src/ui/toast.ts', () => ({ showToast: (text: string) => notices.push(text) }));

const MAP = md5('map');
const play = (playerName: string) =>
  replay({ id: `imported:${md5(playerName)}`, playerName, beatmapMd5: MAP });
const FIRST = play('Ostrelle');

let asked: string[];
let went: number;
let finish: (error?: Error) => void;

beforeEach(() => {
  asked = [];
  went = 0;
  notices.length = 0;
  installFakeDom();
  parts.body = el('div');
  parts.footer = el('div');
  vi.stubGlobal('window', { setTimeout, clearTimeout });
  vi.spyOn(console, 'error').mockImplementation(() => {});
  openCompareDialog({
    title: 'Compare Ostrelle with…',
    action: 'Create',
    first: FIRST,
    lists: {
      sets: [beatmapSet({ id: 'imported:1' }, [{ md5: MAP, version: 'Insane' }])],
      replays: [FIRST, play('Marlowick')],
    },
    importSettings: {} as never,
    take: (second) => {
      asked.push(second.playerName!);
      return new Promise((resolve, reject) => {
        finish = (error) => (error === undefined ? resolve(() => void went++) : reject(error));
      });
    },
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const button = (name: string) =>
  (parts.footer as FakeElement).querySelector(`[data-action="${name}"]`)!;

it('goes on with what was made', async () => {
  button('compare-take').click();
  finish();
  await until(() => went === 1);
  expect(asked).toEqual(['Marlowick']);
});

it('does not go on when it was closed while the replay was taken', async () => {
  button('compare-take').click();
  shut.close();
  finish();
  await quietFor(20);
  expect([went, notices]).toEqual([0, []]);
});
