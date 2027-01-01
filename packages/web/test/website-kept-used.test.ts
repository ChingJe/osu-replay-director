/**
 * Where the kept website data is read and what is shown of it, on the application with the server
 * package's made-up website.
 */
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_BOARD_QUERY, sceneFacts } from '@ord/core';
import type { BoardQuery, KeptWebsite, OrdBridge, PictureAnswer } from '@ord/core';
import {
  bridgeTo,
  fixture,
  makeTempRoot,
  removeTempRoot,
  setupClient,
} from '../../../test-support/website-application.ts';
import type { ClientSetup } from '../../../test-support/website-application.ts';
import { until } from '../../../test-support/timing.ts';
import { createPlayContext } from '../src/play/playback-context.ts';
import { unkeptUrls, withPictures } from '../src/playback/kept-collect.ts';
import { keptPictures } from '../src/playback/kept-website.ts';
import { boardNeeds } from '../src/project/website-needs.ts';
import { loadCoverRefs } from '../src/scenes/scene-sources.ts';
import { loadPlayScenes } from '../src/studio/preview/play-scenes.ts';
import { clipBoards } from './clip-boards.ts';
import { ROUTES, TARGET, serve } from './website-play.ts';
import { idle, openStudio } from './website-studio.ts';
import type { Studio } from './website-studio.ts';

vi.mock('../src/page-log.ts', () => ({ logToApp: () => {} }));

const DAY = 24 * 3600_000;
const PICTURE = 'e'.repeat(64);
const HD: BoardQuery = {
  ...DEFAULT_BOARD_QUERY,
  mods: { ...DEFAULT_BOARD_QUERY.mods, mode: 'custom', combos: ['HD'], hd: false },
};

let root: string;
let app: ClientSetup;
let pictures: (url: string) => PictureAnswer;
/** The addresses asked for of the picture host, by the play and for copies. */
let drawn: string[];

beforeEach(async () => {
  root = await makeTempRoot();
  app = setupClient(root);
  vi.spyOn(Date, 'now').mockImplementation(app.clock.now);
  serve(app);
  pictures = () => PICTURE;
  drawn = [];
  const bridge = bridgeTo(app, (url) => {
    drawn.push(url);
    return pictures(url);
  });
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
  const opened = await openStudio(vi.fn());
  opened.keeper.setKeep(true);
  await idle(opened);
  return opened;
}

/** What the thumbnail and the texts for YouTube say of the play. */
async function factsOf({ feed, setup, result }: Studio) {
  const session = { widgetSources: feed.sources, widgetFeed: feed, result } as never;
  const played = await loadPlayScenes({
    setup,
    target: TARGET,
    signal: new AbortController().signal,
    bestScores: true,
    session: () => session,
  });
  const data = played!.dataFor(DEFAULT_BOARD_QUERY);
  return sceneFacts(data, 'A skin', 0, setup.data.parsed.metadata).values;
}

describe('the data of a project that keeps it', () => {
  it('is what the renderer of the app is given', () => {
    const website = {};
    const context = createPlayContext({
      options: {},
      controller: {},
      chrome: {},
      project: { website },
      wanted: () => ({}),
    } as never);
    expect(context.rendererSettings.kept!()).toBe(website);
  });

  it('is what the thumbnail and the texts for YouTube take, asking nothing', async () => {
    const first = await kept();
    const website = first.state.committed.website!;
    const facts = await factsOf(first);
    app.clock.time += 40 * DAY;
    const user = fixture('user') as object;
    const moved = { ...user, country_code: 'NO', country: { code: 'NO', name: 'Norway' } };
    app.website.on(ROUTES.player, () => ({ json: moved }));
    const { scores } = fixture('leaderboard') as { scores: unknown[] };
    app.website.on(ROUTES.board, () => ({ json: { scores: scores.slice(1) } }));
    await app.cache.clear();
    const before = requests();
    expect(await factsOf(await openStudio(vi.fn(), website))).toEqual(facts);
    expect(requests()).toBe(before);
    expect(await factsOf(await openStudio(vi.fn()))).not.toEqual(facts);
  });

  it('has the covers of a card, which are not asked for', async () => {
    const opened = await kept();
    const [url, sha256] = [...keptPictures(opened.state.committed.website!)][0]!;
    drawn = [];
    const refs = await loadCoverRefs([url], opened.feed);
    expect(refs).toEqual([expect.objectContaining({ sha256 })]);
    expect(drawn).toEqual([]);
  });

  it('shows no mark about the website, though a board is lacking', async () => {
    const mark = async (keep: boolean) => {
      app.website.offline = null;
      const opened = keep ? await kept() : await openStudio(vi.fn());
      app.website.offline = new TypeError('fetch failed');
      await opened.feed.ensure(clipBoards([HD]));
      const { status, state } = opened;
      await until(() => status.hint([{ section: 'board', needs: boardNeeds([HD]) }]) !== null);
      vi.spyOn(status, 'videoNeeds').mockReturnValue(boardNeeds([HD]));
      return status.badge(state.committed.timeline);
    };
    expect(await mark(false)).not.toBeNull();
    await app.cache.clear();
    expect(await mark(true)).toBeNull();
  });
});

describe('the date of the data', () => {
  it('is that of the oldest, and the panel is drawn again once it changes', async () => {
    const opened = await kept();
    const { state, feed, keeper } = opened;
    const first = keeper.dataOf!;
    app.clock.time += DAY;
    // As the app names the boards in use: by a function, asked again when the data changes.
    await feed.ensure(() => clipBoards([HD]));
    await until(() => state.committed.website!.boards.length === 2);
    expect(keeper.dataOf).toBe(first);
    const face = keeper.face;
    keeper.update();
    await idle(opened);
    await until(() => keeper.dataOf === app.clock.time);
    expect(keeper.face).not.toBe(face);
  });
});

describe('the pictures of the data', () => {
  it('stay at Update when they cannot be had again', async () => {
    const opened = await kept();
    const { state, keeper } = opened;
    const { avatars } = state.committed.website!;
    expect(avatars).not.toEqual([]);
    pictures = () => null;
    keeper.update();
    await idle(opened);
    expect(state.committed.website!.avatars).toEqual(avatars);
  });

  it('are all copied, a batch after the other', async () => {
    const sample = JSON.parse(
      readFileSync(
        new URL('../../core/test/fixtures/kept-website-1.json', import.meta.url),
        'utf-8',
      ),
    ) as KeptWebsite;
    const bare = { ...sample, avatars: [], pictures: [] };
    const wanted = unkeptUrls(bare);
    expect(wanted.length).toBeGreaterThan(1);
    const batches: string[][] = [];
    const keep = async (urls: string[]) => {
      batches.push(urls);
      return urls.map(() => PICTURE);
    };
    const copied = await withPictures(bare, keep, 1);
    expect(batches).toEqual(wanted.map((url) => [url]));
    expect(unkeptUrls(copied)).toEqual([]);
  });
});
