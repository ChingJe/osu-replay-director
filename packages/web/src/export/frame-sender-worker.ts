/** The worker of `openFrameSender`: posts each frame buffer over the port and returns it with the answer. */

import type { IpcResult } from '@ord/core';
import type { SenderAnswer, SenderRequest } from './frame-sender.ts';

let port: MessagePort | null = null;
/** The buffers whose calls are not answered yet, by call number. */
const held = new Map<number, ArrayBuffer>();

self.onmessage = (event: MessageEvent<SenderRequest>) => {
  const request = event.data;
  if (request.kind === 'port') {
    port = request.port;
    port.onmessage = (answer: MessageEvent<{ seq: number; result: IpcResult<null> }>) => {
      const { seq, result } = answer.data;
      const data = held.get(seq);
      if (!data) return;
      held.delete(seq);
      const reply: SenderAnswer = { seq, result, data };
      self.postMessage(reply, { transfer: [data] });
    };
    return;
  }
  if (!port) throw new Error('The frame sender has no port.');
  held.set(request.seq, request.data);
  // Posted without transfer: the copy is made here, on this thread, and the buffer stays ours.
  port.postMessage({
    seq: request.seq,
    id: request.id,
    data: request.data,
    ...(request.measuring ? { sentAt: performance.timeOrigin + performance.now() } : {}),
  });
};
