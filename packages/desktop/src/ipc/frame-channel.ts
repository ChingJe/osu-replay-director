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

/** The channel of the render window that is open, if any (there is one render window). */
let live: FramePort | null = null;

/**
 * The most messages a channel may have unanswered. The page keeps at most 16 frames in flight (the
 * largest setting), so this is a safety net four times above that, never reached by a page that
 * follows its own limit.
 */
export const MAX_PENDING_MESSAGES = 64;

/**
 * The most bytes a channel may have unanswered across its messages (a lone message is always
 * taken, up to the size the call allows). Sixteen frames of 4K are about 200 MB, so this is far
 * above any setting and only stops a page that never waits for an answer.
 */
export const MAX_PENDING_BYTES = 1024 * 1024 * 1024;

/** The answer when the channel's bound was passed: the call is not made. */
const TOO_MANY: IpcResult<never> = {
  ok: false,
  error: { code: 'INVALID_CALL', message: 'Too many frames are waiting to be written.' },
};

/** The answer when the dispatcher itself threw (it does not, for a handler's error). */
const FAILED: IpcResult<never> = {
  ok: false,
  error: { code: 'INTERNAL', message: 'The frames could not be written.' },
};

/** The size of a message's data, or 0 for anything that is not bytes (the dispatcher refuses it). */
function byteLengthOf(data: unknown): number {
  return data instanceof ArrayBuffer || ArrayBuffer.isView(data) ? data.byteLength : 0;
}

/** Answers the frames that arrive on `port` as `exportWorker.writeFrames` calls of `dispatch`. */
export function attachFrameChannel(port: FramePort, dispatch: Dispatch): void {
  let pendingMessages = 0;
  let pendingBytes = 0;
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
    const bytes = byteLengthOf(message.data);
    if (
      pendingMessages >= MAX_PENDING_MESSAGES ||
      (pendingMessages > 0 && pendingBytes + bytes > MAX_PENDING_BYTES)
    ) {
      answer(TOO_MANY);
      return;
    }
    pendingMessages++;
    pendingBytes += bytes;
    const settled = (result: IpcResult<unknown>): void => {
      pendingMessages--;
      pendingBytes -= bytes;
      answer(result);
    };
    void dispatch('exportWorker.writeFrames', request).then(settled, () => settled(FAILED));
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
    if (from !== 'render') {
      port.close();
      continue;
    }
    // One channel per render window: a new one (the next export in the same window) replaces the
    // one before it, which has ended or is abandoned, so a page cannot pile up channels.
    if (live !== null && live !== port) live.close();
    live = port;
    attachFrameChannel(port, dispatch);
    port.on('close', () => {
      if (live === port) live = null;
    });
  }
}
