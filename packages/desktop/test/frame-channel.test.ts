import { describe, expect, it, vi } from 'vitest';
import type { IpcResult } from '@ord/core';
import {
  acceptFramePorts,
  attachFrameChannel,
  MAX_PENDING_BYTES,
  MAX_PENDING_MESSAGES,
} from '../src/frame-channel.ts';
import type { FramePort } from '../src/frame-channel.ts';

/** A port that the test feeds messages and reads answers from. */
function fakePort() {
  let listener: ((event: { data: unknown }) => void) | null = null;
  const sent: unknown[] = [];
  let started = false;
  let closed = false;
  let throwOnPost = false;
  const closeListeners: Array<() => void> = [];
  const port: FramePort = {
    on(event: 'message' | 'close', handler: unknown) {
      if (event === 'message') listener = handler as typeof listener;
      else closeListeners.push(handler as () => void);
    },
    postMessage: (message) => {
      if (throwOnPost) throw new Error('The port is closed.');
      sent.push(message);
    },
    start: () => {
      started = true;
    },
    close: () => {
      closed = true;
    },
  };
  return {
    port,
    sent,
    started: () => started,
    closed: () => closed,
    closeListeners,
    failPosts: () => {
      throwOnPost = true;
    },
    receive: (data: unknown) => listener?.({ data }),
  };
}

const ok: IpcResult<null> = { ok: true, value: null };

