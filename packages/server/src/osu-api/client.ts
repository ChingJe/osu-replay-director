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
 * - `GET /users/{id}/osu?key=id` and `GET /users/{name}/osu?key=username` → `OsuUser`
 * - `GET /users/{id}/scores/best?mode=osu&limit=<n>` → `OsuScore[]`
 * - `GET /scores/{id}` and `GET /scores/osu/{legacyId}` → `OsuScore` and its beatmap (the
 *   score's compact set has no ranked date: a dated beatmap is completed by the MD5 lookup)
 * - `GET /scores/{id}/download` and `GET /scores/osu/{legacyId}/download` → the `.osr` bytes
 *   (at most one per `OSU_API_DOWNLOAD_INTERVAL_MS`)
 *
 * Pictures are not the API's: their addresses come with the data in its answers, and
 * `PictureStore` (`pictures.ts`) downloads them from the image hosts.
 */

import { OSU_API_DOWNLOAD_INTERVAL_MS, OSU_API_REQUESTS_PER_MINUTE } from '@ord/core';
import type {
  ApiErrorCode,
  ExpiredAllowed,
  OsuApiAnswer,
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
import type { CredentialStore, KeychainInfo } from './credentials.ts';
import {
  JSON_LIMITS,
  OSU_SOURCE,
  httpError,
  isApiNotFound,
  rateLimitedError,
  readJson,
  retryAfter,
} from './http.ts';
import { sendRequest } from '../net/http.ts';
import type { Answer, AnswerLimits, FetchLike } from '../net/http.ts';
import { isStandardScore, mapBeatmap, mapScore, mapUser, unexpectedAnswer } from './mapping.ts';
import { defaultSleep } from './rate-limit.ts';
import type { RateLimiter, ThrottledKind } from './rate-limit.ts';
import { TokenKeeper } from './token.ts';
import type { Contact } from './token.ts';

/**
 * What the IPC handlers use of the API (the `osuApi.*` channels but the link, download and
 * picture ones).
 */
export interface OsuApiService {
  status(): Promise<OsuApiStatus>;
  /** See `osuApi.connect`: tests first, stores only on success. */
  connect(credentials: OsuApiCredentials): Promise<OsuApiStatus>;
  test(): Promise<OsuApiStatus>;
  disconnect(): Promise<OsuApiStatus>;
  beatmap(md5: string, allow?: ExpiredAllowed): Promise<OsuApiAnswer<OsuBeatmap | null>>;
  /** The kept answer of `beatmap`, null without one: nothing is sent. */
  cachedBeatmap(md5: string): Promise<OsuBeatmap | null>;
  leaderboard(
    beatmapId: number,
    mods: readonly string[],
    limit: number,
    allow?: ExpiredAllowed,
  ): Promise<OsuApiAnswer<OsuLeaderboard>>;
  /** The kept answer of `leaderboard` with these arguments, null without one: nothing is sent. */
  cachedLeaderboard(
    beatmapId: number,
    mods: readonly string[],
    limit: number,
  ): Promise<OsuLeaderboard | null>;
  /** By id or by name (`GET /users/{name}/osu?key=username`). */
  user(
    who: { userId: number } | { username: string },
    allow?: ExpiredAllowed,
  ): Promise<OsuApiAnswer<OsuUser>>;
  userBest(
    userId: number,
    limit: number,
    allow?: ExpiredAllowed,
  ): Promise<OsuApiAnswer<OsuScore[]>>;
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
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
}

/** How long the website is waited for where an expired answer will do, ms. */
const EXPIRED_AFTER_MS = 10_000;

const DEFAULT_BASE_URL = 'https://osu.ppy.sh';
/** The API version whose JSON the mapping reads (scores in the "solo score" format). */
const API_VERSION = '20240529';
/** Replay downloads: spaced as the website asks. */
const DOWNLOAD: ThrottledKind = {
  name: 'replayDownload',
  intervalMs: OSU_API_DOWNLOAD_INTERVAL_MS,
};
/** Redirects of an API request followed (within the website only) before giving up. */
const MAX_REDIRECTS = 3;
const REDIRECT_STATUSES: ReadonlySet<number> = new Set([301, 302, 303, 307, 308]);
/**
 * A replay download: at most the library's import limit (no real replay comes near it), and
 * longer to come than an API answer.
 */
const REPLAY_LIMITS: AnswerLimits = {
  maxBytes: 32 * 1024 * 1024,
  tooLarge: 'The replay is larger than 32 MB.',
  timeoutMs: 120_000,
  source: OSU_SOURCE,
};

/** The query of an API request; a list is sent as repeated `name` parameters. */
type Query = Record<string, string | number | readonly string[]>;

function notConfigured(): OrdError {
  return new OrdError('API_NOT_CONFIGURED', 'The osu! API is not set up. Connect it in Settings.');
}

function replayUnavailable(): OrdError {
  return new OrdError('REPLAY_UNAVAILABLE', 'The osu! website keeps no replay of this score.');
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

/** The cache key of a leaderboard: the mods in any order name the same one. */
function leaderboardKey(beatmapId: number, mods: readonly string[], limit: number): string {
  return `${beatmapId}:${[...mods].sort().join(',')}:${limit}`;
}

/** Whether `error` is the website's own answer that it has no such thing. */
function saysNone(error: unknown): boolean {
  return error instanceof OrdError && error.code === 'NOT_FOUND';
}

function errorName(error: unknown): string {
  return error instanceof Error ? error.name : typeof error;
}

/** What the client assumes of a keychain that could not be asked. */
const NO_KEYCHAIN: KeychainInfo = { available: false, name: 'No keychain' };

export class OsuApiClient implements OsuApiService {
  private readonly store: CredentialStore;
  private readonly cache: ApiCache;
  private readonly limiter: RateLimiter;
  private readonly fetch: FetchLike;
  private readonly now: () => number;
  private readonly log: (message: string) => void;
  private readonly baseUrl: string;
  private readonly sleep: (ms: number, signal?: AbortSignal) => Promise<void>;
  private loaded: Promise<void> | null = null;
  private credentials: OsuApiCredentials | null = null;
  /** What to tell when a newer version stored the credentials. */
  private newerFile: OrdError | null = null;
  /** The keychain, asked once with the stored credentials; null until then. */
  private keychain: KeychainInfo | null = null;
  /** Changes whenever the credentials do, so that late answers for old ones are dropped. */
  private generation = 0;
  private contact: Contact | null = null;
  private checkedAt: number | null = null;
  private readonly tokens: TokenKeeper;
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
    this.sleep = options.sleep ?? defaultSleep;
    this.baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, '');
    this.tokens = new TokenKeeper({
      fetch: this.fetch,
      limiter: this.limiter,
      baseUrl: this.baseUrl,
      now: this.now,
      log: this.log,
      check: (response, label) => this.check(response, label),
      requireCredentials: () => this.requireCredentials(),
      generation: () => this.generation,
      contact: () => this.contact,
      record: (contact) => {
        this.checkedAt = this.now();
        this.setContact(contact);
      },
    });
  }

  async status(): Promise<OsuApiStatus> {
    await this.load();
    return this.snapshot();
  }

  async connect(credentials: OsuApiCredentials): Promise<OsuApiStatus> {
    await this.load();
    if (!this.keychain?.available) {
      throw new OrdError(
        'KEYCHAIN_UNAVAILABLE',
        'This system offers no keychain to keep the osu! API secret in.',
      );
    }
    if (this.newerFile !== null) throw this.newerFile;
    const token = await this.tokens.request(credentials);
    await this.store.save(credentials);
    this.generation++;
    this.credentials = { clientId: credentials.clientId, clientSecret: credentials.clientSecret };
    this.tokens.adopt(token);
    this.checkedAt = this.now();
    this.setContact('connected');
    return this.snapshot();
  }

  async test(): Promise<OsuApiStatus> {
    await this.load();
    if (this.credentials === null) return this.snapshot();
    this.tokens.invalidate();
    try {
      await this.tokens.fresh();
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
    this.tokens.forget();
    this.contact = null;
    this.checkedAt = null;
    this.announce();
    return this.snapshot();
  }

  beatmap(md5: string, allow?: ExpiredAllowed): Promise<OsuApiAnswer<OsuBeatmap | null>> {
    const checksum = md5.toLowerCase();
    const load = async () => {
      const response = await this.get('/beatmaps/lookup', { checksum });
      return response === null ? null : mapBeatmap(readJson(response, 'beatmap lookup'));
    };
    return this.orExpired('beatmap', `md5:${checksum}`, load, allow);
  }

  async cachedBeatmap(md5: string): Promise<OsuBeatmap | null> {
    await this.requireCredentials();
    const kept = await this.cache.get<OsuBeatmap | null>('beatmap', `md5:${md5.toLowerCase()}`);
    return kept?.value ?? null;
  }

  async leaderboard(
    beatmapId: number,
    mods: readonly string[],
    limit: number,
    allow?: ExpiredAllowed,
  ): Promise<OsuApiAnswer<OsuLeaderboard>> {
    const filter = [...mods];
    const key = leaderboardKey(beatmapId, filter, limit);
    const load = async (): Promise<OsuLeaderboard> => {
      const path = `/beatmaps/${beatmapId}/scores`;
      const response = await this.get(path, { mode: 'osu', limit, 'mods[]': filter });
      if (response === null) {
        throw new OrdError('NOT_FOUND', 'The osu! website has no such beatmap.');
      }
      const json = readJson(response, path);
      const scores = (json as { scores?: unknown } | null)?.scores;
      if (!Array.isArray(scores)) throw unexpectedAnswer('leaderboard without scores');
      return {
        beatmapId,
        mods: filter,
        scores: scores.filter(isStandardScore).map(mapScore).slice(0, limit),
        fetchedAt: this.now(),
      };
    };
    const answer = await this.orExpired('leaderboard', key, load, allow);
    return { ...answer, value: { ...answer.value, mods: filter } };
  }

  async cachedLeaderboard(
    beatmapId: number,
    mods: readonly string[],
    limit: number,
  ): Promise<OsuLeaderboard | null> {
    await this.requireCredentials();
    const filter = [...mods];
    const kept = await this.cache.get<OsuLeaderboard>(
      'leaderboard',
      leaderboardKey(beatmapId, filter, limit),
    );
    return kept === null ? null : { ...kept.value, mods: filter };
  }

  user(
    who: { userId: number } | { username: string },
    allow?: ExpiredAllowed,
  ): Promise<OsuApiAnswer<OsuUser>> {
    const byId = 'userId' in who;
    const key = byId ? `id:${who.userId}` : `name:${who.username.toLowerCase()}`;
    const load = async () => {
      const name = byId ? String(who.userId) : who.username;
      const path = `/users/${encodeURIComponent(name)}/osu`;
      const response = await this.get(path, { key: byId ? 'id' : 'username' });
      if (response === null)
        throw new OrdError('NOT_FOUND', 'The osu! website has no such player.');
      const user = mapUser(readJson(response, 'user'), this.now());
      if (!byId) await this.cache.set('user', `id:${user.userId}`, user).catch(() => {});
      return user;
    };
    return this.orExpired('user', key, load, allow);
  }

  userBest(
    userId: number,
    limit: number,
    allow?: ExpiredAllowed,
  ): Promise<OsuApiAnswer<OsuScore[]>> {
    const load = async () => {
      const path = `/users/${userId}/scores/best`;
      const response = await this.get(path, { mode: 'osu', limit });
      if (response === null)
        throw new OrdError('NOT_FOUND', 'The osu! website has no such player.');
      const json = readJson(response, path);
      if (!Array.isArray(json)) throw unexpectedAnswer('best scores are not a list');
      return json.filter(isStandardScore).map(mapScore).slice(0, limit);
    };
    return this.orExpired('userBest', `${userId}:${limit}`, load, allow);
  }

  async score(link: ScoreLink): Promise<{ score: OsuScore; beatmap: OsuBeatmap }> {
    const answer = await this.cached('score', `${link.kind}:${link.id}`, async (dontStore) => {
      const path = link.kind === 'score' ? `/scores/${link.id}` : `/scores/osu/${link.id}`;
      const notFound = new OrdError('NOT_FOUND', 'The osu! website has no such osu! score.');
      const response = await this.get(path, {});
      if (response === null) throw notFound;
      const json = readJson(response, 'score');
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
        // (offline, too many requests) is not remembered for the score's whole lifetime.
        try {
          const { value: full } = await this.beatmap(embedded.md5);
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
      return { score, beatmap: mapBeatmap(readJson(beatmapResponse, beatmapPath)) };
    });
    return answer.value;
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
      {
        kind: DOWNLOAD,
        accept: 'application/x-osu-replay, application/octet-stream',
        limits: REPLAY_LIMITS,
      },
    );
    if (response === null) throw replayUnavailable();
    return { score, data: response.body };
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
        this.keychain = await this.store.keychain();
        this.credentials = await this.store.load();
      } catch (error) {
        if (error instanceof OrdError && error.code === 'NEWER_VERSION') this.newerFile = error;
        this.log(`osu! API: the stored credentials could not be read (${errorName(error)}).`);
        this.keychain ??= NO_KEYCHAIN;
        this.credentials = null;
      }
      this.announced = this.statusKey(this.snapshot());
    })();
    return this.loaded;
  }

  private state(): OsuApiState {
    if (this.keychain?.available === false) return 'keychainUnavailable';
    if (this.newerFile !== null) return 'newerFile';
    if (this.credentials === null) return 'notConfigured';
    return this.contact ?? 'connected';
  }

  private snapshot(): OsuApiStatus {
    return {
      state: this.state(),
      clientId: this.credentials?.clientId ?? null,
      requestsLastMinute: this.limiter.sentLastMinute(),
      requestsPerMinute: OSU_API_REQUESTS_PER_MINUTE,
      keychain: this.keychain?.name ?? NO_KEYCHAIN.name,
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

  /**
   * A GET of an API path with the token; null where the website has no such thing. A 401 drops the token and tries once
   * more with a new one; a second refusal fails with API_ERROR and leaves the status alone (only
   * a refused token request marks the credentials refused).
   */
  private async get(
    path: string,
    query: Query,
    options: { kind?: ThrottledKind; accept?: string; limits?: AnswerLimits } = {},
  ): Promise<Answer | null> {
    const label = `GET ${path}`;
    const url = this.apiUrl(path, query);
    for (let attempt = 0; ; attempt++) {
      const token = await this.tokens.current();
      await this.limiter.acquire(options.kind);
      const headers = {
        Accept: options.accept ?? 'application/json',
        Authorization: `Bearer ${token}`,
        'x-api-version': API_VERSION,
      };
      const response = await this.sendWithToken(url, headers, label, options.limits);
      if (response.status === 401) {
        this.tokens.drop(token);
        if (attempt === 0) continue;
        // The website has just granted a token, so the credentials are good: the refusal is this
        // endpoint's, and must not lock every other request out as refused credentials would.
        this.log(`osu! API: ${label} was refused (HTTP 401).`);
        throw httpError(401);
      }
      // A download is no JSON, and neither need its 404 be.
      const isMissing =
        options.accept === undefined ? isApiNotFound(response) : response.status === 404;
      if (isMissing) return null;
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
    limits: AnswerLimits = JSON_LIMITS,
  ): Promise<Answer> {
    let target = url;
    for (let hops = 0; ; hops++) {
      const response = await this.send(
        target,
        { method: 'GET', headers, redirect: 'manual' },
        label,
        limits,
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
    limits: AnswerLimits,
  ): Promise<Answer> {
    let response: Answer;
    try {
      response = await sendRequest(this.fetch, url, init, label, this.log, limits);
    } catch (error) {
      // An answer too large says nothing of whether the website can be reached.
      const unreachable = !(error instanceof OrdError) || error.code === 'API_UNREACHABLE';
      if (unreachable && this.credentials !== null) this.setContact('unreachable');
      throw error;
    }
    if (this.contact === 'unreachable') this.setContact('connected');
    return response;
  }

  /** Fails for anything but a success: a 429 also holds every request as the website asks. */
  private check(response: Answer, label: string): void {
    if (response.status >= 200 && response.status < 300) return;
    if (response.status === 429) {
      const now = this.now();
      const wait = retryAfter(response, now) - now;
      this.limiter.pauseFor(wait);
      this.log(`osu! API: ${label} was refused for too many requests (HTTP 429).`);
      throw rateLimitedError(wait);
    }
    this.log(`osu! API: ${label} failed (HTTP ${response.status}).`);
    throw httpError(response.status);
  }

  /**
   * The cached answer of `key`, else the one `load` fetches (then cached, unless `load` called
   * `dontStore` for an answer that a later request may improve, such as a failed lookup; a cache
   * that cannot be written only costs a request later). API_NOT_CONFIGURED without credentials,
   * cached or not. A question asked again while it is being answered waits for that answer, from
   * the reading of the cache on: one that read the cache before the first answer was written, and
   * looked for it being fetched only after it was, would fetch it again. What the website says
   * it has no more is not kept either.
   */
  private async cached<T>(
    kind: CacheKind,
    key: string,
    load: (dontStore: () => void) => Promise<T>,
  ): Promise<OsuApiAnswer<T>> {
    await this.requireCredentials();
    const id = `${kind}:${key}`;
    const running = this.pending.get(id);
    if (running !== undefined) return running as Promise<OsuApiAnswer<T>>;
    const promise = (async (): Promise<OsuApiAnswer<T>> => {
      const entry = await this.cache.get<T>(kind, key).catch(() => null);
      if (entry !== null) return { value: entry.value, fetchedAt: entry.storedAt, expired: null };
      let store = true;
      let value: T;
      try {
        value = await load(() => {
          store = false;
        });
      } catch (error) {
        if (saysNone(error)) await this.cache.remove(kind, key).catch(() => {});
        throw error;
      }
      const answer = { value, fetchedAt: this.now(), expired: null };
      if (!store) return answer;
      await this.cache.set(kind, key, value).catch((error: unknown) => {
        this.log(`osu! API: an answer could not be cached (${errorName(error)}).`);
      });
      return answer;
    })().finally(() => this.pending.delete(id));
    this.pending.set(id, promise);
    return promise;
  }

  /**
   * {@link cached}, and the expired answer where `allow` takes it and the website gives none, or
   * none yet: what it answers later is kept for the next question. Never in place of the website's
   * own word that it has no such thing, nor without credentials.
   */
  private async orExpired<T>(
    kind: CacheKind,
    key: string,
    load: () => Promise<T>,
    { allowExpired = false }: ExpiredAllowed = {},
  ): Promise<OsuApiAnswer<T>> {
    const asked = this.cached(kind, key, load);
    if (!allowExpired) return asked;
    if (await this.isLate(asked)) {
      const code = this.limiter.isHolding ? 'API_RATE_LIMITED' : 'API_UNREACHABLE';
      const kept = await this.expired<T>(kind, key, code);
      if (kept !== null) return kept;
    }
    try {
      return await asked;
    } catch (error) {
      if (saysNone(error)) throw error;
      const code = error instanceof OrdError ? error.code : 'INTERNAL';
      const kept = await this.expired<T>(kind, key, code);
      if (kept === null) throw error;
      return kept;
    }
  }

  /** Whether `asked` is still open after {@link EXPIRED_AFTER_MS}; its failure is the caller's to see. */
  private async isLate(asked: Promise<unknown>): Promise<boolean> {
    const answered = new AbortController();
    const over = asked.then(
      () => false,
      () => false,
    );
    const late = this.sleep(EXPIRED_AFTER_MS, answered.signal).then(
      () => true,
      () => false,
    );
    const isLate = await Promise.race([over, late]);
    answered.abort();
    return isLate;
  }

  /** The kept answer of `key`, given because the website failed with `code`; null without one. */
  private async expired<T>(
    kind: CacheKind,
    key: string,
    code: ApiErrorCode,
  ): Promise<OsuApiAnswer<T> | null> {
    await this.requireCredentials();
    const kept = await this.cache.kept<T>(kind, key).catch(() => null);
    if (kept === null || kept.value === null) return null;
    this.log(`osu! API: an expired answer is used (${kind}, ${code}).`);
    // It may have been answered just now.
    return { value: kept.value, fetchedAt: kept.storedAt, expired: kept.expired ? code : null };
  }
}
