/** What the studio knows of a made-up website as its API and its answers change. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { OsuApiState } from '@ord/core';
import type { WebsiteRead } from '../src/playback/play-website.ts';
import type { WidgetFeed } from '../src/playback/widget-sources.ts';
import { NO_NEEDS } from '../src/project/website-needs.ts';
import { WebsiteStatus } from '../src/project/website-status.ts';
import type { OtherPlayFeed } from '../src/project/website-status.ts';
import { newTimeline } from './project-fixtures.ts';

afterEach(() => vi.unstubAllGlobals());

const NOW = 1_800_000_000_000;
const PLAYER = { ...NO_NEEDS, player: true };

/** A play of the website: it answers what it is asked again only while it is up. */
function playOf() {
  const site = { up: false, asked: 0, answer: (): void => {} };
  const listeners = new Set<() => void>();
  let read: WebsiteRead<unknown> = { state: 'missing', reason: 'unreachable' };
  const listen = (listener: () => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };
  const feed = {
    get reads() {
      return { beatmap: read, player: read, topPlays: null, boards: [] };
    },
    pool: { readsOf: () => [read] },
    onReadsChange: listen,
    onAskingChange: listen,
    onBoardsChange: listen,
    onPicturesHad: listen,
    website: null,
    apiIs: () => false,
    askAgain: () => {
      site.asked++;
      return new Promise<void>((resolve) => {
        site.answer = () => {
          if (site.up) read = { state: 'fresh', value: {}, fetchedAt: NOW };
          for (const listener of listeners) listener();
          resolve();
        };
      });
    },
  } as unknown as WidgetFeed;
  return { site, feed, listeners };
}

/** The studio's status of a play, with an application whose API is at `first`. */
async function studio(first: OsuApiState) {
  const prefs = { hidden: false };
  let tell = (_: { state: OsuApiState }): void => {};
  vi.stubGlobal('window', {
    ord: {
      invoke: async () => ({ ok: true, value: { state: first } }),
      on: (_: string, listener: typeof tell) => {
        tell = listener;
        return () => {};
      },
    },
  });
  const play = playOf();
  const current = { feed: play.feed, others: [] as OtherPlayFeed[] };
  const status = new WebsiteStatus({
    feed: () => current.feed,
    others: () => current.others,
    playerName: () => 'Made Up Player',
    keeps: () => false,
    drawsPlace: () => undefined,
    hidesUnset: () => prefs.hidden,
    openApiSettings: () => {},
  });
  await vi.waitFor(() => expect(status.apiState).toBe(first));
  return { status, prefs, current, becomes: (state: OsuApiState) => tell({ state }), ...play };
}

describe('the studio’s status of the website’s data', () => {
  it.each(['unreachable', 'invalidCredentials', 'notConfigured'] as const)(
    'asks again for what is missing once an API that is %s becomes connected',
    async (first) => {
      const { site, becomes } = await studio(first);
      expect(site.asked).toBe(0);
      becomes('connected');
      expect(site.asked).toBe(1);
    },
  );

  it('asks nothing when a connected API stops answering', async () => {
    const { site, becomes } = await studio('connected');
    becomes('unreachable');
    expect(site.asked).toBe(0);
  });

  it('sends nothing while a retry is under way', async () => {
    const { status, site } = await studio('unreachable');
    status.retry();
    status.retry();
    expect(site.asked).toBe(1);
    expect(status.retrying).toBe(true);
    site.answer();
    await vi.waitFor(() => expect(status.retrying).toBe(false));
    status.retry();
    expect(site.asked).toBe(2);
  });

  it('drops the line once a retry is answered, and tells its listeners', async () => {
    const { status, site } = await studio('unreachable');
    status.follow();
    const told = vi.fn();
    status.subscribe(told);
    expect(status.hint([{ section: 'player', needs: PLAYER }])?.action).toBe('retry');
    site.up = true;
    status.retry();
    site.answer();
    await vi.waitFor(() => expect(status.retrying).toBe(false));
    expect(status.hint([{ section: 'player', needs: PLAYER }])).toBeNull();
    expect(told).toHaveBeenCalled();
  });

  it('asks again for, and listens to, every play of the project', async () => {
    const { status, current, site, listeners } = await studio('unreachable');
    const second = playOf();
    const replay = { kind: 'replay', hash: 'b'.repeat(32) } as const;
    current.others = [{ play: 2, replay, feed: second.feed, playerName: 'Made Up Second' }];
    status.follow();
    expect(second.listeners.size).toBe(listeners.size);
    status.retry();
    expect([site.asked, second.site.asked]).toEqual([1, 1]);
    site.answer();
    expect(status.retrying).toBe(true);
    second.site.answer();
    await vi.waitFor(() => expect(status.retrying).toBe(false));
    status.dispose();
    expect(second.listeners.size).toBe(0);
  });

  it('listens to the play that is loaded now, and to no other', async () => {
    const { status, current, listeners } = await studio('connected');
    status.follow();
    expect(listeners.size).toBeGreaterThan(0);
    const next = playOf();
    current.feed = next.feed;
    status.follow();
    expect(listeners.size).toBe(0);
    expect(next.listeners.size).toBeGreaterThan(0);
    status.dispose();
    expect(next.listeners.size).toBe(0);
  });

  it('hides the mark and the line of an API that is not set up, and no other', async () => {
    const { status, prefs, becomes } = await studio('notConfigured');
    const timeline = newTimeline();
    const hint = () => status.hint([{ section: 'player', needs: PLAYER }]);
    expect(status.badge(timeline)?.kind).toBe('setup');
    expect(hint()?.action).toBe('setup');
    prefs.hidden = true;
    expect(status.badge(timeline)).toBeNull();
    expect(hint()).toBeNull();
    becomes('unreachable');
    expect(status.badge(timeline)?.kind).toBe('missing');
    expect(hint()?.action).toBe('retry');
  });

  it('tells the studio when the setting is changed', async () => {
    const { status, prefs } = await studio('notConfigured');
    status.follow();
    await Promise.resolve();
    const told = vi.fn();
    status.subscribe(told);
    status.follow();
    await Promise.resolve();
    expect(told).not.toHaveBeenCalled();
    prefs.hidden = true;
    const { version } = status;
    status.follow();
    await Promise.resolve();
    expect(told).toHaveBeenCalledTimes(1);
    expect(status.version).toBeGreaterThan(version);
  });
});
