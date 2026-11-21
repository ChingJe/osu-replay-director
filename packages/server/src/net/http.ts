/**
 * One HTTP exchange with a web service: a time limit for the whole of it and a size limit for
 * its answer, and the failures turned into `OrdError`s. Nothing here sees or logs a query string,
 * a secret or a token: callers pass a label (method and path) for messages. Used by the osu! API
 * client and the check for a newer version.
 */

import { OrdError } from '../errors.ts';

/** The parts of `fetch` the exchanges use, so that tests can answer from recorded responses. */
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
  /** The body as it arrives (read up to a limit, see `sendRequest`); null for none. */
  body: ReadableStream<Uint8Array> | null;
}>;

export type FetchInit = Parameters<FetchLike>[1];

/** Who an exchange is with, for the log and for the messages of its failures. */
export interface AnswerSource {
  /** Names the exchange in the log: "osu! API". */
  logName: string;
  /** The service as the user's messages name it, with its article: "The osu! website". */
  site: string;
}

/** What a request may cost: its whole answer within `timeoutMs`, at most `maxBytes` of body. */
export interface AnswerLimits {
  maxBytes: number;
  /** The message of an answer larger than `maxBytes` (API_ERROR). */
  tooLarge: string;
  timeoutMs: number;
  source: AnswerSource;
}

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
 * after, even when `fetch` or the body does not heed the abort. Fails with API_UNREACHABLE when
 * the service cannot be reached, does not answer in time or breaks off, and with API_ERROR for
 * an answer too large.
 */
export async function sendRequest(
  fetch: FetchLike,
  url: string,
  init: Omit<FetchInit, 'signal'>,
  label: string,
  log: (message: string) => void,
  limits: AnswerLimits,
): Promise<Answer> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), limits.timeoutMs);
  const aborted = new Promise<never>((_, reject) => {
    controller.signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
  });
  aborted.catch(() => {});
  try {
    const response = await Promise.race([
      fetch(url, { ...init, signal: controller.signal }),
      aborted,
    ]);
    const body = await readBody(response, limits, controller.signal);
    return { status: response.status, headers: response.headers, body };
  } catch (error) {
    if (error instanceof OrdError) throw error;
    const timedOut = controller.signal.aborted;
    // Only the error's name: messages of network errors can carry the address and its query.
    const name = error instanceof Error ? error.name : typeof error;
    const { logName, site } = limits.source;
    log(
      `${logName}: ${label} ${timedOut ? 'timed out' : `could not reach the website (${name})`}.`,
    );
    throw new OrdError(
      'API_UNREACHABLE',
      timedOut
        ? `${site} did not answer in time.`
        : `${site} could not be reached. Check the internet connection.`,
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
