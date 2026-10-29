/**
 * The osu! API client (osu! API v2, https://osu.ppy.sh/docs/). It asks for tokens with the
 * client-credentials grant (`POST https://osu.ppy.sh/oauth/token`, scope `public`) using the
 * stored credentials, keeps the token in memory only (never on disk, never logged) until a minute
 * before it expires, sends every request through the {@link RateLimiter} and answers from the
 * {@link ApiCache} when it can. API requests send `x-api-version: 20240529` and map the JSON to
 * the application's own types (`OsuBeatmap`, `OsuScore`, `OsuUser`, … in `@ord/core`).
 *
 * Errors are `OrdError`s with the codes of the `osuApi.*` channels: API_NOT_CONFIGURED,
 * API_UNAUTHORIZED (a refused token request: the status becomes `invalidCredentials`),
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
 * - `GET /scores/{id}` and `GET /scores/osu/{legacyId}` → `OsuScore` and its beatmap (the
 *   score's compact set has no ranked date: a dated beatmap is completed by the MD5 lookup)
 * - `GET /scores/{id}/download` and `GET /scores/osu/{legacyId}/download` → the `.osr` bytes
 *   (at most one per `OSU_API_DOWNLOAD_INTERVAL_MS`)
 */

import { OSU_API_DOWNLOAD_INTERVAL_MS, OSU_API_REQUESTS_PER_MINUTE } from '@ord/core';
import type {
  FetchedImage,
  OsuApiState,
  OsuApiCredentials,
  OsuApiStatus,
  OsuBeatmap,
  OsuLeaderboard,
  OsuScore,
  OsuUser,
  ScoreLink,
} from '@ord/core';
import { OrdError } from '../errors.ts';
import type { ApiCache, CacheKind } from './cache.ts';
import type { CredentialStore } from './credentials.ts';
import {
  httpError,
  rateLimitedError,
  readBytes,
  readJson,
  retryAfter,
  sendRequest,
} from './http.ts';
import type { FetchResponse } from './http.ts';
import { isStandardScore, mapBeatmap, mapScore, mapUser, unexpectedAnswer } from './mapping.ts';
import type { RateLimiter, ThrottledKind } from './rate-limit.ts';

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
  /**
   * The replay file of a score (`.osr` bytes), with the score it was downloaded for;
   * REPLAY_UNAVAILABLE when the website has none.
   */
  downloadReplay(link: ScoreLink): Promise<{ score: OsuScore; data: Uint8Array }>;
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
    /** `manual` for requests with the token: a redirect comes back as the 3xx answer. */
    redirect?: 'manual';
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

const DEFAULT_BASE_URL = 'https://osu.ppy.sh';
/** The API version whose JSON the mapping reads (scores in the "solo score" format). */
const API_VERSION = '20240529';
/** A token is replaced this long before it expires. */
const TOKEN_MARGIN_MS = 60_000;
/** Replay downloads: spaced as the website asks. */
const DOWNLOAD: ThrottledKind = {
  name: 'replayDownload',
  intervalMs: OSU_API_DOWNLOAD_INTERVAL_MS,
};
/** Redirects of an API request followed (within the website only) before giving up. */
const MAX_REDIRECTS = 3;
const REDIRECT_STATUSES: ReadonlySet<number> = new Set([301, 302, 303, 307, 308]);
const MAX_AVATAR_BYTES = 2 * 1024 * 1024;
/** As the library's import limit: no real replay comes near it. */
const MAX_REPLAY_BYTES = 32 * 1024 * 1024;
const AVATAR_TYPES: ReadonlySet<string> = new Set([
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
]);

interface Token {
  value: string;
  expiresAt: number;
}

/** What is cached of a player: the profile, and where its picture is (for `avatar`). */
interface CachedUser {
  user: OsuUser;
  avatarUrl: string | null;
}

/** The query of an API request; a list is sent as repeated `name` parameters. */
type Query = Record<string, string | number | readonly string[]>;

/** The outcome of the latest contact with the website, for the status. */
type Contact = Extract<OsuApiState, 'connected' | 'invalidCredentials' | 'unreachable'>;

function unauthorized(): OrdError {
  return new OrdError(
    'API_UNAUTHORIZED',
    'The osu! website refused the client id and secret. Check the OAuth application on the website, then connect again.',
  );
}

