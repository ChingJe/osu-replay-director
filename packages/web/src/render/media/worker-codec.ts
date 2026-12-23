/**
 * WebCodecs' `VideoDecoder` in a worker of its own, as a codec of `TrackDecoder`: for the player,
 * whose page is busy drawing.
 */

import type { DecoderNews, DecoderOrder } from './decoder-service.ts';
import type { CodecFactory } from './track-decoder.ts';

/** The part of a `Worker` used (tests give their own). */
export interface DecoderThread {
  postMessage(order: DecoderOrder, transfer: Transferable[]): void;
  onmessage: ((event: MessageEvent<DecoderNews>) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
}

const startWorker = (): DecoderThread =>
  new Worker(new URL('./decoder-worker.ts', import.meta.url), { type: 'module' });

// Chromium gives a software decoder one or two chunks at a time, and the next when the thread of
// the `VideoDecoder` hears that one is done (`ProcessDecodeRequest` in decoder_template.cc,
// `GetMaxDecodeRequests` in video_decoder.cc): on a page that draws all the time, that is about
// one frame decoded for each frame drawn.
export function workerCodec(
  config: VideoDecoderConfig,
  start: () => DecoderThread = startWorker,
): CodecFactory {
  return ({ output, skipped, error, dequeue }) => {
    const thread = start();
    let resets = 0;
    let sent = 0;
    let taken = 0;
    let closed = false;
    let flushing: { resolve(): void; reject(error: Error): void } | null = null;
    const tell = (order: DecoderOrder, transfer: Transferable[] = []): void =>
      thread.postMessage(order, transfer);
    const fail = (message: string): void => {
      const problem = new Error(message);
      error(problem);
      flushing?.reject(problem);
      flushing = null;
    };
    thread.onmessage = ({ data: news }) => {
      if (closed || news.resets !== resets) {
        news.frame?.close();
        return;
      }
      taken = news.taken;
      for (const index of news.skipped) skipped(index);
      if (news.frame !== null) output(news.frame);
      if (news.error !== null) fail(news.error);
      if (news.flushed) {
        flushing?.resolve();
        flushing = null;
      }
      dequeue();
    };
    thread.onerror = (event) => fail(event.message || 'The video decoder stopped.');
    return {
      get decodeQueueSize() {
        return sent - taken;
      },
      configure: () => tell({ kind: 'configure', config }),
      window: (from, length) => tell({ kind: 'window', start: from, length }),
      decode: ({ type, timestamp, data }) => {
        sent++;
        // A copy of its own: a view would be sent with the whole block of the file it is in.
        const own = data.slice();
        tell({ kind: 'decode', type, timestamp, data: own }, [own.buffer]);
      },
      flush: () =>
        new Promise<void>((resolve, reject) => {
          flushing = { resolve, reject };
          tell({ kind: 'flush' });
        }),
      reset: () => {
        resets++;
        sent = 0;
        taken = 0;
        tell({ kind: 'reset' });
      },
      close: () => {
        closed = true;
        flushing?.reject(new Error('The video was closed.'));
        flushing = null;
        tell({ kind: 'close' });
      },
    };
  };
}
