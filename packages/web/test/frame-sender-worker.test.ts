import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SenderAnswer, SenderRequest } from '../src/export/frame-sender.ts';

/** Loads the worker's module against a stand-in for the worker scope, and a port it is given. */
async function startWorker() {
  const events: string[] = [];
  const toPage: Array<{ message: SenderAnswer; transfer: ArrayBuffer[] }> = [];
  const scope = {
    onmessage: null as ((event: { data: SenderRequest }) => void) | null,
    postMessage: (message: SenderAnswer, options: { transfer: ArrayBuffer[] }) =>
      toPage.push({ message, transfer: options.transfer }),
    close: () => events.push('self.close'),
  };
  vi.stubGlobal('self', scope);
  vi.resetModules();
  await import('../src/export/frame-sender-worker.ts');
  const closeListeners: Array<() => void> = [];
  const port = {
    sent: [] as unknown[],
    throwOnPost: false,
    onmessage: null as ((event: { data: unknown }) => void) | null,
    onmessageerror: null as (() => void) | null,
    postMessage(message: unknown) {
      if (this.throwOnPost) throw new Error('The port is closed.');
      this.sent.push(message);
    },
    addEventListener: (_name: string, listener: () => void) => closeListeners.push(listener),
    start: () => events.push('port.start'),
    close: () => events.push('port.close'),
  };
  const receive = (request: SenderRequest): void => scope.onmessage?.({ data: request });
  receive({ kind: 'port', port: port as unknown as MessagePort });
  const frame = (seq: number): ArrayBuffer => {
    const data = new ArrayBuffer(8);
    receive({ kind: 'frames', seq, id: 'job', data, measuring: false });
    return data;
  };
  return { receive, frame, port, toPage, events, closeListeners };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the frame sender worker', () => {
  it('posts a frame to the port as a copy and gives the buffer back with the answer', async () => {
    const { frame, port, toPage } = await startWorker();
    const data = frame(0);
    expect(port.sent).toEqual([{ seq: 0, id: 'job', data }]);
    port.onmessage?.({ data: { seq: 0, result: { ok: true, value: null } } });
    expect(toPage).toHaveLength(1);
    expect(toPage[0]?.message).toEqual({ seq: 0, result: { ok: true, value: null }, data });
    expect(toPage[0]?.transfer).toEqual([data]);
  });

  it('answers every call still waiting with an error, and returns its buffer, when the port closes', async () => {
    const { frame, toPage, closeListeners } = await startWorker();
    const first = frame(0);
    const second = frame(1);
    expect(closeListeners).toHaveLength(1);
    closeListeners[0]?.();
    expect(toPage.map((answer) => answer.message.seq).sort()).toEqual([0, 1]);
    for (const { message } of toPage) {
      expect(message.result).toMatchObject({ ok: false, error: { code: 'INTERNAL' } });
    }
    expect(toPage.map((answer) => answer.message.data)).toEqual(
      expect.arrayContaining([first, second]),
    );
    // Nothing is answered twice.
    closeListeners[0]?.();
    expect(toPage).toHaveLength(2);
  });

  it('answers every call still waiting with an error when a message from the port is unreadable', async () => {
    const { frame, port, toPage } = await startWorker();
    frame(0);
    port.onmessageerror?.();
    expect(toPage).toHaveLength(1);
    expect(toPage[0]?.message.result).toMatchObject({ ok: false });
  });

  it('closes the port before it ends itself when asked to close', async () => {
    const { receive, events } = await startWorker();
    events.length = 0;
    receive({ kind: 'close' });
    expect(events).toEqual(['port.close', 'self.close']);
  });

  it('answers a call with an error when the port cannot take it, and goes on', async () => {
    const { frame, port, toPage } = await startWorker();
    port.throwOnPost = true;
    const data = frame(0);
    expect(toPage).toHaveLength(1);
    expect(toPage[0]?.message).toMatchObject({ seq: 0, result: { ok: false }, data });
    port.throwOnPost = false;
    frame(1);
    expect(port.sent).toHaveLength(1);
  });
});
