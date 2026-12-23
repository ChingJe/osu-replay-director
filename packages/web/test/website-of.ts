import type { IpcResult, OrdBridge } from '@ord/core';
import type { Ask } from '../src/playback/online-play.ts';
import { PlayWebsite } from '../src/playback/play-website.ts';

/** The website behind `ask`, connected; what `ask` answers null for failed. */
export function websiteOf(ask: Ask, now?: () => number): PlayWebsite {
  const invoke = async (channel: never, request: never) => {
    if (channel === 'osuApi.status') return { ok: true, value: { state: 'connected' } };
    const value = await ask(channel, request);
    return (
      value === null
        ? { ok: false, error: { code: 'API_UNREACHABLE', message: 'x' } }
        : { ok: true, value }
    ) as IpcResult<never>;
  };
  return new PlayWebsite({ invoke } as unknown as Pick<OrdBridge, 'invoke'>, now);
}
