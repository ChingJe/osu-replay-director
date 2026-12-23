/** The application between a page and the server package's made-up website, with its real API client. */

import type { OrdBridge, OsuApiChannels } from '@ord/core';
import type { ClientSetup } from '../packages/server/test/osu-api/fake-website.ts';

export { makeTempRoot, removeTempRoot } from '../packages/server/test/helpers.ts';
export { fixture, setupClient } from '../packages/server/test/osu-api/fake-website.ts';
export type { ClientSetup };

export function bridgeTo({ client }: ClientSetup): Pick<OrdBridge, 'invoke'> {
  const answer = (channel: string, request: never): unknown => {
    const read = request as OsuApiChannels['osuApi.leaderboard']['request'] &
      OsuApiChannels['osuApi.userBest']['request'] &
      OsuApiChannels['osuApi.beatmap']['request'] & { username: string };
    const allow = { allowExpired: read.allowExpired };
    if (channel === 'osuApi.status') return client.status();
    if (channel === 'osuApi.beatmap') return client.beatmap(read.md5, allow);
    if (channel === 'osuApi.leaderboard') {
      return client.leaderboard(read.beatmapId, read.mods, read.limit, allow);
    }
    if (channel === 'osuApi.user') return client.user({ username: read.username }, allow);
    if (channel === 'osuApi.userBest') return client.userBest(read.userId, read.limit, allow);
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
