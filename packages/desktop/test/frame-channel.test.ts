import { describe, expect, it } from 'vitest';
import type { IpcResult } from '@ord/core';
import { attachFrameChannel } from '../src/frame-channel.ts';
import type { FramePort } from '../src/frame-channel.ts';

/** A port that the test feeds messages and reads answers from. */
function fakePort() {
  let listener: ((event: { data: unknown }) => void) | null = null;
  const sent: unknown[] = [];
  let started = false;
  const port: FramePort = {
    on(_event, handler) {
      listener = handler;
    },
    postMessage: (message) => sent.push(message),
    start: () => {
      started = true;
    },
  };
  return {
    port,
    sent,
    started: () => started,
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
});
