/**
 * How much is asked for a play that is opened, looked at and exported while its answers are
 * within their lifetimes, on the application with the server package's made-up website.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { DEFAULT_BOARD_QUERY } from '@ord/core';
import type { BoardQuery, OrdBridge } from '@ord/core';
import {
  bridgeTo,
  makeTempRoot,
  removeTempRoot,
  setupClient,
} from '../../../test-support/website-application.ts';
import type { ClientSetup } from '../../../test-support/website-application.ts';
import { previewJobOnline, replayOnline } from '../src/export/play-online.ts';
import { clipBoards } from './clip-boards.ts';
import { MD5, TARGET, exportPlay, serve } from './website-play.ts';
import { openStudio } from './website-studio.ts';

vi.mock('../src/page-log.ts', () => ({ logToApp: () => {} }));

const MINUTE = 60_000;
const HD: BoardQuery = {
  ...DEFAULT_BOARD_QUERY,
  mods: { ...DEFAULT_BOARD_QUERY.mods, mode: 'custom', combos: ['HD'], hd: false },
};

let root: string;
let app: ClientSetup;
let reads: string[];

beforeEach(async () => {
  root = await makeTempRoot();
  app = setupClient(root);
  serve(app);
  reads = [];
  vi.spyOn(Date, 'now').mockImplementation(app.clock.now);
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const bridge = bridgeTo(app);
  const invoke = (channel: string, request: never) => {
    if (/^osuApi\.(beatmap|leaderboard|user|userBest)$/.test(channel)) reads.push(channel);
    return (bridge.invoke as (c: string, r: never) => unknown)(channel, request);
  };
  vi.stubGlobal('window', { ord: { invoke, on: () => () => {} } as unknown as OrdBridge });
});

afterEach(async () => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await removeTempRoot(root);
});

it('asks each thing once while the answers are within their lifetimes', async () => {
  const { feed, state, status } = await openStudio(() => {});
  const boards = clipBoards([DEFAULT_BOARD_QUERY, HD]);
  const look = async () => {
    app.clock.time += 19 * MINUTE;
    await feed.ensure(boards);
    await feed.topPlays();
    await feed.current([DEFAULT_BOARD_QUERY, HD]);
    status.videoNeeds(state.timeline, 1);
    expect(feed.leaderboardAsked(boards)).toBe(true);
  };
  await feed.ensure(boards);
  await look();
  await look();
  await look();
  const dialog = await previewJobOnline(feed, {
    waiting: () => {},
    open: () => true,
    timeline: state.timeline,
    cardPlaces: () => feed.cardPlaces,
  });
  expect(typeof dialog).not.toBe('string');
  const inDialog = reads.length;
  await replayOnline(
    'imported:r1',
    { setId: TARGET.setId, md5: MD5 },
    state.timeline,
    exportPlay(),
  );
  // Difficulty, player, best scores, and the two requests of the boards.
  expect(app.website.apiRequests()).toHaveLength(5);
  // Each once by the playback, which the dialog asks nothing more of; the command line reads
  // the cache for itself.
  expect([inDialog, reads.length]).toEqual([5, 9]);
});
