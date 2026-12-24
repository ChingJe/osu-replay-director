/**
 * `Keep as it is` and `Update now`, on the application with the server package's made-up website:
 * what the project keeps, what is asked for it, and what the history holds.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_BOARD_QUERY, builtinSceneLooks } from '@ord/core';
import type { BoardQuery, KeptWebsite, OrdBridge } from '@ord/core';
import {
  bridgeTo,
  fixture,
  makeTempRoot,
  removeTempRoot,
  setupClient,
} from '../../../test-support/website-application.ts';
import type { ClientSetup } from '../../../test-support/website-application.ts';
import { until } from '../../../test-support/timing.ts';
import { previewJobOnline, replayOnline } from '../src/export/play-online.ts';
import { WebsiteStatus } from '../src/project/website-status.ts';
import { WebsiteKeep } from '../src/studio/control/website-keep.ts';
import { clipBoards } from './clip-boards.ts';
import { loadProject, newState } from './project-fixtures.ts';
import { MD5, ROUTES, TARGET, exportPlay, openPlay, serve } from './website-play.ts';

vi.mock('../src/page-log.ts', () => ({ logToApp: () => {} }));

const MONTH = 31 * 24 * 3600_000;
const HIDDEN: BoardQuery = {
  ...DEFAULT_BOARD_QUERY,
  mods: { ...DEFAULT_BOARD_QUERY.mods, mode: 'custom', combos: ['HD'], hd: false },
};

let root: string;
let app: ClientSetup;
let sent: string[];
const toast = vi.fn();

beforeEach(async () => {
  root = await makeTempRoot();
  app = setupClient(root);
  serve(app);
  sent = [];
  toast.mockReset();
  const bridge = bridgeTo(app);
  const invoke = (channel: string, request: never) => {
    sent.push(channel);
    return (bridge.invoke as (c: string, r: never) => unknown)(channel, request);
  };
  vi.stubGlobal('window', { ord: { invoke, on: () => () => {} } as unknown as OrdBridge });
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(async () => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await removeTempRoot(root);
});

/** A studio on the player's replay: the project, the playback's feed and the keeper. */
async function studio(website?: KeptWebsite) {
  const project = loadProject('k', builtinSceneLooks());
  const state = newState(website === undefined ? project : { ...project, website });
  const { feed } = openPlay({ kept: () => state.committed.website });
  const status = new WebsiteStatus({
    feed: () => feed,
    playerName: () => 'someone',
    drawsPlace: () => undefined,
    openApiSettings: () => {},
  });
  status.follow();
  const keeper = new WebsiteKeep({ state, feed: () => feed, status, toast });
  await feed.settled;
  await until(() => status.play().state !== null);
  return { state, feed, status, keeper };
}

type Studio = Awaited<ReturnType<typeof studio>>;

const idle = ({ keeper }: Studio) => until(() => keeper.busy === null);

async function kept() {
  const opened = await studio();
  opened.keeper.setKeep(true);
  await idle(opened);
  return opened;
}

const requests = () => app.website.apiRequests().length;
const scoresOf = ({ feed }: Studio) => feed.sources!.boards(DEFAULT_BOARD_QUERY)?.scores;

/** The website's leaderboard now lists only its first score. */
function changeBoard(): void {
  const { scores } = fixture('leaderboard') as { scores: unknown[] };
  app.website.on(ROUTES.board, () => ({ json: { scores: scores.slice(0, 1) } }));
}

