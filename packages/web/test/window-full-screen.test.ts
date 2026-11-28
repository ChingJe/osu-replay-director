/** The window's full screen as the page follows it: asked once, then kept by the main process's events. */
import { describe, expect, it, vi } from 'vitest';
import type { IpcResult, OrdBridge } from '@ord/core';
import { WindowFullScreen } from '../src/window-full-screen.ts';
import { nextTurn } from '../../../test-support/timing.ts';

type Bridge = Pick<OrdBridge, 'invoke' | 'on'>;

/** A bridge whose first `window.isFullScreen` answer waits for `answer`. */
function fakeBridge() {
  let announce: (payload: { on: boolean }) => void = () => {};
  let answer: (on: boolean) => void = () => {};
  const asked: Array<[string, unknown]> = [];
  const bridge = {
    invoke: vi.fn((channel: string, request: unknown) => {
      asked.push([channel, request]);
      if (channel === 'window.isFullScreen') {
        return new Promise<IpcResult<boolean>>((resolve) => {
          answer = (on) => resolve({ ok: true, value: on });
        });
      }
      return Promise.resolve({ ok: true, value: null });
    }),
    on: vi.fn((_event: string, listener: (payload: { on: boolean }) => void) => {
      announce = listener;
      return () => {};
    }),
  } as unknown as Bridge;
  return {
    bridge,
    asked,
    announce: (on: boolean) => announce({ on }),
    answer: (on: boolean) => answer(on),
  };
}

const settle = () => nextTurn();

describe('the window full screen', () => {
  it('starts from the answer, then follows the events', async () => {
    const { bridge, announce, answer } = fakeBridge();
    const state = new WindowFullScreen(bridge);
    const heard: boolean[] = [];
    state.subscribe((on) => heard.push(on));
    expect(state.isOn).toBe(false);
    answer(true);
    await settle();
    expect(state.isOn).toBe(true);
    announce(false);
    announce(false);
    expect([state.isOn, heard]).toEqual([false, [true, false]]);
  });

  it('ignores an answer older than an event', async () => {
    const { bridge, announce, answer } = fakeBridge();
    const state = new WindowFullScreen(bridge);
    announce(true);
    answer(false);
    await settle();
    expect(state.isOn).toBe(true);
  });

  it('asks the main process to change it, and waits for the event to change', () => {
    const { bridge, asked, announce } = fakeBridge();
    const state = new WindowFullScreen(bridge);
    state.toggle();
    expect(asked.at(-1)).toEqual(['window.setFullScreen', { on: true }]);
    expect(state.isOn).toBe(false);
    announce(true);
    state.toggle();
    expect(asked.at(-1)).toEqual(['window.setFullScreen', { on: false }]);
  });

  it('is never on without the bridge', () => {
    const state = new WindowFullScreen(undefined);
    state.set(true);
    expect(state.isOn).toBe(false);
  });
});
