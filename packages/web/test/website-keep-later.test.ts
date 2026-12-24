/**
 * What is added to the kept website data after `Keep`, on the application with the server
 * package's made-up website: the boards and pictures the play had since, in the steps that keep.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_BOARD_QUERY } from '@ord/core';
import type { BoardQuery, OrdBridge, PictureAnswer } from '@ord/core';
import {
  bridgeTo,
  makeTempRoot,
  removeTempRoot,
  setupClient,
} from '../../../test-support/website-application.ts';
import type { ClientSetup } from '../../../test-support/website-application.ts';
import { until } from '../../../test-support/timing.ts';
import { boardNeeds } from '../src/project/website-needs.ts';
import { clipBoards } from './clip-boards.ts';
import { serve } from './website-play.ts';
import { idle, openStudio } from './website-studio.ts';

vi.mock('../src/page-log.ts', () => ({ logToApp: () => {} }));

const DAY = 24 * 3600_000;
const PICTURE = 'e'.repeat(64);

export const filtered = (...combos: string[]): BoardQuery => ({
  ...DEFAULT_BOARD_QUERY,
  mods: { ...DEFAULT_BOARD_QUERY.mods, mode: 'custom', combos, hd: false },
});
const HD = filtered('HD');

let root: string;
let app: ClientSetup;
let pictures: (url: string) => PictureAnswer | Promise<PictureAnswer>;
const toast = vi.fn();

beforeEach(async () => {
  root = await makeTempRoot();
  app = setupClient(root);
  serve(app);
  pictures = () => PICTURE;
  toast.mockReset();
  const bridge = bridgeTo(app, (url) => pictures(url));
  vi.stubGlobal('window', { ord: { ...bridge, on: () => () => {} } as unknown as OrdBridge });
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(async () => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await removeTempRoot(root);
});

const requests = () => app.website.apiRequests().length;

async function kept() {
  const opened = await openStudio(toast);
  opened.keeper.setKeep(true);
  await idle(opened);
  return opened;
}

const modsKept = ({ state }: Awaited<ReturnType<typeof kept>>) =>
  state.committed.website!.boards.map((board) => board.mods.join(''));

describe('a board asked for after Keep', () => {
  it('is not kept from an expired answer, which is shown with its line until Retry has it anew', async () => {
    const before = await openStudio(toast);
    await before.feed.ensure(clipBoards([HD]));
    app.clock.time += 40 * DAY;
    const opened = await kept();
    const { state, feed, status } = opened;
    const hint = () => status.hint('board', boardNeeds([HD]))?.text ?? '';
    app.website.offline = new TypeError('fetch failed');
    await feed.ensure(clipBoards([HD]));
    await until(() => hint().includes('Showing its data of'));
    expect(modsKept(opened)).toEqual(['']);

    app.website.offline = null;
    const sent = requests();
    status.retry();
    await until(() => state.committed.website!.boards.length === 2);
    expect(requests()).toBe(sent + 1);
    expect(state.committed.website!.boards[1]!.fetchedAt).toBe(app.clock.time);
    await until(() => status.hint('board', boardNeeds([HD])) === null);
  });
});
