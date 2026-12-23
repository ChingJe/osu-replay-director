/**
 * The osu! website's side of an HTTP exchange (the exchange itself is `net/http.ts`): the limits
 * of its answers, the error of a 429 and of other statuses, and reading its JSON. Nothing here
 * sees or logs a query string, a secret or a token.
 */

import { OrdError } from '../errors.ts';
import type { Answer, AnswerLimits, AnswerSource } from '../net/http.ts';

/** Longest a request may take, ms: from sending it to the last byte of its answer. */
export const REQUEST_TIMEOUT_MS = 20_000;

/** How long to hold requests after a 429 that names no time. */
const DEFAULT_RETRY_AFTER_MS = 60_000;

/** The largest JSON answer read (the API's largest, a leaderboard of 100 scores, is far less). */
const MAX_JSON_BYTES = 8 * 1024 * 1024;

/** The osu! website, for the log and the messages of an exchange with it. */
export const OSU_SOURCE: AnswerSource = { logName: 'osu! API', site: 'The osu! website' };

/** The limits of the API's JSON answers. */
export const JSON_LIMITS: AnswerLimits = {
  maxBytes: MAX_JSON_BYTES,
  tooLarge: 'The osu! website gave an answer too large to read.',
  timeoutMs: REQUEST_TIMEOUT_MS,
  source: OSU_SOURCE,
};

/** When to send again after a 429 (`Retry-After`: seconds or an HTTP date), ms since 1970. */
export function retryAfter(response: Answer, now: number): number {
  const header = response.headers.get('retry-after')?.trim();
  if (header) {
    if (/^\d+$/.test(header)) return now + Number(header) * 1000;
    const date = Date.parse(header);
    if (!Number.isNaN(date)) return Math.max(now, date);
  }
  return now + DEFAULT_RETRY_AFTER_MS;
}

/** The error of a 429: the request is not retried, later ones wait. */
export function rateLimitedError(waitMs: number): OrdError {
  const seconds = Math.max(1, Math.ceil(waitMs / 1000));
  return new OrdError(
    'API_RATE_LIMITED',
    `The osu! website asked to slow down; try again in ${seconds} s.`,
  );
}

/** The error of an HTTP status with no meaning of its own. */
export function httpError(status: number): OrdError {
  return new OrdError('API_ERROR', `The osu! website answered with an error (HTTP ${status}).`);
}

/**
 * Whether a 404 is the API's own word that it has no such thing, which it writes as JSON with an
 * `error` (null for a beatmap it does not know); a server in between answers a page of its own.
 */
export function isApiNotFound(answer: Answer): boolean {
  if (answer.status !== 404) return false;
  try {
    const json: unknown = JSON.parse(new TextDecoder().decode(answer.body));
    return typeof json === 'object' && json !== null && Object.hasOwn(json, 'error');
  } catch {
    return false;
  }
}

/**
 * The JSON of an answer; API_ERROR when it is not JSON. The parser's error is not kept, only
 * its name: its message quotes the body, and the token endpoint's body can hold a token.
 */
export function readJson(answer: Answer, label: string): unknown {
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(answer.body));
  } catch (error) {
    throw new OrdError('API_ERROR', 'The osu! website gave an unexpected answer.', {
      label,
      error: error instanceof Error ? error.name : typeof error,
    });
  }
}