describe('Keep as it is', () => {
  it('puts what the play has into the project in one step, asking only for what a card lacks', async () => {
    const opened = await studio();
    const { state, keeper } = opened;
    expect(keeper.available).toBe(true);
    const before = requests();
    keeper.setKeep(true);
    expect(keeper.busy).toBe('keeping');
    await idle(opened);
    // The best scores, which no board asked for and a card of the video draws.
    expect(requests()).toBe(before + 1);
    const website = state.committed.website!;
    expect(website.topPlays!.value).not.toHaveLength(0);
    expect(website.beatmap!.value!.beatmapId).toBeGreaterThan(0);
    expect(website.player!.value!.username).toBeTruthy();
    expect(website.boards).toMatchObject([{ mods: [] }]);
    expect(website.boards[0]!.scores).not.toHaveLength(0);
    expect(website.avatars.length).toBeGreaterThan(0);
    expect(keeper.dataOf).toBe(website.boards[0]!.fetchedAt);
    expect(state.undo()).toBe('Keep website data');
    expect(state.committed.website).toBeUndefined();
    expect(state.redo()).toBe('Keep website data');
    expect(state.committed.website).toBe(website);
  });

  it('shows the same play after the website changed, the cache went and the network too', async () => {
    const first = await kept();
    const website = JSON.parse(JSON.stringify(first.state.committed.website)) as KeptWebsite;
    const shown = { player: first.feed.sources!.player, scores: scoresOf(first) };
    app.clock.time += MONTH;
    changeBoard();
    for (const away of [false, true]) {
      if (away) app.website.offline = new TypeError('fetch failed');
      const before = requests();
      sent.length = 0;
      const again = await studio(website);
      expect({ player: again.feed.sources!.player, scores: scoresOf(again) }).toEqual(shown);
      expect(again.keeper.on).toBe(true);
      expect(requests()).toBe(before);
      expect(sent.filter((channel) => /beatmap|leaderboard|user|pictures/.test(channel))).toEqual(
        [],
      );
    }
  });

  it('is what every export has, without credentials or cache, asking nothing for any board order', async () => {
    const website = (await kept()).state.committed.website!;
    await app.client.disconnect();
    await app.cache.clear();
    const before = requests();
    sent.length = 0;
    const opened = await studio(website);
    const sorted: BoardQuery = { ...DEFAULT_BOARD_QUERY, order: 'score', size: 50 };
    await opened.feed.ensure(clipBoards([sorted]));
    const dialog = await previewJobOnline(opened.feed, {
      waiting: () => {},
      open: () => true,
      timeline: opened.state.timeline,
      cardPlaces: () => opened.feed.cardPlaces,
    });
    if (typeof dialog === 'string') throw new Error(dialog);
    const beatmap = { setId: TARGET.setId, md5: MD5 };
    const line = await replayOnline(
      'imported:r1',
      beatmap,
      opened.state.timeline,
      exportPlay(),
      website,
    );
    for (const { online } of [dialog, line]) {
      expect(online.beatmap).toEqual(website.beatmap!.value);
      expect(online.player).toEqual(website.player!.value);
      expect(online.topPlays).toEqual(website.topPlays!.value);
      expect(online.boards[0]!.scores).not.toHaveLength(0);
      expect(online.avatars.length).toBeGreaterThan(0);
    }
    expect(line.online.boards).toEqual(dialog.online.boards);
    expect(requests()).toBe(before);
    const asked = /^osuApi\.(beatmap|leaderboard|user|userBest|pictures)$/;
    expect(sent.filter((channel) => asked.test(channel))).toEqual([]);
  });

  it('adds a board asked for later, once, as no step of the history', async () => {
    const opened = await kept();
    const { state, feed } = opened;
    const step = state.step;
    const before = requests();
    await feed.ensure(clipBoards([HIDDEN]));
    await until(() => state.committed.website!.boards.length === 2);
    expect(requests()).toBe(before + 1);
    expect(state.step).toBe(step);
    // The undo of the keeping and its redo lose nothing of it.
    expect(state.undo()).toBe('Keep website data');
    expect(state.redo()).toBe('Keep website data');
    expect(state.committed.website!.boards).toHaveLength(2);
    await feed.ensure(clipBoards([DEFAULT_BOARD_QUERY, HIDDEN]));
    expect(requests()).toBe(before + 1);
  });

  it('switched off follows the website again, in one step', async () => {
    const opened = await kept();
    changeBoard();
    app.clock.time += MONTH;
    opened.keeper.setKeep(false);
    expect(opened.state.committed.website).toBeUndefined();
    await until(() => scoresOf(opened)?.length === 1);
    expect(opened.state.undo()).toBe('Follow the website');
    await until(() => (scoresOf(opened)?.length ?? 0) > 1);
  });
});

describe('Update now', () => {
  it('asks the website again, past the cache, and replaces the data in one step', async () => {
    const opened = await kept();
    const { state, keeper } = opened;
    const old = state.committed.website!;
    changeBoard();
    const before = requests();
    keeper.update();
    expect(keeper.busy).toBe('updating');
    keeper.update();
    await idle(opened);
    // The difficulty, the player, the best scores and the board in use; the second press asks nothing.
    expect(requests()).toBe(before + 4);
    expect(toast).toHaveBeenCalledExactlyOnceWith('Website data updated.', 'success');
    expect(state.committed.website!.boards[0]!.scores).toHaveLength(1);
    await until(() => scoresOf(opened)?.length === 1);
    expect(state.undo()).toBe('Update website data');
    expect(state.committed.website).toBe(old);
    await until(() => (scoresOf(opened)?.length ?? 0) > 1);
  });

  it('changes nothing when one answer fails, and says why', async () => {
    const opened = await kept();
    const { state, keeper } = opened;
    const old = state.committed.website;
    const step = state.step;
    changeBoard();
    app.website.on(ROUTES.player, { status: 500 });
    keeper.update();
    await idle(opened);
    expect(toast).toHaveBeenCalledExactlyOnceWith(
      'The website data was not updated: The osu! website did not answer.',
      'warning',
    );
    expect(state.committed.website).toBe(old);
    expect(state.step).toBe(step);
  });

  it('writes nothing once the data is given up meanwhile', async () => {
    const opened = await kept();
    const { state, keeper } = opened;
    keeper.update();
    keeper.setKeep(false);
    await idle(opened);
    expect(state.committed.website).toBeUndefined();
    expect(toast).not.toHaveBeenCalled();
  });

  it.each(['keeps the same data', 'follows the website'])(
    'writes nothing into another version, one that %s, opened meanwhile',
    async (which) => {
      const opened = await kept();
      const { state, keeper } = opened;
      const old = state.committed.website!;
      const project = loadProject('k', builtinSceneLooks());
      const other = which === 'keeps the same data' ? { ...project, website: old } : project;
      changeBoard();
      keeper.update();
      state.reset(other);
      await idle(opened);
      expect(state.committed).toBe(other);
      expect(toast).toHaveBeenCalledExactlyOnceWith(
        'The website data was not applied: another version was opened.',
        'warning',
      );
    },
  );

  it('keeps nothing into another version opened while it was keeping', async () => {
    const opened = await studio();
    const { state, keeper } = opened;
    const other = loadProject('k', builtinSceneLooks());
    keeper.setKeep(true);
    state.reset(other);
    await idle(opened);
    expect(state.committed.website).toBeUndefined();
  });

  it('writes nothing once the studio is closed', async () => {
    const opened = await kept();
    const old = opened.state.committed.website;
    changeBoard();
    opened.keeper.update();
    opened.state.close();
    await idle(opened);
    expect(opened.state.committed.website).toBe(old);
  });
});
