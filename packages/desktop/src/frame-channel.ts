/**
 * The message channel the render window sends its raw frames over (`OrdBridge.openFrameChannel`).
 * A frame is the biggest thing the page hands the main process, and copying it into an IPC call
 * takes the page's own thread a few milliseconds each; over a port a worker of the page does it.
 *
 * A message is `{ seq, id, data, sentAt? }`, the arguments of one `exportWorker.writeFrames`
 * call; the answer is `{ seq, result }` with the call's `IpcResult`. The calls are made in the
 * order of the messages, which the frames' order depends on (see `ExportQueue.writeFrames`).
 * Electron is reached only through a structural type of the port, so this is tested without it.
 */
import type { IpcResult } from '@ord/core';
import type { Dispatch } from './dispatcher.ts';

/** What `attachFrameChannel` uses of Electron's `MessagePortMain`. */
export interface FramePort {
  on(event: 'message', listener: (event: { data: unknown }) => void): unknown;
  postMessage(message: unknown): void;
  start(): void;
}

/** The answer when the dispatcher itself threw (it does not, for a handler's error). */
const FAILED: IpcResult<never> = {
  ok: false,
  error: { code: 'INTERNAL', message: 'The frames could not be written.' },
};

/** Answers the frames that arrive on `port` as `exportWorker.writeFrames` calls of `dispatch`. */
export function attachFrameChannel(port: FramePort, dispatch: Dispatch): void {
  port.on('message', ({ data }) => {
    const message = data as {
      seq?: unknown;
      id?: unknown;
      data?: unknown;
      sentAt?: unknown;
    } | null;
    if (typeof message !== 'object' || message === null || typeof message.seq !== 'number') return;
    const { seq } = message;
    // The request is checked by the dispatcher like any other call of the channel.
    const request: Record<string, unknown> = { id: message.id, data: message.data };
    if (message.sentAt !== undefined) request.sentAt = message.sentAt;
    void dispatch('exportWorker.writeFrames', request).then(
      (result) => port.postMessage({ seq, result }),
      () => port.postMessage({ seq, result: FAILED }),
    );
  });
  port.start();
}
