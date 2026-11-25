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
  on(event: 'close', listener: () => void): unknown;
  postMessage(message: unknown): void;
  start(): void;
  close(): void;
}

/**
 * The ports being served. Electron may collect a `MessagePortMain` nothing refers to, which
 * would end a long export's channel half way; a port stays here until it closes.
 */
const served = new Set<FramePort>();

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
    // A port the page closed meanwhile cannot be answered; that is not an error of the call.
    const answer = (result: IpcResult<unknown>): void => {
      try {
        port.postMessage({ seq, result });
      } catch {
        // Closed.
      }
    };
    void dispatch('exportWorker.writeFrames', request).then(answer, () => answer(FAILED));
  });
  served.add(port);
  port.on('close', () => served.delete(port));
  port.start();
}

/** Who may open a frame channel: the ports of the render window are served, any other's closed unread. */
export function acceptFramePorts(
  from: 'main' | 'render' | null,
  ports: readonly FramePort[],
  dispatch: Dispatch,
): void {
  for (const port of ports) {
    if (from === 'render') attachFrameChannel(port, dispatch);
    else port.close();
  }
}