describe('the render window frame channel', () => {
  it('starts listening, and passes each message on as a writeFrames call, in order', async () => {
    const { port, sent, receive, started } = fakePort();
    const calls: unknown[] = [];
    attachFrameChannel(port, async (channel, request) => {
      calls.push([channel, request]);
      return ok;
    });
    expect(started()).toBe(true);
    const first = new ArrayBuffer(4);
    const second = new ArrayBuffer(8);
    receive({ seq: 0, id: 'a', data: first });
    receive({ seq: 1, id: 'a', data: second, sentAt: 12 });
    // Both calls are made before either answer: the order does not wait for a round trip.
    expect(calls).toEqual([
      ['exportWorker.writeFrames', { id: 'a', data: first }],
      ['exportWorker.writeFrames', { id: 'a', data: second, sentAt: 12 }],
    ]);
    await Promise.resolve();
    await Promise.resolve();
    expect(sent).toEqual([
      { seq: 0, result: ok },
      { seq: 1, result: ok },
    ]);
  });

  it('answers with the failure of a call, under its own number', async () => {
    const { port, sent, receive } = fakePort();
    const failed: IpcResult<never> = {
      ok: false,
      error: { code: 'BAD_REQUEST', message: 'Invalid request for exportWorker.writeFrames.' },
    };
    attachFrameChannel(port, async () => failed);
    receive({ seq: 7, id: 'a', data: 'not bytes' });
    await Promise.resolve();
    await Promise.resolve();
    expect(sent).toEqual([{ seq: 7, result: failed }]);
  });

  it('answers a dispatcher that threw, and ignores what has no number', async () => {
    const { port, sent, receive } = fakePort();
    attachFrameChannel(port, () => Promise.reject(new Error('boom')));
    receive(null);
    receive('text');
    receive({ id: 'a' });
    receive({ seq: 3, id: 'a', data: new ArrayBuffer(1) });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(sent).toEqual([
      {
        seq: 3,
        result: {
          ok: false,
          error: { code: 'INTERNAL', message: 'The frames could not be written.' },
        },
      },
    ]);
  });

  it('answers each call as it ends, whatever the order they were made in', async () => {
    const { port, sent, receive } = fakePort();
    const releases: Array<() => void> = [];
    attachFrameChannel(
      port,
      (_channel, request) =>
        new Promise((resolve) => {
          const { id } = request as { id: string };
          releases.push(() => resolve({ ok: true, value: id }));
        }),
    );
    receive({ seq: 0, id: 'slow', data: new ArrayBuffer(1) });
    receive({ seq: 1, id: 'fast', data: new ArrayBuffer(1) });
    releases[1]?.();
    await Promise.resolve();
    await Promise.resolve();
    releases[0]?.();
    await Promise.resolve();
    await Promise.resolve();
    expect(sent).toEqual([
      { seq: 1, result: { ok: true, value: 'fast' } },
      { seq: 0, result: { ok: true, value: 'slow' } },
    ]);
  });

  it('does not fail when the page closed the port before the answer', async () => {
    const { port, receive, failPosts } = fakePort();
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    attachFrameChannel(port, async () => ok);
    failPosts();
    receive({ seq: 0, id: 'a', data: new ArrayBuffer(1) });
    await new Promise((resolve) => setTimeout(resolve, 0));
    process.off('unhandledRejection', unhandled);
    expect(unhandled).not.toHaveBeenCalled();
  });

  it('listens for the port closing, to let go of it', () => {
    const { port, closeListeners } = fakePort();
    attachFrameChannel(port, async () => ok);
    expect(closeListeners).toHaveLength(1);
    expect(() => closeListeners[0]?.()).not.toThrow();
  });

  it('serves the ports of the render window and closes those of any other sender', () => {
    for (const from of ['main', null] as const) {
      const other = fakePort();
      acceptFramePorts(from, [other.port], async () => ok);
      expect(other.closed()).toBe(true);
      expect(other.started()).toBe(false);
    }
    const render = fakePort();
    acceptFramePorts('render', [render.port], async () => ok);
    expect(render.closed()).toBe(false);
    expect(render.started()).toBe(true);
  });

  it('closes the channel before when the render window opens another, so one is live', () => {
    const first = fakePort();
    const second = fakePort();
    acceptFramePorts('render', [first.port], async () => ok);
    acceptFramePorts('render', [second.port], async () => ok);
    expect(first.closed()).toBe(true);
    expect(second.closed()).toBe(false);
    // A channel that ended on its own is not closed again by the next one.
    first.closeListeners.forEach((listener) => listener());
    second.closeListeners.forEach((listener) => listener());
    const third = fakePort();
    acceptFramePorts('render', [third.port], async () => ok);
    expect(second.closed()).toBe(false);
    expect(third.closed()).toBe(false);
  });

  it('refuses a message beyond the pending count, and takes more once answers come', async () => {
    const { port, sent, receive } = fakePort();
    const release: Array<() => void> = [];
    let calls = 0;
    attachFrameChannel(
      port,
      () =>
        new Promise((resolve) => {
          calls++;
          release.push(() => resolve(ok));
        }),
    );
    for (let seq = 0; seq < MAX_PENDING_MESSAGES + 1; seq++) {
      receive({ seq, id: 'a', data: new ArrayBuffer(1) });
    }
    expect(calls).toBe(MAX_PENDING_MESSAGES);
    expect(sent).toEqual([
      { seq: MAX_PENDING_MESSAGES, result: expect.objectContaining({ ok: false }) },
    ]);
    release[0]?.();
    await new Promise((resolve) => setTimeout(resolve, 0));
    receive({ seq: 100, id: 'a', data: new ArrayBuffer(1) });
    expect(calls).toBe(MAX_PENDING_MESSAGES + 1);
  });

  it('refuses a message beyond the pending bytes, but always takes a lone one', async () => {
    const { port, sent, receive } = fakePort();
    let calls = 0;
    attachFrameChannel(port, () => {
      calls++;
      return new Promise(() => undefined);
    });
    // A fake view of the size avoids allocating a gigabyte.
    const view = (bytes: number) =>
      Object.defineProperty(new Uint8Array(8), 'byteLength', { value: bytes });
    receive({ seq: 0, id: 'a', data: view(MAX_PENDING_BYTES - 4) });
    receive({ seq: 1, id: 'a', data: view(5) });
    expect(calls).toBe(1);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ seq: 1, result: { ok: false } });
    receive({ seq: 2, id: 'a', data: view(4) });
    expect(calls).toBe(2);
  });
});
