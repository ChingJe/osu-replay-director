/**
 * One HTTP exchange with the osu! website: a time limit for the whole of it and a size limit for
 * its answer, and the failures turned into the `OrdError`s of the `osuApi.*` channels. Nothing
 * here sees or logs a query string, a secret or a token: callers pass a label (method and path)
 * for messages.
 */

import { OrdError } from '../errors.ts';
import type { FetchLike } from './client.ts';

/** Longest a request may take, ms: from sending it to the last byte of its answer. */
export const REQUEST_TIMEOUT_MS = 20_000;

/** How long to hold requests after a 429 that names no time. */
const DEFAULT_RETRY_AFTER_MS = 60_000;

/** The largest JSON answer read (the API's largest, a leaderboard of 100 scores, is far less). */
const MAX_JSON_BYTES = 8 * 1024 * 1024;

export type FetchInit = Parameters<FetchLike>[1];

/** What a request may cost: its whole answer within `timeoutMs`, at most `maxBytes` of body. */
export interface AnswerLimits {
  maxBytes: number;
  /** The message of an answer larger than `maxBytes` (API_ERROR). */
  tooLarge: string;
  timeoutMs: number;
}

/** The limits of the API's JSON answers. */
export const JSON_LIMITS: AnswerLimits = {
  maxBytes: MAX_JSON_BYTES,
  tooLarge: 'The osu! website gave an answer too large to read.',
  timeoutMs: REQUEST_TIMEOUT_MS,
};

/** A whole answer: its status, its headers and every byte of its body. */
export interface Answer {
  status: number;
  headers: { get(name: string): string | null };
  body: Uint8Array;
}

/**
 * Sends one request and reads its whole answer within `limits` (a body is read as it arrives
 * and given up at `maxBytes`, whatever `Content-Length` says or whether it says anything): an
 * answer that stops coming, or comes too slowly, fails within `timeoutMs` and holds nothing
 * after. Fails with API_UNREACHABLE when the website cannot be reached, does not answer in time
 * or breaks off, and with API_ERROR for an answer too large.
 */
export async function sendRequest(
  fetch: FetchLike,
  url: string,
  init: Omit<FetchInit, 'signal'>,
  label: string,
  log: (message: string) => void,
  limits: AnswerLimits = JSON_LIMITS,
): Promise<Answer> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), limits.timeoutMs);
  try {
    const response = await fetch(url, { ...init, signal: controller.signal });
    const body = await readBody(response, limits, controller.signal);
    return { status: response.status, headers: response.headers, body };
  } catch (error) {
    if (error instanceof OrdError) throw error;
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
    // Whatever is left of the answer (a failure part way) is let go of.
    controller.abort();
  }
}

/**
 * The body of `response`, read chunk by chunk until it ends: API_ERROR as soon as it is more
 * than `limits.maxBytes` (or says it will be); rejects once `signal` aborts, even when the
 * stream does not heed it.
 */
async function readBody(
  response: Awaited<ReturnType<FetchLike>>,
  limits: AnswerLimits,
  signal: AbortSignal,
): Promise<Uint8Array> {
  const stream = response.body;
  const length = Number(response.headers.get('content-length') ?? Number.NaN);
  if (Number.isFinite(length) && length > limits.maxBytes) {
    await stream?.cancel().catch(() => {});
    throw new OrdError('API_ERROR', limits.tooLarge);
  }
  if (stream === null) return new Uint8Array(0);
  const reader = stream.getReader();
  let onAbort = () => {};
  const aborted = new Promise<never>((_, reject) => {
    onAbort = () => reject(new Error('aborted'));
    if (signal.aborted) onAbort();
    else signal.addEventListener('abort', onAbort, { once: true });
  });
  aborted.catch(() => {});
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      // Raced with the time limit: a body that stops coming must not hold the read forever.
      const { done, value } = await Promise.race([reader.read(), aborted]);
      if (done) break;
      total += value.byteLength;
      if (total > limits.maxBytes) throw new OrdError('API_ERROR', limits.tooLarge);
      chunks.push(value);
    }
  } catch (error) {
    void reader.cancel().catch(() => {});
    throw error;
  } finally {
    signal.removeEventListener('abort', onAbort);
  }
  const body = new Uint8Array(total);
  let at = 0;
  for (const chunk of chunks) {
    body.set(chunk, at);
    at += chunk.byteLength;
  }
  return body;
}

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
