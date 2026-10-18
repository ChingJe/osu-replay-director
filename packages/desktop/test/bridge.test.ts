import { describe, expect, it, vi } from 'vitest';
import type { IpcEventName } from '@ord/core';
import { createBridge } from '../src/bridge.ts';
import type { RendererIpc } from '../src/bridge.ts';
import { EVENT_CHANNEL, INVOKE_CHANNEL } from '../src/shared.ts';

type Listener = (event: unknown, ...args: unknown[]) => void;

/** A stand-in for ipcRenderer that records listeners and can deliver messages to them. */
function fakeIpc() {
  const listeners = new Map<string, Set<Listener>>();
  const ipc: RendererIpc & { invoke: ReturnType<typeof vi.fn> } = {
    invoke: vi.fn(async () => ({ ok: true, value: 1 })),
    on(channel, listener) {
      const set = listeners.get(channel) ?? new Set();
      set.add(listener);
      listeners.set(channel, set);
    },
    removeListener(channel, listener) {
      listeners.get(channel)?.delete(listener);
    },
  };
  const deliver = (channel: string, ...args: unknown[]): void => {
    const electronEvent = { sender: 'ipcRenderer, which the page must never see' };
    for (const listener of listeners.get(channel) ?? []) listener(electronEvent, ...args);
  };
  const count = (channel: string): number => listeners.get(channel)?.size ?? 0;
  return { ipc, deliver, count };
}

describe('the preload bridge', () => {
  it('sends invoke calls over the single invoke channel', async () => {
    const { ipc } = fakeIpc();
    const bridge = createBridge(ipc, () => '');
    expect(await bridge.invoke('app.info', {})).toEqual({ ok: true, value: 1 });
    expect(ipc.invoke).toHaveBeenCalledWith(INVOKE_CHANNEL, 'app.info', {});
  });

  it('passes only the payload of the subscribed event to the listener', () => {
    const { ipc, deliver } = fakeIpc();
    const bridge = createBridge(ipc, () => '');
    const received: unknown[][] = [];
    bridge.on('library.changed', (...args: unknown[]) => received.push(args));
    deliver(EVENT_CHANNEL, 'library.changed', { kinds: ['skins'] });
    deliver(EVENT_CHANNEL, 'other.event', { kinds: ['songs'] });
    deliver('another-channel', 'library.changed', { kinds: ['songs'] });
    expect(received).toEqual([[{ kinds: ['skins'] }]]);
  });

  it('stops calling the listener once unsubscribed, and unsubscribing twice is harmless', () => {
    const { ipc, deliver, count } = fakeIpc();
    const bridge = createBridge(ipc, () => '');
    const listener = vi.fn();
    const unsubscribe = bridge.on('library.changed', listener);
    expect(count(EVENT_CHANNEL)).toBe(1);
    unsubscribe();
    unsubscribe();
    expect(count(EVENT_CHANNEL)).toBe(0);
    deliver(EVENT_CHANNEL, 'library.changed', { kinds: ['songs'] });
    expect(listener).not.toHaveBeenCalled();
  });

  it('still calls the other listeners when one throws', () => {
    const { ipc, deliver } = fakeIpc();
    const bridge = createBridge(ipc, () => '');
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const later = vi.fn();
    bridge.on('library.changed', () => {
      throw new Error('broken listener');
    });
    bridge.on('library.changed', later);
    expect(() => deliver(EVENT_CHANNEL, 'library.changed', { kinds: ['songs'] })).not.toThrow();
    expect(later).toHaveBeenCalledWith({ kinds: ['songs'] });
    expect(error).toHaveBeenCalledTimes(1);
    error.mockRestore();
  });

  it('rejects unknown events and listeners that are not functions', () => {
    const { ipc, count } = fakeIpc();
    const bridge = createBridge(ipc, () => '');
    const on = bridge.on as (event: unknown, listener: unknown) => () => void;
    for (const event of ['nope', '__proto__', '', 1, null]) {
      expect(() => on(event, () => {})).toThrow(TypeError);
    }
    expect(() => on('library.changed' satisfies IpcEventName, 'not a function')).toThrow(TypeError);
    expect(count(EVENT_CHANNEL)).toBe(0);
  });
});