function notConfigured(): OrdError {
  return new OrdError('API_NOT_CONFIGURED', 'The osu! API is not set up. Connect it in Settings.');
}

function replayUnavailable(): OrdError {
  return new OrdError('REPLAY_UNAVAILABLE', 'The osu! website keeps no replay of this score.');
}

/** Only pictures from the website itself are fetched. */
function isWebsiteImage(url: string): boolean {
  try {
    const { protocol, hostname } = new URL(url);
    return protocol === 'https:' && (hostname === 'ppy.sh' || hostname.endsWith('.ppy.sh'));
  } catch {
    return false;
  }
}

/** Where a redirect from `from` leads, if that is on the same origin (scheme, host, port). */
function sameOrigin(location: string | null, from: string): string | null {
  if (location === null) return null;
  try {
    const next = new URL(location, from);
    return next.origin === new URL(from).origin ? next.href : null;
  } catch {
    return null;
  }
}

/** States whose sets have a ranked (or loved, qualified) date. */
const DATED_STATUSES: ReadonlySet<string> = new Set(['ranked', 'approved', 'qualified', 'loved']);

/**
 * Whether a beatmap that came with a score should have a ranked date its set left out (the
 * score endpoints send the compact set, which has no `ranked_date` field at all).
 */
function lacksRankedDate(beatmap: OsuBeatmap, beatmapset: unknown): boolean {
  if (!DATED_STATUSES.has(beatmap.status)) return false;
  return typeof beatmapset !== 'object' || beatmapset === null || !('ranked_date' in beatmapset);
}

function errorName(error: unknown): string {
  return error instanceof Error ? error.name : typeof error;
}

export class OsuApiClient implements OsuApiService {
  private readonly store: CredentialStore;
  private readonly cache: ApiCache;
  private readonly limiter: RateLimiter;
  private readonly fetch: FetchLike;
  private readonly now: () => number;
  private readonly log: (message: string) => void;
  private readonly baseUrl: string;
  private loaded: Promise<void> | null = null;
  private credentials: OsuApiCredentials | null = null;
  /** Changes whenever the credentials do, so that late answers for old ones are dropped. */
  private generation = 0;
  private contact: Contact | null = null;
  private checkedAt: number | null = null;
  private token: Token | null = null;
  private tokenRequest: Promise<string> | null = null;
  /** Answers being fetched, by cache key: the same question asked twice is sent once. */
  private readonly pending = new Map<string, Promise<unknown>>();
  /** Replay downloads under way, by score id. */
  private readonly downloads = new Map<number, Promise<{ score: OsuScore; data: Uint8Array }>>();
  private readonly listeners = new Set<(status: OsuApiStatus) => void>();
  /** What the listeners were last told (state, client id, check time). */
  private announced = '';

