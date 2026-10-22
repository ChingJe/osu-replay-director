/**
 * One HTTP exchange with the osu! website: a time limit, and the failures turned into the
 * `OrdError`s of the `osuApi.*` channels. Nothing here sees or logs a query string, a secret or
 * a token: callers pass a label (method and path) for messages.
 */

import { OrdError } from '../errors.ts';
import type { FetchLike } from './client.ts';

/** Longest wait for an answer, ms. */
export const REQUEST_TIMEOUT_MS = 20_000;

/** How long to hold requests after a 429 that names no time. */
const DEFAULT_RETRY_AFTER_MS = 60_000;

export type FetchInit = Parameters<FetchLike>[1];
export type FetchResponse = Awaited<ReturnType<FetchLike>>;

/**
 * Sends one request, failing with API_UNREACHABLE when the website cannot be reached or does
 * not answer within {@link REQUEST_TIMEOUT_MS} (`signal` aborting counts the same).
 */
export async function sendRequest(
  fetch: FetchLike,
  url: string,
  init: Omit<FetchInit, 'signal'>,
  label: string,
  log: (message: string) => void,
): Promise<FetchResponse> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (error) {
    const timedOut = controller.signal.aborted;
    // Only the error's name: messages of network errors can carry the address and its query.
    const name = error instanceof Error ? error.name : typeof error;
    log(`osu! API: ${label} ${timedOut ? 'timed out' : `could not reach the website (${name})`}.`);
    throw new OrdError(
      'API_UNREACHABLE',
      timedOut
        ? 'The osu! website did not answer in time.'
        : 'The osu! website could not be reached. Check the internet connection.',
    );
  } finally {
    clearTimeout(timer);
  }
}

/** When to send again after a 429 (`Retry-After`: seconds or an HTTP date), ms since 1970. */
export function retryAfter(response: FetchResponse, now: number): number {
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
 * The JSON of a response; API_ERROR when it is not JSON. The parser's error is not kept, only
 * its name: its message quotes the body, and the token endpoint's body can hold a token.
 */
export async function readJson(response: FetchResponse, label: string): Promise<unknown> {
  try {
    return await response.json();
  } catch (error) {
    throw new OrdError('API_ERROR', 'The osu! website gave an unexpected answer.', {
      label,
      error: error instanceof Error ? error.name : typeof error,
    });
  }
}

/**
 * The body of a response, at most `maxBytes` (API_ERROR beyond, checked against
 * `Content-Length` first so that a huge answer is not read).
 */
export async function readBytes(
  response: FetchResponse,
  maxBytes: number,
  tooLarge: string,
): Promise<ArrayBuffer> {
  const length = Number(response.headers.get('content-length') ?? Number.NaN);
  if (Number.isFinite(length) && length > maxBytes) throw new OrdError('API_ERROR', tooLarge);
  let data: ArrayBuffer;
  try {
    data = await response.arrayBuffer();
  } catch {
    throw new OrdError(
      'API_UNREACHABLE',
      'The connection to the osu! website broke off. Try again.',
    );
  }
  if (data.byteLength > maxBytes) throw new OrdError('API_ERROR', tooLarge);
  return data;
}
