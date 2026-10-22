/**
 * The osu! API client (osu! API v2, https://osu.ppy.sh/docs/). It asks for tokens with the
 * client-credentials grant (`POST https://osu.ppy.sh/oauth/token`, scope `public`) using the
 * stored credentials, keeps the token in memory only (never on disk, never logged) until a minute
 * before it expires, sends every request through the {@link RateLimiter} and answers from the
 * {@link ApiCache} when it can. API requests send `x-api-version: 20240529` and map the JSON to
 * the application's own types (`OsuBeatmap`, `OsuScore`, `OsuUser`, … in `@ord/core`).
 *
 * Errors are `OrdError`s with the codes of the `osuApi.*` channels: API_NOT_CONFIGURED,
 * API_UNAUTHORIZED (a 401 or a refused token: the status becomes `invalidCredentials`),
 * API_UNREACHABLE (network errors and timeouts: 20 s per request), API_RATE_LIMITED, API_ERROR
 * (other HTTP errors), NOT_FOUND (404), REPLAY_UNAVAILABLE. Messages never contain the secret,
 * the token or the URL's query.
 *
 * Endpoints:
 * - `GET /beatmaps/lookup?checksum=<md5>` → `OsuBeatmap` (404 → null)
 * - `GET /beatmaps/{id}/scores?mode=osu&limit=<n>[&mods[]=HD…]` → `OsuLeaderboard`
 * - `GET /users/{id}/osu?key=id` and `GET /users/{name}/osu?key=username` → `OsuUser`; its
 *   `avatar_url` → `FetchedImage`
 * - `GET /users/{id}/scores/best?mode=osu&limit=<n>` → `OsuScore[]`
 * - `GET /scores/{id}` and `GET /scores/osu/{legacyId}` → `OsuScore` and its beatmap
 * - `GET /scores/{id}/download` and `GET /scores/osu/{legacyId}/download` → the `.osr` bytes
 *   (at most one per `OSU_API_DOWNLOAD_INTERVAL_MS`)
 */

import type {
  FetchedImage,
  OsuApiCredentials,
  OsuApiStatus,
  OsuBeatmap,
  OsuLeaderboard,
  OsuScore,
  OsuUser,
  ScoreLink,
} from '@ord/core';
import type { ApiCache } from './cache.ts';
import type { CredentialStore } from './credentials.ts';
import type { RateLimiter } from './rate-limit.ts';

/** What the IPC handlers use of the API (the `osuApi.*` channels but the link and download ones). */
export interface OsuApiService {
  status(): Promise<OsuApiStatus>;
  /** See `osuApi.connect`: tests first, stores only on success. */
  connect(credentials: OsuApiCredentials): Promise<OsuApiStatus>;
  test(): Promise<OsuApiStatus>;
  disconnect(): Promise<OsuApiStatus>;
  beatmap(md5: string): Promise<OsuBeatmap | null>;
  leaderboard(beatmapId: number, mods: readonly string[], limit: number): Promise<OsuLeaderboard>;
  /** By id or by name (`GET /users/{name}/osu?key=username`). */
  user(who: { userId: number } | { username: string }): Promise<OsuUser>;
  userBest(userId: number, limit: number): Promise<OsuScore[]>;
  avatar(userId: number): Promise<FetchedImage | null>;
  /** The score a link names, with its beatmap. */
  score(link: ScoreLink): Promise<{ score: OsuScore; beatmap: OsuBeatmap }>;
  /** The replay file of a score (`.osr` bytes); REPLAY_UNAVAILABLE when the website has none. */
  downloadReplay(link: ScoreLink): Promise<Uint8Array>;
  /** Called with the new status whenever it changes (`osuApi.changed`). */
  onStatus(listener: (status: OsuApiStatus) => void): () => void;
}

/** The parts of `fetch` the client uses, so that tests can answer from recorded responses. */
export type FetchLike = (
  url: string,
  init: {
    method: 'GET' | 'POST';
    headers: Record<string, string>;
    body?: string;
    signal: AbortSignal;
  },
) => Promise<{
  status: number;
  headers: { get(name: string): string | null };
  json(): Promise<unknown>;
  arrayBuffer(): Promise<ArrayBuffer>;
}>;

export interface OsuApiClientOptions {
  credentials: CredentialStore;
  cache: ApiCache;
  limiter: RateLimiter;
  fetch: FetchLike;
  now?: () => number;
  /** Logs problems; never given secrets, tokens or full URLs with queries. */
  log?: (message: string) => void;
  /** `https://osu.ppy.sh`; tests point it elsewhere. */
  baseUrl?: string;
}

export class OsuApiClient implements OsuApiService {
  constructor(options: OsuApiClientOptions) {
    void options;
  }

  status(): Promise<OsuApiStatus> {
    return notImplemented();
  }

  connect(credentials: OsuApiCredentials): Promise<OsuApiStatus> {
    void credentials;
    return notImplemented();
  }

  test(): Promise<OsuApiStatus> {
    return notImplemented();
  }

  disconnect(): Promise<OsuApiStatus> {
    return notImplemented();
  }

  beatmap(md5: string): Promise<OsuBeatmap | null> {
    void md5;
    return notImplemented();
  }

  leaderboard(beatmapId: number, mods: readonly string[], limit: number): Promise<OsuLeaderboard> {
    void beatmapId;
    void mods;
    void limit;
    return notImplemented();
  }

  user(who: { userId: number } | { username: string }): Promise<OsuUser> {
    void who;
    return notImplemented();
  }

  userBest(userId: number, limit: number): Promise<OsuScore[]> {
    void userId;
    void limit;
    return notImplemented();
  }

  avatar(userId: number): Promise<FetchedImage | null> {
    void userId;
    return notImplemented();
  }

  score(link: ScoreLink): Promise<{ score: OsuScore; beatmap: OsuBeatmap }> {
    void link;
    return notImplemented();
  }

  downloadReplay(link: ScoreLink): Promise<Uint8Array> {
    void link;
    return notImplemented();
  }

  onStatus(listener: (status: OsuApiStatus) => void): () => void {
    void listener;
    throw new Error('not implemented');
  }
}

function notImplemented<T>(): Promise<T> {
  return Promise.reject(new Error('not implemented'));
}
