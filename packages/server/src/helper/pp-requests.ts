/**
 * The requests of the helper's `lazer` and `pp` methods: each is the plain request with the time
 * it may take (see `timeouts.ts`) unless the caller names one.
 */

import type { HelperMethod, HelperMethods, HelperProgressParams } from './protocol.ts';
import { batchTimeoutMs, ppTimeoutMs, readIndexTimeoutMs } from './timeouts.ts';
import type { HelperTimeouts } from './timeouts.ts';

export interface HelperRequestOptions {
  /** Cancels the request: it fails with CANCELLED at once and the helper is told to stop. */
  signal?: AbortSignal;
  timeoutMs?: number;
  onProgress?: (progress: HelperProgressParams) => void;
  /**
   * The request reads untrusted input (a database copy that may be torn, an extreme beatmap) that
   * can make the helper's native code abort. The process ending during it fails the request
   * with EXITED as usual, but does not count toward the restart limit: a bad file is not a
   * broken helper, and the caller handles it (by copying again, then reporting busy).
   */
  inputMayCrash?: boolean;
  /**
   * The request is work nobody waits for (the library's background computation): the helper
   * answers one request at a time, and every request that is not background goes ahead of the
   * background ones waiting. The request already being answered is not interrupted.
   */
  background?: boolean;
}

/** `pp.difficulty` and `pp.play`: their time limit follows the size of the beatmap. */
export interface PpRequestOptions extends HelperRequestOptions {
  /** The beatmap's number of hit objects, when the caller knows it (see `ppTimeoutMs`). */
  objectCount?: number;
}

/** The methods callers may send; the handshake and shutdown are the client's own. */
export type CallableMethod = Exclude<
  HelperMethod,
  'helper.hello' | 'helper.configure' | 'helper.shutdown'
>;

/** What these requests need of the client: to send a request. */
interface Sender {
  request<M extends CallableMethod>(
    method: M,
    params: HelperMethods[M]['params'],
    options?: HelperRequestOptions,
  ): Promise<HelperMethods[M]['result']>;
}

/** Reads a copy of lazer's database and writes its index (see `lazer.readIndex`). */
export function readLazerIndex(
  sender: Sender,
  timeouts: HelperTimeouts,
  params: HelperMethods['lazer.readIndex']['params'],
  options: HelperRequestOptions,
): Promise<HelperMethods['lazer.readIndex']['result']> {
  return sender.request('lazer.readIndex', params, {
    ...options,
    timeoutMs: options.timeoutMs ?? readIndexTimeoutMs(timeouts),
  });
}

/** The calculator's version (see `pp.info`). */
export function ppInfo(
  sender: Sender,
  options: HelperRequestOptions,
): Promise<HelperMethods['pp.info']['result']> {
  return sender.request('pp.info', {}, options);
}

/** Star ratings of many difficulties (see `pp.stars`); the time allowed grows with their number. */
export function ppStars(
  sender: Sender,
  timeouts: HelperTimeouts,
  params: HelperMethods['pp.stars']['params'],
  options: HelperRequestOptions,
): Promise<HelperMethods['pp.stars']['result']> {
  return sender.request('pp.stars', params, {
    ...options,
    timeoutMs: options.timeoutMs ?? batchTimeoutMs(timeouts, params.beatmaps.length),
  });
}

/** pp of many finished plays (see `pp.scores`); the time allowed grows with their number. */
export function ppScores(
  sender: Sender,
  timeouts: HelperTimeouts,
  params: HelperMethods['pp.scores']['params'],
  options: HelperRequestOptions,
): Promise<HelperMethods['pp.scores']['result']> {
  return sender.request('pp.scores', params, {
    ...options,
    timeoutMs: options.timeoutMs ?? batchTimeoutMs(timeouts, params.scores.length),
  });
}

/** One difficulty under some mods (see `pp.difficulty`). */
export function ppDifficulty(
  sender: Sender,
  timeouts: HelperTimeouts,
  params: HelperMethods['pp.difficulty']['params'],
  options: PpRequestOptions,
): Promise<HelperMethods['pp.difficulty']['result']> {
  const { objectCount, ...rest } = options;
  return sender.request('pp.difficulty', params, {
    ...rest,
    timeoutMs: rest.timeoutMs ?? ppTimeoutMs(timeouts, objectCount),
  });
}

/** pp over time of one play (see `pp.play`). */
export function ppPlay(
  sender: Sender,
  timeouts: HelperTimeouts,
  params: HelperMethods['pp.play']['params'],
  options: PpRequestOptions,
): Promise<HelperMethods['pp.play']['result']> {
  const { objectCount, ...rest } = options;
  return sender.request('pp.play', params, {
    ...rest,
    timeoutMs: rest.timeoutMs ?? ppTimeoutMs(timeouts, objectCount),
  });
}
