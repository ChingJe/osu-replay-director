/**
 * The access token of the osu! API client: asked for with the client-credentials grant, kept in
 * memory only (never on disk, never logged) until a minute before it expires, and asked for once
 * for everyone who waits. The client owns the credentials and the status; this reports what
 * became of each request for the token through {@link TokenKeeperOptions.record}.
 */

import type { OsuApiCredentials, OsuApiState } from '@ord/core';
import { OrdError } from '../errors.ts';
import { JSON_LIMITS, readJson } from './http.ts';
import { sendRequest } from '../net/http.ts';
import type { Answer, FetchLike } from '../net/http.ts';
import { unexpectedAnswer } from './mapping.ts';
import type { RateLimiter } from './rate-limit.ts';

/** The outcome of the latest contact with the website, for the status. */
export type Contact = Extract<OsuApiState, 'connected' | 'invalidCredentials' | 'unreachable'>;

/** A token is replaced this long before it expires. */
const TOKEN_MARGIN_MS = 60_000;

interface Token {
  value: string;
  expiresAt: number;
}

/** The error of credentials the website refused. */
export function unauthorized(): OrdError {
  return new OrdError(
    'API_UNAUTHORIZED',
    'The osu! website refused the client id and secret. Check the OAuth application on the website, then connect again.',
  );
}

export interface TokenKeeperOptions {
  fetch: FetchLike;
  limiter: RateLimiter;
  /** `https://osu.ppy.sh`, without a trailing slash. */
  baseUrl: string;
  now(): number;
  /** Logs problems; never given secrets, tokens or full URLs with queries. */
  log(message: string): void;
  /** Fails for anything but a success (see the client). */
  check(response: Answer, label: string): void;
  /** The stored credentials; API_NOT_CONFIGURED without them. */
  requireCredentials(): Promise<OsuApiCredentials>;
  /** Changes whenever the credentials do, so that late answers for old ones are dropped. */
  generation(): number;
  /** The latest contact with the website. */
  contact(): Contact | null;
  /** Notes the time of a request for a token and what it showed of the website. */
  record(contact: Contact): void;
}

export class TokenKeeper {
  readonly #options: TokenKeeperOptions;
  #token: Token | null = null;
  #request: Promise<string> | null = null;

  constructor(options: TokenKeeperOptions) {
    this.#options = options;
  }

  /** Keeps `token`, which a request for the new credentials in `connect` has just brought. */
  adopt(token: Token): void {
    this.#token = token;
    this.#request = null;
  }

  /** Forgets the token and any request for one (the credentials are gone). */
  forget(): void {
    this.#token = null;
    this.#request = null;
  }

  /** Forgets the token, so that the next question asks for a new one. */
  invalidate(): void {
    this.#token = null;
  }

  /** Forgets the token `value` if it is the one kept (the website refused it). */
  drop(value: string): void {
    if (this.#token?.value === value) this.#token = null;
  }

  /** Asks the website for a token with `credentials` (the client-credentials grant). */
  async request(credentials: OsuApiCredentials): Promise<Token> {
    const { baseUrl, limiter, fetch, log, now, check } = this.#options;
    const label = 'POST /oauth/token';
    await limiter.acquire();
    const response = await sendRequest(
      fetch,
      `${baseUrl}/oauth/token`,
      {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        // The body holds the client secret: a 307 or 308 must not make fetch send it elsewhere.
        redirect: 'manual',
        body: JSON.stringify({
          client_id: credentials.clientId,
          client_secret: credentials.clientSecret,
          grant_type: 'client_credentials',
          scope: 'public',
        }),
      },
      label,
      log,
      JSON_LIMITS,
    );
    if (response.status === 400 || response.status === 401) {
      log(`osu! API: the website refused the client credentials (HTTP ${response.status}).`);
      throw unauthorized();
    }
    check(response, label);
    const json = readJson(response, label);
    const { access_token: value, expires_in: expiresIn } = (json ?? {}) as Record<string, unknown>;
    if (typeof value !== 'string' || value.length === 0) throw unexpectedAnswer('token');
    if (typeof expiresIn !== 'number' || !(expiresIn > 0)) throw unexpectedAnswer('expires_in');
    return { value, expiresAt: now() + expiresIn * 1000 };
  }

  /** The token kept for the stored credentials, or a new one. */
  async current(): Promise<string> {
    await this.#options.requireCredentials();
    if (this.#token !== null && this.#token.expiresAt - TOKEN_MARGIN_MS > this.#options.now()) {
      return this.#token.value;
    }
    // Refused credentials stay refused: asking again would only spend requests.
    if (this.#options.contact() === 'invalidCredentials') throw unauthorized();
    return this.fresh();
  }

  /** Asks for a new token with the stored credentials (one request for all who wait). */
  fresh(): Promise<string> {
    if (this.#request !== null) return this.#request;
    const request = this.#ask().finally(() => {
      if (this.#request === request) this.#request = null;
    });
    this.#request = request;
    return request;
  }

  async #ask(): Promise<string> {
    const { generation, record } = this.#options;
    const credentials = await this.#options.requireCredentials();
    const started = generation();
    const current = () => started === generation();
    try {
      const token = await this.request(credentials);
      if (current()) {
        this.#token = token;
        record('connected');
      }
      return token.value;
    } catch (error) {
      if (current() && error instanceof OrdError) {
        if (error.code === 'API_UNAUTHORIZED') {
          this.#token = null;
          record('invalidCredentials');
        } else if (error.code === 'API_UNREACHABLE') {
          record('unreachable');
        }
      }
      throw error;
    }
  }
}