  constructor(options: OsuApiClientOptions) {
    this.store = options.credentials;
    this.cache = options.cache;
    this.limiter = options.limiter;
    this.fetch = options.fetch;
    this.now = options.now ?? Date.now;
    this.log = options.log ?? (() => {});
    this.baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, '');
  }

  async status(): Promise<OsuApiStatus> {
    await this.load();
    return this.snapshot();
  }

  async connect(credentials: OsuApiCredentials): Promise<OsuApiStatus> {
    await this.load();
    if (!this.store.available) {
      throw new OrdError(
        'KEYCHAIN_UNAVAILABLE',
        'This system offers no keychain to keep the osu! API secret in.',
      );
    }
    const token = await this.requestToken(credentials);
    await this.store.save(credentials);
    this.generation++;
    this.credentials = { clientId: credentials.clientId, clientSecret: credentials.clientSecret };
    this.token = token;
    this.tokenRequest = null;
    this.checkedAt = this.now();
    this.setContact('connected');
    return this.snapshot();
  }

  async test(): Promise<OsuApiStatus> {
    await this.load();
    if (this.credentials === null) return this.snapshot();
    this.token = null;
    try {
      await this.freshToken();
    } catch (error) {
      // The status tells what happened; only other failures are errors of the test itself.
      const code = error instanceof OrdError ? error.code : null;
      if (code !== 'API_UNAUTHORIZED' && code !== 'API_UNREACHABLE') throw error;
    }
    return this.snapshot();
  }

  async disconnect(): Promise<OsuApiStatus> {
    await this.load();
    await this.store.clear();
    this.generation++;
    this.credentials = null;
    this.token = null;
    this.tokenRequest = null;
    this.contact = null;
    this.checkedAt = null;
    this.announce();
    return this.snapshot();
  }

  beatmap(md5: string): Promise<OsuBeatmap | null> {
    const checksum = md5.toLowerCase();
    return this.cached('beatmap', `md5:${checksum}`, async () => {
      const response = await this.get('/beatmaps/lookup', { checksum });
      return response === null ? null : mapBeatmap(await readJson(response, 'beatmap lookup'));
    });
  }

  async leaderboard(
    beatmapId: number,
    mods: readonly string[],
    limit: number,
  ): Promise<OsuLeaderboard> {
    const filter = [...mods];
    const key = `${beatmapId}:${[...filter].sort().join(',')}:${limit}`;
    const board = await this.cached('leaderboard', key, async (): Promise<OsuLeaderboard> => {
      const path = `/beatmaps/${beatmapId}/scores`;
      const response = await this.get(path, { mode: 'osu', limit, 'mods[]': filter });
      if (response === null) {
        throw new OrdError('NOT_FOUND', 'The osu! website has no such beatmap.');
      }
      const json = await readJson(response, path);
      const scores = (json as { scores?: unknown } | null)?.scores;
      if (!Array.isArray(scores)) throw unexpectedAnswer('leaderboard without scores');
      return {
        beatmapId,
        mods: filter,
        scores: scores.filter(isStandardScore).map(mapScore).slice(0, limit),
        fetchedAt: this.now(),
      };
    });
    return { ...board, mods: filter };
  }

  async user(who: { userId: number } | { username: string }): Promise<OsuUser> {
    return (await this.userWithAvatar(who)).user;
  }

  userBest(userId: number, limit: number): Promise<OsuScore[]> {
    return this.cached('userBest', `${userId}:${limit}`, async () => {
      const path = `/users/${userId}/scores/best`;
      const response = await this.get(path, { mode: 'osu', limit });
      if (response === null)
        throw new OrdError('NOT_FOUND', 'The osu! website has no such player.');
      const json = await readJson(response, path);
      if (!Array.isArray(json)) throw unexpectedAnswer('best scores are not a list');
      return json.filter(isStandardScore).map(mapScore).slice(0, limit);
    });
  }

  avatar(userId: number): Promise<FetchedImage | null> {
    return this.cached('avatar', String(userId), async (): Promise<FetchedImage | null> => {
      const { avatarUrl } = await this.userWithAvatar({ userId });
      if (avatarUrl === null) return null;
      if (!isWebsiteImage(avatarUrl)) {
        this.log('osu! API: a profile picture outside the osu! website was not fetched.');
        return null;
      }
      // Counted in the limit like any request, but the pictures come from another host: what it
      // answers says nothing of the API, so neither the status nor the limiter's pause changes.
      const label = 'GET profile picture';
      await this.limiter.acquire();
      const response = await sendRequest(
        this.fetch,
        avatarUrl,
        { method: 'GET', headers: { Accept: 'image/*' } },
        label,
        this.log,
      );
      if (response.status === 404) return null;
      if (response.status < 200 || response.status >= 300) {
        this.log(`osu! API: ${label} failed (HTTP ${response.status}).`);
        throw response.status === 429
          ? rateLimitedError(retryAfter(response, this.now()) - this.now())
          : httpError(response.status);
      }
      const mime = (response.headers.get('content-type') ?? '').split(';')[0]?.trim() ?? '';
      if (!AVATAR_TYPES.has(mime.toLowerCase())) throw unexpectedAnswer(`picture of type ${mime}`);
      const data = await readBytes(
        response,
        MAX_AVATAR_BYTES,
        'The profile picture is larger than 2 MB.',
      );
      return { mime: mime.toLowerCase(), data };
    });
  }

  score(link: ScoreLink): Promise<{ score: OsuScore; beatmap: OsuBeatmap }> {
    return this.cached('score', `${link.kind}:${link.id}`, async (dontStore) => {
      const path = link.kind === 'score' ? `/scores/${link.id}` : `/scores/osu/${link.id}`;
      const notFound = new OrdError('NOT_FOUND', 'The osu! website has no such osu! score.');
      const response = await this.get(path, {});
      if (response === null) throw notFound;
      const json = await readJson(response, 'score');
      if (!isStandardScore(json)) throw notFound;
      const score = mapScore(json);
      const { beatmap, beatmapset } = json as { beatmap?: unknown; beatmapset?: unknown };
      let embedded: OsuBeatmap | null = null;
      try {
        embedded = beatmap === undefined ? null : mapBeatmap(beatmap, beatmapset);
      } catch {
        // Not all of it came with the score: asked for on its own below.
      }
      if (embedded !== null && embedded.md5 !== null) {
        const set = beatmapset ?? (beatmap as { beatmapset?: unknown }).beatmapset;
        if (!lacksRankedDate(embedded, set)) return { score, beatmap: embedded };
        // The set that comes with a score is the website's compact one, without `ranked_date`.
        // The lookup by MD5 has it, and shares its cache with `beatmap()`, which the scenes and
        // the leaderboard ask for anyway. Without it, the score still shows; a lookup that failed
        // for now (offline, too many requests) is not remembered for the score's whole lifetime.
        try {
          const full = await this.beatmap(embedded.md5);
          return { score, beatmap: full ?? embedded };
        } catch (error) {
          const code = error instanceof OrdError ? error.code : errorName(error);
          this.log(`osu! API: the beatmap of a score could not be looked up (${code}).`);
          dontStore();
          return { score, beatmap: embedded };
        }
      }
      const beatmapPath = `/beatmaps/${score.beatmapId}`;
      const beatmapResponse = await this.get(beatmapPath, {});
      if (beatmapResponse === null) {
        throw new OrdError('NOT_FOUND', 'The beatmap of this score is not on the osu! website.');
      }
      return { score, beatmap: mapBeatmap(await readJson(beatmapResponse, beatmapPath)) };
    });
  }

  async downloadReplay(link: ScoreLink): Promise<{ score: OsuScore; data: Uint8Array }> {
    const { score } = await this.score(link);
    if (!score.hasReplay) throw replayUnavailable();
    // Downloads are the most limited requests: asking twice (a double click, the same score by
    // both its ids) waits for the one under way.
    const running = this.downloads.get(score.scoreId);
    if (running !== undefined) return running;
    const download = this.fetchReplay(score).finally(() => {
      this.downloads.delete(score.scoreId);
    });
    this.downloads.set(score.scoreId, download);
    return download;
  }

  private async fetchReplay(score: OsuScore): Promise<{ score: OsuScore; data: Uint8Array }> {
    const response = await this.get(
      `/scores/${score.scoreId}/download`,
      {},
      { kind: DOWNLOAD, accept: 'application/x-osu-replay, application/octet-stream' },
    );
    if (response === null) throw replayUnavailable();
    const data = await readBytes(response, MAX_REPLAY_BYTES, 'The replay is larger than 32 MB.');
    return { score, data: new Uint8Array(data) };
  }

  onStatus(listener: (status: OsuApiStatus) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Reads the stored credentials, once. */
  private load(): Promise<void> {
    this.loaded ??= (async () => {
      try {
        this.credentials = await this.store.load();
      } catch (error) {
        this.log(`osu! API: the stored credentials could not be read (${errorName(error)}).`);
        this.credentials = null;
      }
      this.announced = this.statusKey(this.snapshot());
    })();
    return this.loaded;
  }

  private state(): OsuApiState {
    if (!this.store.available) return 'keychainUnavailable';
    if (this.credentials === null) return 'notConfigured';
    return this.contact ?? 'connected';
  }

  private snapshot(): OsuApiStatus {
    return {
      state: this.state(),
      clientId: this.credentials?.clientId ?? null,
      requestsLastMinute: this.limiter.sentLastMinute(),
      requestsPerMinute: OSU_API_REQUESTS_PER_MINUTE,
      keychain: this.store.keychainName,
      checkedAt: this.checkedAt,
    };
  }

  private statusKey(status: OsuApiStatus): string {
    return `${status.state}|${status.clientId}|${status.checkedAt}`;
  }

  /** Tells the listeners about a new state (the request count alone is no change). */
  private announce(): void {
    const status = this.snapshot();
    const key = this.statusKey(status);
    if (key === this.announced) return;
    this.announced = key;
    for (const listener of this.listeners) {
      try {
        listener(status);
      } catch (error) {
        this.log(`osu! API: a status listener failed (${errorName(error)}).`);
      }
    }
  }

  private setContact(contact: Contact): void {
    this.contact = contact;
    this.announce();
  }

  /** The stored credentials; API_NOT_CONFIGURED without them. */
  private async requireCredentials(): Promise<OsuApiCredentials> {
    await this.load();
    if (this.credentials === null) throw notConfigured();
    return this.credentials;
  }

  /** Asks the website for a token with `credentials` (the client-credentials grant). */
  private async requestToken(credentials: OsuApiCredentials): Promise<Token> {
    const label = 'POST /oauth/token';
    await this.limiter.acquire();
    const response = await sendRequest(
      this.fetch,
      `${this.baseUrl}/oauth/token`,
      {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          client_id: credentials.clientId,
          client_secret: credentials.clientSecret,
          grant_type: 'client_credentials',
          scope: 'public',
        }),
      },
      label,
      this.log,
    );
    if (response.status === 400 || response.status === 401) {
      this.log(`osu! API: the website refused the client credentials (HTTP ${response.status}).`);
      throw unauthorized();
    }
    this.check(response, label);
    const json = await readJson(response, label);
    const { access_token: value, expires_in: expiresIn } = (json ?? {}) as Record<string, unknown>;
    if (typeof value !== 'string' || value.length === 0) throw unexpectedAnswer('token');
    if (typeof expiresIn !== 'number' || !(expiresIn > 0)) throw unexpectedAnswer('expires_in');
    return { value, expiresAt: this.now() + expiresIn * 1000 };
  }

  /** The token kept for the stored credentials, or a new one. */
  private async currentToken(): Promise<string> {
    await this.requireCredentials();
    if (this.token !== null && this.token.expiresAt - TOKEN_MARGIN_MS > this.now()) {
      return this.token.value;
    }
    // Refused credentials stay refused: asking again would only spend requests.
    if (this.contact === 'invalidCredentials') throw unauthorized();
    return this.freshToken();
  }

  /** Asks for a new token with the stored credentials (one request for all who wait). */
  private freshToken(): Promise<string> {
    if (this.tokenRequest !== null) return this.tokenRequest;
    const request = this.askToken().finally(() => {
      if (this.tokenRequest === request) this.tokenRequest = null;
    });
    this.tokenRequest = request;
    return request;
  }

  private async askToken(): Promise<string> {
    const credentials = await this.requireCredentials();
    const generation = this.generation;
    const current = () => generation === this.generation;
    try {
      const token = await this.requestToken(credentials);
      if (current()) {
        this.token = token;
        this.checkedAt = this.now();
        this.setContact('connected');
      }
      return token.value;
    } catch (error) {
      if (current() && error instanceof OrdError) {
        if (error.code === 'API_UNAUTHORIZED') {
          this.token = null;
          this.checkedAt = this.now();
          this.setContact('invalidCredentials');
        } else if (error.code === 'API_UNREACHABLE') {
          this.checkedAt = this.now();
          this.setContact('unreachable');
        }
      }
      throw error;
    }
  }

  /**
   * A GET of an API path with the token; null for a 404. A 401 drops the token and tries once
   * more with a new one; a second refusal fails with API_ERROR and leaves the status alone (only
   * a refused token request marks the credentials refused).
   */
  private async get(
    path: string,
    query: Query,
    options: { kind?: ThrottledKind; accept?: string } = {},
  ): Promise<FetchResponse | null> {
    const label = `GET ${path}`;
    const url = this.apiUrl(path, query);
    for (let attempt = 0; ; attempt++) {
      const token = await this.currentToken();
      await this.limiter.acquire(options.kind);
      const headers = {
        Accept: options.accept ?? 'application/json',
        Authorization: `Bearer ${token}`,
        'x-api-version': API_VERSION,
      };
      const response = await this.sendWithToken(url, headers, label);
      if (response.status === 401) {
        if (this.token?.value === token) this.token = null;
        if (attempt === 0) continue;
        // The website has just granted a token, so the credentials are good: the refusal is this
        // endpoint's, and must not lock every other request out as refused credentials would.
        this.log(`osu! API: ${label} was refused (HTTP 401).`);
        throw httpError(401);
      }
      if (response.status === 404) return null;
      this.check(response, label);
      return response;
    }
  }

  /**
   * Sends a request that carries the token, following redirects by hand: only within the
   * website's own origin, so that the token never goes to another host (`fetch` would send the
   * header along to wherever the website pointed). A redirect elsewhere fails with API_ERROR.
   */
  private async sendWithToken(
    url: string,
    headers: Record<string, string>,
    label: string,
  ): Promise<FetchResponse> {
    let target = url;
    for (let hops = 0; ; hops++) {
      const response = await this.send(
        target,
        { method: 'GET', headers, redirect: 'manual' },
        label,
      );
      if (!REDIRECT_STATUSES.has(response.status)) return response;
      const next = sameOrigin(response.headers.get('location'), target);
      if (next === null || hops === MAX_REDIRECTS) {
        this.log(`osu! API: ${label} was redirected away (HTTP ${response.status}); not followed.`);
        throw httpError(response.status);
      }
      target = next;
      // Each hop is a request of its own.
      await this.limiter.acquire();
    }
  }

  private apiUrl(path: string, query: Query): string {
    const params = new URLSearchParams();
    for (const [name, value] of Object.entries(query)) {
      if (typeof value === 'string' || typeof value === 'number')
        params.append(name, String(value));
      else for (const item of value) params.append(name, item);
    }
    const search = params.toString();
    return `${this.baseUrl}/api/v2${path}${search === '' ? '' : `?${search}`}`;
  }

  /** Sends a request, noting whether the website could be reached. */
  private async send(
    url: string,
    init: Omit<Parameters<FetchLike>[1], 'signal'>,
    label: string,
  ): Promise<FetchResponse> {
    let response: FetchResponse;
    try {
      response = await sendRequest(this.fetch, url, init, label, this.log);
    } catch (error) {
      if (this.credentials !== null) this.setContact('unreachable');
      throw error;
    }
    if (this.contact === 'unreachable') this.setContact('connected');
    return response;
  }

  /** Fails for anything but a success: a 429 also holds every request as the website asks. */
  private check(response: FetchResponse, label: string): void {
    if (response.status >= 200 && response.status < 300) return;
    if (response.status === 429) {
      const now = this.now();
      const until = retryAfter(response, now);
      this.limiter.pauseUntil(until);
      this.log(`osu! API: ${label} was refused for too many requests (HTTP 429).`);
      throw rateLimitedError(until - now);
    }
    this.log(`osu! API: ${label} failed (HTTP ${response.status}).`);
    throw httpError(response.status);
  }

  /**
   * The cached answer of `key`, else the one `load` fetches (then cached, unless `load` called
   * `dontStore` for an answer that is only good for now; a cache that cannot be written only
   * costs a request later). API_NOT_CONFIGURED without credentials, cached or not.
   */
  private async cached<T>(
    kind: CacheKind,
    key: string,
    load: (dontStore: () => void) => Promise<T>,
  ): Promise<T> {
    await this.requireCredentials();
    const entry = await this.cache.get<T>(kind, key).catch(() => null);
    if (entry !== null) return entry.value;
    const id = `${kind}:${key}`;
    const running = this.pending.get(id);
    if (running !== undefined) return running as Promise<T>;
    const promise = (async () => {
      let store = true;
      const value = await load(() => {
        store = false;
      });
      if (!store) return value;
      await this.cache.set(kind, key, value).catch((error: unknown) => {
        this.log(`osu! API: an answer could not be cached (${errorName(error)}).`);
      });
      return value;
    })().finally(() => this.pending.delete(id));
    this.pending.set(id, promise);
    return promise;
  }

  private userWithAvatar(who: { userId: number } | { username: string }): Promise<CachedUser> {
    const byId = 'userId' in who;
    const key = byId ? `id:${who.userId}` : `name:${who.username.toLowerCase()}`;
    return this.cached('user', key, async () => {
      const name = byId ? String(who.userId) : who.username;
      const path = `/users/${encodeURIComponent(name)}/osu`;
      const response = await this.get(path, { key: byId ? 'id' : 'username' });
      if (response === null)
        throw new OrdError('NOT_FOUND', 'The osu! website has no such player.');
      const result = mapUser(await readJson(response, 'user'), this.now());
      if (!byId) {
        await this.cache.set('user', `id:${result.user.userId}`, result).catch(() => {});
      }
      return result;
    });
  }
}
