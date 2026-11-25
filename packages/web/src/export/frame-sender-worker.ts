/** The worker of `openFrameSender`: posts each frame buffer over the port and returns it with the answer. */

import type { IpcResult } from '@ord/core';
import type { SenderAnswer, SenderRequest } from './frame-sender.ts';

let port: MessagePort | null = null;
/** The buffers whose calls are not answered yet, by call number. */
const held = new Map<number, ArrayBuffer>();

/** Gives `seq`'s buffer back to the page with `result`. */
function answer(seq: number, result: IpcResult<null>): void {
  const data = held.get(seq);
  if (!data) return;
  held.delete(seq);
  const reply: SenderAnswer = { seq, result, data };
  self.postMessage(reply, { transfer: [data] });
}

/** The channel is gone: every call waiting for an answer fails (none would ever get one). */
function lost(message: string): void {
  const result: IpcResult<null> = { ok: false, error: { code: 'INTERNAL', message } };
  for (const seq of [...held.keys()]) answer(seq, result);
}

self.onmessage = (event: MessageEvent<SenderRequest>) => {
  const request = event.data;
  if (request.kind === 'close') {
    port?.close();
    self.close();
    return;
  }
  if (request.kind === 'port') {
    port = request.port;
    port.onmessage = (reply: MessageEvent<{ seq: number; result: IpcResult<null> }>) =>
      answer(reply.data.seq, reply.data.result);
    port.onmessageerror = () => lost('The main process sent an answer that could not be read.');
    port.addEventListener('close', () => lost('The channel for the frames was closed.'));
    port.start();
    return;
  }
  if (!port) throw new Error('The frame sender has no port.');
  held.set(request.seq, request.data);
  try {
    // Posted without transfer: the copy is made here, on this thread, and the buffer stays ours.
    port.postMessage({
      seq: request.seq,
      id: request.id,
      data: request.data,
      ...(request.measuring ? { sentAt: performance.timeOrigin + performance.now() } : {}),
    });
  } catch {
    lost('The frames could not be sent.');
  }
};
