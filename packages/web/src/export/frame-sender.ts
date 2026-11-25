/**
 * Sends the raw frames of an ffmpeg export to the main process from a worker thread of the
 * page. Copying a frame into an IPC call takes the calling thread a few milliseconds, which
 * would be taken from the drawing; here the page hands the frame's buffer to the worker without
 * a copy, and the worker posts it over a message channel to the main process (see
 * `OrdBridge.openFrameChannel`). The buffer comes back with the answer, so that the same few
 * buffers serve the whole export.
 */

import type { IpcResult, OrdBridge } from '@ord/core';
import { IpcCallError } from '../ipc.ts';

/** What the page tells the worker. */
export type SenderRequest =
  | { kind: 'port'; port: MessagePort }
  | { kind: 'frames'; seq: number; id: string; data: ArrayBuffer; measuring: boolean }
  /** Close the port and end. */
  | { kind: 'close' };

/** What the worker tells the page: the main process's answer to the call `seq`, and the buffer. */
export interface SenderAnswer {
  seq: number;
  result: IpcResult<null>;
  data: ArrayBuffer;
}

/** How long the page waits for the port to arrive from the preload, ms. */
const PORT_WAIT_MS = 10_000;

export interface FrameSender {
  /**
   * `exportWorker.writeFrames` of job `id`: resolves with the buffer to use again once ffmpeg has
   * taken the frames; rejects with an `IpcCallError` when the call failed. `data` is detached.
   */
  send(id: string, data: ArrayBuffer, measuring: boolean): Promise<ArrayBuffer>;
  /** Ends the worker; calls still waiting are rejected. */
  close(): void;
}

/** Waits for the page's end of the channel that `openFrameChannel(token)` posts to the window. */
function receivePort(ord: Pick<OrdBridge, 'openFrameChannel'>): Promise<MessagePort> {
  const token = crypto.randomUUID();
  return new Promise((resolve, reject) => {
    const stop = (): void => {
      window.removeEventListener('message', onMessage);
      clearTimeout(timer);
    };
    const onMessage = (event: MessageEvent): void => {
      const port = event.ports[0];
      if (event.source !== window || event.data !== token || !port) return;
      stop();
      resolve(port);
    };
    const timer = setTimeout(() => {
      stop();
      reject(new IpcCallError(null, 'The channel for the frames did not open.'));
    }, PORT_WAIT_MS);
    window.addEventListener('message', onMessage);
    try {
      ord.openFrameChannel(token);
    } catch (error) {
      stop();
      reject(error instanceof Error ? error : new Error(String(error)));
    }
  });
}

/** Opens the channel and starts the worker that sends over it. */
export async function openFrameSender(
  ord: Pick<OrdBridge, 'openFrameChannel'>,
): Promise<FrameSender> {
  const port = await receivePort(ord);
  const worker = new Worker(new URL('./frame-sender-worker.ts', import.meta.url), {
    type: 'module',
  });
  const waiting = new Map<
    number,
    { resolve: (data: ArrayBuffer) => void; reject: (error: Error) => void }
  >();
  let seq = 0;
  /** Why no more calls are taken: the sender was closed, or its worker failed. */
  let unusable: Error | null = null;
  const rejectAll = (error: Error): void => {
    for (const call of waiting.values()) call.reject(error);
    waiting.clear();
  };
  worker.onmessage = (event: MessageEvent<SenderAnswer>) => {
    const { seq: answered, result, data } = event.data;
    const call = waiting.get(answered);
    if (!call) return;
    waiting.delete(answered);
    if (result.ok) call.resolve(data);
    else call.reject(new IpcCallError(result.error.code, result.error.message));
  };
  const failed = (message: string): void => {
    unusable ??= new IpcCallError(null, message);
    rejectAll(unusable);
    worker.terminate();
  };
  worker.onerror = () => failed('The frame sender stopped.');
  worker.onmessageerror = () => failed('The frame sender received what it could not read.');
  const start: SenderRequest = { kind: 'port', port };
  worker.postMessage(start, [port]);
  return {
    send(id, data, measuring) {
      if (unusable) return Promise.reject(unusable);
      const call = seq++;
      const request: SenderRequest = { kind: 'frames', seq: call, id, data, measuring };
      return new Promise((resolve, reject) => {
        waiting.set(call, { resolve, reject });
        worker.postMessage(request, [data]);
      });
    },
    close() {
      unusable ??= new IpcCallError(null, 'The frame sender was closed.');
      rejectAll(unusable);
      // The worker closes the port and ends itself: ending it from here could drop the close.
      const request: SenderRequest = { kind: 'close' };
      worker.postMessage(request);
    },
  };
}
