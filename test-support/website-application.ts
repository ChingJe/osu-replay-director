/** The application between a page and the server package's made-up website, with its real API client. */

import type { OrdBridge, OsuApiChannels, PictureAnswer } from '@ord/core';
import { ApiCache } from '../packages/server/src/osu-api/cache.ts';
import { TimerClock } from '../packages/server/test/osu-api/fake-clock.ts';
import { setupClient } from '../packages/server/test/osu-api/fake-website.ts';
import type { ClientSetup } from '../packages/server/test/osu-api/fake-website.ts';

export { makeTempRoot, removeTempRoot } from '../packages/server/test/helpers.ts';
export { fixture, setupClient } from '../packages/server/test/osu-api/fake-website.ts';
export type { ClientSetup };

/** Any picture of the website, by the name of its bytes. */
const PICTURE = 'e'.repeat(64);

/** An application that keeps the website's answers in memory and whose time is that of faked timers. */
export function quickClient(): ClientSetup {
  const entries = new Map<string, { value: unknown; storedAt: number }>();
  const cache = (now: () => number) =>
    Object.assign(new ApiCache({ folder: '' }), {
      kept: async (kind: string, key: string) => {
        const entry = entries.get(`${kind}:${key}`);
        const expired = now() - (entry?.storedAt ?? 0) >= 31 * 24 * 3600_000;
        return entry === undefined ? null : { ...entry, expired };
      },
      set: async (kind: string, key: string, value: unknown) => {
        entries.set(`${kind}:${key}`, { value: structuredClone(value), storedAt: now() });
      },
      // Real disk work here would take real time, which a test's faked time runs on past.
      remove: async (kind: string, key: string) => {
        entries.delete(`${kind}:${key}`);
      },
    });
  return setupClient('', { cache, clock: new TimerClock() });
}

/** `pictures` answers for the image host, which has every picture without it. */
export function bridgeTo(
  { client }: ClientSetup,
  pictures: (url: string, withinMs?: number) => PictureAnswer | Promise<PictureAnswer> = () =>
    PICTURE,
): Pick<OrdBridge, 'invoke'> {
  const answer = (channel: string, request: never): unknown => {
    const read = request as OsuApiChannels['osuApi.leaderboard']['request'] &
      OsuApiChannels['osuApi.userBest']['request'] &
      OsuApiChannels['osuApi.beatmap']['request'] & { username: string };
    const allow = {
      allowExpired: read.allowExpired,
      refresh: read.refresh,
      ...(read.withinMs === undefined ? {} : { withinMs: read.withinMs }),
      ...(read.group === undefined ? {} : { group: read.group }),
    };
    if (channel === 'osuApi.status') return client.status();
    if (channel === 'osuApi.dropReads') return client.dropReads(read.group!);
    if (channel === 'osuApi.beatmap') return client.beatmap(read.md5, allow);
    if (channel === 'osuApi.leaderboard') {
      return client.leaderboard(read.beatmapId, read.mods, read.limit, allow);
    }
    if (channel === 'osuApi.user') return client.user({ username: read.username }, allow);
    if (channel === 'osuApi.userBest') return client.userBest(read.userId, read.limit, allow);
    if (channel === 'osuApi.pictures' || channel === 'projects.keepPictures') {
      const { urls, withinMs } = request as OsuApiChannels['osuApi.pictures']['request'];
      return Promise.all(urls.map((url) => pictures(url, withinMs)));
    }
    if (channel.startsWith('library.')) return [];
    throw Object.assign(new Error('not here'), { code: 'INTERNAL' });
  };
  return {
    invoke: (async (channel: string, request: never) => {
      try {
        return { ok: true, value: await answer(channel, request) };
      } catch (error) {
        const { code, message } = error as { code: string; message: string };
        return { ok: false, error: { code, message } };
      }
    }) as unknown as OrdBridge['invoke'],
  };
}
