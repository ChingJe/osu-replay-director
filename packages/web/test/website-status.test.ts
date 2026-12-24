/** What the studio knows of a made-up website as its API and its answers change. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { OsuApiState } from '@ord/core';
import type { WebsiteRead } from '../src/playback/play-website.ts';
import type { WidgetFeed } from '../src/playback/widget-sources.ts';
import { NO_NEEDS } from '../src/project/website-needs.ts';
import { WebsiteStatus } from '../src/project/website-status.ts';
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
  const current = { feed: play.feed };
  const status = new WebsiteStatus({
    feed: () => current.feed,
    playerName: () => 'Made Up Player',
    keeps: () => false,
    drawsPlace: () => undefined,
    openApiSettings: () => {},
  });
  await vi.waitFor(() => expect(status.play().state).toBe(first));
  return { status, current, becomes: (state: OsuApiState) => tell({ state }), ...play };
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
    expect(status.hint('player', PLAYER)?.action).toBe('retry');
    site.up = true;
    status.retry();
    site.answer();
    await vi.waitFor(() => expect(status.retrying).toBe(false));
    expect(status.hint('player', PLAYER)).toBeNull();
    expect(told).toHaveBeenCalled();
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

  it('hides the neutral mark alone when it is not to be shown again', async () => {
    const { status, becomes } = await studio('notConfigured');
    const timeline = newTimeline();
    expect(status.badge(timeline, false)?.kind).toBe('setup');
    expect(status.badge(timeline, true)).toBeNull();
    becomes('unreachable');
    expect(status.badge(timeline, true)?.kind).toBe('missing');
  });
});
