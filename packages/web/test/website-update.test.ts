/**
 * `Update now` with many boards, on the application with the server package's made-up website and
 * a made-up clock: the request limit, and the reads taken back once nothing waits for them.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { builtinSceneLooks } from '@ord/core';
import type { OrdBridge } from '@ord/core';
import { bridgeTo, fixture, quickClient } from '../../../test-support/website-application.ts';
import type { ClientSetup } from '../../../test-support/website-application.ts';
import { until } from '../../../test-support/timing.ts';
import { BoardPool } from '../src/playback/board-pool.ts';
import { loadProject } from './project-fixtures.ts';
import { ROUTES, serve, timed } from './website-play.ts';
import { openStudio } from './website-studio.ts';
import type { Studio } from './website-studio.ts';

vi.mock('../src/page-log.ts', () => ({ logToApp: () => {} }));

const BOARDS = 128;
const MINUTE = 60_000;

let app: ClientSetup;
/** When each request of the website's was sent, by the made-up clock, and its path and query. */
let sent: { at: number; url: string }[];
/** Whether the website refuses a request for a leaderboard with a limit. */
let refuses: () => boolean;
const toast = vi.fn();

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  toast.mockReset();
  app = quickClient();
  vi.spyOn(Date, 'now').mockImplementation(app.clock.now);
  serve(app);
  sent = [];
  refuses = () => false;
  for (const route of Object.values(ROUTES)) {
    const answer = app.website.routes.get(route)!;
    app.website.on(route, (url, init) => {
      sent.push({ at: performance.now(), url: `${url.pathname}${url.search}` });
      const refused = { status: 429, headers: { 'retry-after': '90' } };
      return route === ROUTES.board && refuses() ? refused : answer(url, init);
    });
  }
  vi.stubGlobal('window', {
    ord: { ...bridgeTo(app), on: () => () => {} } as unknown as OrdBridge,
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const boardMods = (index: number) => `M${index}`;
const asked = () => sent.filter(({ url }) => /mods%5B%5D=M\d/.test(url));

/** A studio that keeps its data, whose boards in use are then `BOARDS` requests. */
async function kept({ topPlays = false } = {}) {
  const { value: opened } = await timed(openStudio(toast));
  if (topPlays) await timed(opened.feed.topPlays());
  opened.keeper.setKeep(true);
  await timed(idle(opened));
  const beatmapId = (fixture('beatmap-lookup') as { id: number }).id;
  vi.spyOn(BoardPool.prototype, 'questionsOf').mockImplementation(() =>
    Array.from({ length: BOARDS }, (_, i) => ({ beatmapId, mods: [boardMods(i)], limit: 100 })),
  );
  sent = [];
  return opened;
}

const idle = ({ keeper }: Pick<Studio, 'keeper'>) =>
  until(() => keeper.busy === null, { timeoutMs: 20 * MINUTE });

const underWay = async (opened: Studio) => {
  opened.keeper.update();
  await timed(until(() => asked().length >= 35, { timeoutMs: 20 * MINUTE }));
};

/** Ten minutes of the made-up clock. */
const later = () => vi.advanceTimersByTimeAsync(10 * MINUTE);

describe('Update now with many boards', () => {
  it('asks all of them, never more than 30 requests in a minute, and is one step', async () => {
    const opened = await kept();
    const { state, keeper } = opened;
    const before = state.committed.website;
    keeper.update();
    expect(keeper.busy).toBe('updating');
    const { seconds } = await timed(idle(opened));

    expect(seconds).toBeGreaterThan(200);
    expect(asked()).toHaveLength(BOARDS);
    const times = sent.map(({ at }) => at);
    for (let i = 30; i < times.length; i++) {
      expect(times[i]! - times[i - 30]!).toBeGreaterThanOrEqual(MINUTE);
    }
    expect(toast).toHaveBeenCalledWith('Website data updated.', 'success');
    expect(state.committed.website!.boards).toHaveLength(BOARDS);
    state.undo();
    expect(state.committed.website).toBe(before);
  });

  it('lets another read through between its own', async () => {
    const opened = await kept();
    await underWay(opened);
    const beatmapId = (fixture('beatmap-lookup') as { id: number }).id;
    const own = app.client.leaderboard(beatmapId, ['EZ'], 100);
    // Refused at once, were the update's reads all waiting ahead of it.
    const { seconds } = await timed(own);
    expect(seconds).toBeLessThanOrEqual(61);
    expect(opened.keeper.busy).toBe('updating');
    await timed(idle(opened));
  });

  const WAYS_OUT: Record<string, (opened: Studio) => void> = {
    'Keep switched off': ({ keeper }) => keeper.setKeep(false),
    'another version opened': ({ state }) => state.reset(loadProject('b', builtinSceneLooks())),
    'another play’s project opened': ({ keeper, state }) => {
      state.replaced();
      keeper.dispose();
    },
    'the studio left': ({ keeper, state }) => {
      keeper.dispose();
      state.close();
    },
  };

  it.each(Object.entries(WAYS_OUT))('sends nothing more once %s', async (_way, leave) => {
    const opened = await kept();
    await underWay(opened);
    leave(opened);
    const reached = asked().length;
    await later();
    expect(asked()).toHaveLength(reached);
    expect(reached).toBeLessThan(BOARDS);
    expect(toast).not.toHaveBeenCalledWith('Website data updated.', 'success');
  });

  it.each([
    ['beatmap', ROUTES.beatmap, [ROUTES.beatmap, ROUTES.player]],
    ['player', ROUTES.player, [ROUTES.beatmap, ROUTES.player]],
    ['best scores', ROUTES.best, [ROUTES.beatmap, ROUTES.player, ROUTES.best]],
  ])('asks nothing more after the %s failed', async (_part, failing, reached) => {
    const opened = await kept({ topPlays: true });
    const before = opened.state.committed.website;
    app.website.on(failing, (url) => {
      sent.push({ at: performance.now(), url: url.pathname });
      return { status: 503, json: {} };
    });
    opened.keeper.update();
    await timed(idle(opened));
    await later();
    const paths = reached.map((route) => `/api/v2${route.split(' ')[1]}`);
    expect(sent.map(({ url }) => url.split('?')[0]).sort()).toEqual(paths.sort());
    expect(toast).toHaveBeenCalledWith(expect.stringContaining('was not updated'), 'warning');
    expect(opened.state.committed.website).toBe(before);
  });

  it('is refused at once during a longer pause the website asked for', async () => {
    const opened = await kept();
    const before = opened.state.committed.website;
    app.limiter.pauseFor(90_000);
    opened.keeper.update();
    const { seconds } = await timed(idle(opened));
    expect(seconds).toBeLessThan(5);
    await later();
    expect(sent).toEqual([]);
    expect(toast).toHaveBeenCalledWith(
      'The website data was not updated: Too many osu! API requests; the next one could be sent in 90 s. Try again later.',
      'warning',
    );
    expect(opened.state.committed.website).toBe(before);
  });

  it('says so when the website refuses with a limit, and stops asking', async () => {
    const opened = await kept();
    const before = opened.state.committed.website;
    // The last request the minute has room for: those after it wait in the queue.
    refuses = () => app.website.apiRequests().length === 29;
    opened.keeper.update();
    const { seconds } = await timed(idle(opened));
    expect(seconds).toBeLessThan(5);
    const reached = asked().length;
    await later();
    expect(asked()).toHaveLength(reached);
    expect(toast).toHaveBeenCalledWith(
      'The website data was not updated: The osu! website asked to slow down; try again in 90 s.',
      'warning',
    );
    expect(opened.state.committed.website).toBe(before);
  });
});
