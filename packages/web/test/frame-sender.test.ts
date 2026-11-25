import { afterEach, describe, expect, it, vi } from 'vitest';
import { IpcCallError } from '../src/ipc.ts';
import { openFrameSender } from '../src/export/frame-sender.ts';
import type { SenderAnswer, SenderRequest } from '../src/export/frame-sender.ts';

type Listener = (event: { source: unknown; data: unknown; ports: unknown[] }) => void;

/** A page whose `window` takes message listeners, and a worker the test answers for. */
function fakePage() {
  const listeners = new Set<Listener>();
  const page = {
    addEventListener: (_name: string, listener: Listener) => listeners.add(listener),
    removeEventListener: (_name: string, listener: Listener) => listeners.delete(listener),
  };
  vi.stubGlobal('window', page);
  const worker = {
    posted: [] as Array<{ request: SenderRequest; transfer: unknown[] }>,
    terminated: false,
    onmessage: null as ((event: { data: SenderAnswer }) => void) | null,
    onerror: null as (() => void) | null,
    onmessageerror: null as (() => void) | null,
    postMessage(request: SenderRequest, transfer: unknown[]) {
      this.posted.push({ request, transfer });
    },
    terminate() {
      this.terminated = true;
    },
  };
  vi.stubGlobal('Worker', function Worker() {
    return worker;
  });
  const port = { name: 'port' };
  /** The preload's answer to `openFrameChannel(token)`. */
  const bridge = {
    openFrameChannel: vi.fn((token: string) => {
      for (const listener of [...listeners]) listener({ source: page, data: token, ports: [port] });
    }),
  };
  return { page, worker, port, bridge, listeners };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the frame sender', () => {
  it('hands the port to a worker and stops listening once it has it', async () => {
    const { worker, port, bridge, listeners } = fakePage();
    await openFrameSender(bridge);
    expect(bridge.openFrameChannel).toHaveBeenCalledTimes(1);
    expect(worker.posted).toEqual([{ request: { kind: 'port', port }, transfer: [port] }]);
    expect(listeners.size).toBe(0);
  });

  it('ignores a message that is not the answer to its token', async () => {
    const { page, worker, bridge, listeners } = fakePage();
    bridge.openFrameChannel.mockImplementation((token: string) => {
      for (const listener of [...listeners]) {
        listener({ source: page, data: 'another token', ports: [{}] });
        listener({ source: {}, data: token, ports: [{}] });
        listener({ source: page, data: token, ports: [] });
      }
      for (const listener of [...listeners])
        listener({ source: page, data: token, ports: ['real'] });
    });
    await openFrameSender(bridge);
    expect(worker.posted[0]?.request).toEqual({ kind: 'port', port: 'real' });
  });

  it('sends a frame without copying it, and resolves with the buffer when it is answered', async () => {
    const { worker, bridge } = fakePage();
    const sender = await openFrameSender(bridge);
    const data = new ArrayBuffer(16);
    const sent = sender.send('job', data, false);
    const { request, transfer } = worker.posted[1]!;
    expect(request).toEqual({ kind: 'frames', seq: 0, id: 'job', data, measuring: false });
    expect(transfer).toEqual([data]);
    worker.onmessage?.({ data: { seq: 0, result: { ok: true, value: null }, data } });
    expect(await sent).toBe(data);
  });

  it('answers each call by its own number, whatever the order of the answers', async () => {
    const { worker, bridge } = fakePage();
    const sender = await openFrameSender(bridge);
    const [a, b] = [new ArrayBuffer(1), new ArrayBuffer(2)];
    const first = sender.send('job', a, false);
    const second = sender.send('job', b, false);
    worker.onmessage?.({ data: { seq: 1, result: { ok: true, value: null }, data: b } });
    worker.onmessage?.({ data: { seq: 0, result: { ok: true, value: null }, data: a } });
    expect(await first).toBe(a);
    expect(await second).toBe(b);
  });

  it('rejects with the main process error code when a call fails', async () => {
    const { worker, bridge } = fakePage();
    const sender = await openFrameSender(bridge);
    const sent = sender.send('job', new ArrayBuffer(1), false);
    worker.onmessage?.({
      data: {
        seq: 0,
        result: { ok: false, error: { code: 'ENCODER_UNAVAILABLE', message: 'ffmpeg stopped.' } },
        data: new ArrayBuffer(1),
      },
    });
    await expect(sent).rejects.toMatchObject({
      code: 'ENCODER_UNAVAILABLE',
      message: 'ffmpeg stopped.',
    });
  });

  it('rejects the calls waiting when the worker fails or the sender is closed', async () => {
    const { worker, bridge } = fakePage();
    const sender = await openFrameSender(bridge);
    const stopped = sender.send('job', new ArrayBuffer(1), false);
    worker.onerror?.();
    await expect(stopped).rejects.toBeInstanceOf(IpcCallError);
    const closing = sender.send('job', new ArrayBuffer(1), false);
    sender.close();
    expect(worker.terminated).toBe(true);
    await expect(closing).rejects.toBeInstanceOf(IpcCallError);
    await expect(sender.send('job', new ArrayBuffer(1), false)).rejects.toBeInstanceOf(
      IpcCallError,
    );
  });

  it('fails when the preload refuses the token', async () => {
    const { bridge, listeners } = fakePage();
    bridge.openFrameChannel.mockImplementation(() => {
      throw new TypeError('The token must be a short, non-empty string.');
    });
    await expect(openFrameSender(bridge)).rejects.toThrow(TypeError);
    expect(listeners.size).toBe(0);
  });

  it('rejects a call made after the worker failed, instead of waiting for an answer', async () => {
    const { worker, bridge } = fakePage();
    const sender = await openFrameSender(bridge);
    worker.onerror?.();
    expect(worker.terminated).toBe(true);
    await expect(sender.send('job', new ArrayBuffer(1), false)).rejects.toMatchObject({
      message: 'The frame sender stopped.',
    });
  });

  it('fails the same way when the worker gets a message it cannot read', async () => {
    const { worker, bridge } = fakePage();
    const sender = await openFrameSender(bridge);
    const waiting = sender.send('job', new ArrayBuffer(1), false);
    worker.onmessageerror?.();
    await expect(waiting).rejects.toBeInstanceOf(IpcCallError);
    await expect(sender.send('job', new ArrayBuffer(1), false)).rejects.toBeInstanceOf(
      IpcCallError,
    );
  });

  it('asks the worker to close the port when closed, rather than ending it at once', async () => {
    const { worker, bridge } = fakePage();
    const sender = await openFrameSender(bridge);
    sender.close();
    expect(worker.posted.at(-1)?.request).toEqual({ kind: 'close' });
    expect(worker.terminated).toBe(false);
  });

  it('gives up when the port does not arrive, and stops listening', async () => {
    vi.useFakeTimers();
    try {
      const { bridge, listeners } = fakePage();
      bridge.openFrameChannel.mockImplementation(() => {});
      const opening = openFrameSender(bridge);
      const failed = expect(opening).rejects.toMatchObject({
        message: 'The channel for the frames did not open.',
      });
      expect(listeners.size).toBe(1);
      await vi.advanceTimersByTimeAsync(10_000);
      await failed;
      expect(listeners.size).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});
