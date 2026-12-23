/**
 * A stand-in for the osu! website in tests: answers from the made-up fixtures in
 * `../fixtures/osu-api/`, records every request, and never touches the network.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { OsuApiCredentials } from '@ord/core';
import { ApiCache } from '../../src/osu-api/cache.ts';
import { OsuApiClient } from '../../src/osu-api/client.ts';
import type { FetchLike } from '../../src/net/http.ts';
import type { CredentialStore, KeychainInfo } from '../../src/osu-api/credentials.ts';
import { RateLimiter } from '../../src/osu-api/rate-limit.ts';
import { FakeClock } from './fake-clock.ts';

const FIXTURES = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  'fixtures',
  'osu-api',
);

/** A fixture's JSON, parsed afresh (tests may change it). */
export function fixture(name: string): Record<string, unknown> {
  return JSON.parse(readFileSync(path.join(FIXTURES, `${name}.json`), 'utf-8'));
}

export const BASE_URL = 'https://osu.test';
export const CLIENT_ID = 31_337;
export const SECRET = 'fixture-secret-Zq81mXv0Pw3nB6tY2kR9sL4dH7gF5jC1aE8u';
export const TOKEN = 'fixture-token-Xy7Wv6Ut5Sr4Qp3On2Ml1Kj0';

export interface Answer {
  status?: number;
  json?: unknown;
  bytes?: Uint8Array;
  /** The body as it comes, in place of `json` or `bytes` (one that stalls, one that is endless). */
  stream?: ReadableStream<Uint8Array>;
  headers?: Record<string, string>;
}

export type Route = (url: URL, init: Parameters<FetchLike>[1]) => Answer | Promise<Answer>;

export interface Sent {
  method: string;
  url: URL;
  headers: Record<string, string>;
  body: string | undefined;
}

export class FakeWebsite {
  readonly sent: Sent[] = [];
  readonly routes = new Map<string, Route>();
  /** Thrown instead of answering (a network error) while set. */
  offline: Error | null = null;
  tokens = 0;

  constructor() {
    this.routes.set('POST /oauth/token', (_url, init) => {
      const body = JSON.parse(init.body ?? '{}');
      if (body.client_id !== CLIENT_ID || body.client_secret !== SECRET) {
        return { status: 401, json: { error: 'invalid_client' } };
      }
      this.tokens++;
      return { json: { ...fixture('token'), access_token: `${TOKEN}-${this.tokens}` } };
    });
  }

  /** Answers `METHOD /path` (the path after `/api/v2` for API requests). */
  on(route: string, answer: Answer | Route): void {
    this.routes.set(route, typeof answer === 'function' ? answer : () => answer);
  }

  /** The API requests sent (not the token requests), as `METHOD /path?query`. */
  apiRequests(): string[] {
    return this.sent
      .filter((request) => request.url.pathname !== '/oauth/token')
      .map((request) => {
        const pathname = request.url.pathname.replace(/^\/api\/v2/, '');
        return `${request.method} ${pathname}${request.url.search}`;
      });
  }

  readonly fetch: FetchLike = async (url, init) => {
    const parsed = new URL(url);
    this.sent.push({ method: init.method, url: parsed, headers: init.headers, body: init.body });
    if (this.offline) throw this.offline;
    const pathname = parsed.pathname.replace(/^\/api\/v2/, '');
    const route =
      this.routes.get(`${init.method} ${pathname}`) ??
      this.routes.get(`${init.method} ${parsed.href}`);
    const answer: Answer = route
      ? await route(parsed, init)
      : { status: 404, json: { error: null } };
    const headers = new Map(
      Object.entries(answer.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v]),
    );
    if (answer.json !== undefined && !headers.has('content-type')) {
      headers.set('content-type', 'application/json');
    }
    return {
      status: answer.status ?? 200,
      headers: { get: (name) => headers.get(name.toLowerCase()) ?? null },
      body: answer.stream ?? bodyOf(answer),
    };
  };
}

/** A body of `answer`'s bytes or JSON (none without either), in two chunks. */
function bodyOf(answer: Answer): ReadableStream<Uint8Array> {
  const bytes =
    answer.bytes ??
    (answer.json === undefined
      ? new Uint8Array(0)
      : new TextEncoder().encode(JSON.stringify(answer.json)));
  const half = Math.floor(bytes.length / 2);
  return new ReadableStream({
    start(controller) {
      controller.enqueue(bytes.slice(0, half));
      controller.enqueue(bytes.slice(half));
      controller.close();
    },
  });
}

/** Credentials kept in memory. */
export class MemoryCredentialStore implements CredentialStore {
  private readonly info: KeychainInfo;
  stored: OsuApiCredentials | null;

  constructor(stored: OsuApiCredentials | null = null, available = true) {
    this.stored = stored;
    this.info = { available, name: available ? 'Test Keychain' : 'No keychain' };
  }

  async keychain(): Promise<KeychainInfo> {
    return this.info;
  }

  async load(): Promise<OsuApiCredentials | null> {
    return this.stored && { ...this.stored };
  }

  async save(credentials: OsuApiCredentials): Promise<void> {
    this.stored = { ...credentials };
  }

  async clear(): Promise<void> {
    this.stored = null;
  }
}

export interface ClientSetup {
  client: OsuApiClient;
  website: FakeWebsite;
  clock: FakeClock;
  store: MemoryCredentialStore;
  limiter: RateLimiter;
  cache: ApiCache;
  logs: string[];
}

/** A client of the fake website, connected unless `stored` is null. */
export function setupClient(
  cacheFolder: string,
  options: {
    stored?: OsuApiCredentials | null;
    available?: boolean;
    cache?: (now: () => number) => ApiCache;
    clock?: FakeClock;
  } = {},
): ClientSetup {
  const clock = options.clock ?? new FakeClock();
  const website = new FakeWebsite();
  const stored =
    options.stored === undefined ? { clientId: CLIENT_ID, clientSecret: SECRET } : options.stored;
  const store = new MemoryCredentialStore(stored, options.available ?? true);
  const limiter = new RateLimiter({
    perMinute: 30,
    maxWaitMs: 60_000,
    now: clock.now,
    sleep: clock.sleep,
  });
  const cache = options.cache?.(clock.now) ?? new ApiCache({ folder: cacheFolder, now: clock.now });
  const logs: string[] = [];
  const client = new OsuApiClient({
    credentials: store,
    cache,
    limiter,
    fetch: website.fetch,
    now: clock.now,
    sleep: clock.sleep,
    log: (message) => logs.push(message),
    baseUrl: BASE_URL,
  });
  return { client, website, clock, store, limiter, cache, logs };
}
