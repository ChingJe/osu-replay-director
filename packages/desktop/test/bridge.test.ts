import { describe, expect, it, vi } from 'vitest';
import type { IpcEventName } from '@ord/core';
import { createBridge } from '../src/bridge.ts';
import type { FramePorts, RendererIpc } from '../src/bridge.ts';
import type { DomFile } from '@ord/core';
import { DROP_CHANNEL, EVENT_CHANNEL, FRAME_PORT_CHANNEL, INVOKE_CHANNEL } from '../src/shared.ts';

/** Channels made of plain objects, and the tokens posted to the page. */
function fakePorts() {
  const posted: Array<{ token: string; port: unknown }> = [];
  const end = (name: string) => name as unknown as MessagePort;
  const ports: FramePorts = {
    create: () => ({ main: end('main end'), page: end('page end') }),
    toPage: (token, port) => posted.push({ token, port }),
  };
  return { ports, posted };
}

type Listener = (event: unknown, ...args: unknown[]) => void;

/** A stand-in for ipcRenderer that records listeners and can deliver messages to them. */
function fakeIpc() {
  const listeners = new Map<string, Set<Listener>>();
  const ipc: RendererIpc & { invoke: ReturnType<typeof vi.fn> } = {
    invoke: vi.fn(async () => ({ ok: true, value: 1 })),
    postMessage: vi.fn(),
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
    const bridge = createBridge(ipc, () => '', fakePorts().ports);
    expect(await bridge.invoke('app.info', {})).toEqual({ ok: true, value: 1 });
    expect(ipc.invoke).toHaveBeenCalledWith(INVOKE_CHANNEL, 'app.info', {});
  });

  it.each(['practice.start', 'practice.leave'] as const)(
    'holds the page’s other calls from %s on, and sends them in order when it is refused',
    async (change) => {
      const { ipc } = fakeIpc();
      const answers: Array<(result: unknown) => void> = [];
      ipc.invoke.mockImplementation(() => new Promise((resolve) => answers.push(resolve)));
      const dropped = (): DomFile => ({ name: 'a.osz', size: 1, type: '', lastModified: 0 });
      const bridge = createBridge(ipc, () => '/in/a.osz', fakePorts().ports);
      const sent = () => ipc.invoke.mock.calls.map(([, channel]) => channel as string);

      void bridge.invoke('app.info', {});
      const changed = bridge.invoke(change, {});
      const first = bridge.invoke('projects.list', {});
      void bridge.dropFiles([dropped()]);
      void bridge.invoke('window.closeAnswer', { answer: 'close' });
      expect(sent()).toEqual(['app.info', change, 'window.closeAnswer']);

      answers[1]!({ ok: false, error: { code: 'NO_SPACE', message: 'Full.' } });
      expect(await changed).toMatchObject({ ok: false });
      await vi.waitFor(() => expect(answers).toHaveLength(5));
      expect(sent().slice(3)).toEqual(['projects.list', 'library.dropFiles']);
      answers[3]!({ ok: true, value: ['listed'] });
      expect(await first).toEqual({ ok: true, value: ['listed'] });
    },
  );

  it('sends nothing more of a page whose services were changed', async () => {
    const { ipc } = fakeIpc();
    const bridge = createBridge(ipc, () => '', fakePorts().ports);
    await bridge.invoke('practice.start', {});
    const answered = vi.fn();
    void bridge.invoke('projects.list', {}).then(answered);
    await new Promise((resolve) => setImmediate(resolve));
    expect(ipc.invoke).toHaveBeenCalledTimes(1);
    expect(answered).not.toHaveBeenCalled();
  });

  it('passes only the payload of the subscribed event to the listener', () => {
    const { ipc, deliver } = fakeIpc();
    const bridge = createBridge(ipc, () => '', fakePorts().ports);
    const received: unknown[][] = [];
    bridge.on('library.changed', (...args: unknown[]) => received.push(args));
    deliver(EVENT_CHANNEL, 'library.changed', { kinds: ['skins'] });
    deliver(EVENT_CHANNEL, 'other.event', { kinds: ['songs'] });
    deliver('another-channel', 'library.changed', { kinds: ['songs'] });
    expect(received).toEqual([[{ kinds: ['skins'] }]]);
  });

  it('stops calling the listener once unsubscribed, and unsubscribing twice is harmless', () => {
    const { ipc, deliver, count } = fakeIpc();
    const bridge = createBridge(ipc, () => '', fakePorts().ports);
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
    const bridge = createBridge(ipc, () => '', fakePorts().ports);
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
    const bridge = createBridge(ipc, () => '', fakePorts().ports);
    const on = bridge.on as (event: unknown, listener: unknown) => () => void;
    for (const event of ['nope', '__proto__', '', 1, null]) {
      expect(() => on(event, () => {})).toThrow(TypeError);
    }
    expect(() => on('library.changed' satisfies IpcEventName, 'not a function')).toThrow(TypeError);
    expect(count(EVENT_CHANNEL)).toBe(0);
  });
});

describe('dropped files', () => {
  /** A file as a drop gives it; `path` is what `webUtils.getPathForFile` reads from it. */
  const file = (name: string): DomFile & { path: string } => ({
    name,
    size: 1,
    type: '',
    lastModified: 0,
    path: name === 'made-by-the-page' ? '' : `/in/${name}`,
  });
  const pathForFile = (dropped: DomFile) => {
    if (!('path' in dropped)) throw new TypeError('Not a File.');
    return (dropped as { path: string }).path;
  };

  it('are never reached through invoke, which cannot name their paths', async () => {
    const { ipc } = fakeIpc();
    const bridge = createBridge(ipc, pathForFile, fakePorts().ports);
    const invoke = bridge.invoke as (channel: string, request: unknown) => Promise<unknown>;
    for (const [channel, request] of [
      ['library.dropFiles', { paths: ['/etc/passwd'] }],
      ['media.dropFiles', { paths: ['/etc/passwd'], prefs: {} }],
      ['layoutPresets.dropFile', { path: '/etc/passwd' }],
    ] as const) {
      expect(await invoke(channel, request)).toMatchObject({
        ok: false,
        error: { code: 'INVALID_CALL' },
      });
    }
    expect(ipc.invoke).not.toHaveBeenCalled();
  });

  it('are sent over the drop channel by the paths the preload reads from them', async () => {
    const { ipc } = fakeIpc();
    const bridge = createBridge(ipc, pathForFile, fakePorts().ports);
    await bridge.dropFiles([file('a.osz'), file('made-by-the-page'), file('b.osr')]);
    expect(ipc.invoke).toHaveBeenCalledWith(DROP_CHANNEL, 'library.dropFiles', {
      paths: ['/in/a.osz', '/in/b.osr'],
    });
    const prefs = {
      linkMode: 'never',
      sounds: 'each',
      quality: 'balanced',
    } as const;
    await bridge.dropMediaFiles([file('a.mov'), file('made-by-the-page')], prefs);
    expect(ipc.invoke).toHaveBeenLastCalledWith(DROP_CHANNEL, 'media.dropFiles', {
      paths: ['/in/a.mov'],
      prefs,
    });
    await bridge.dropLayoutPresetFile(file('mine.ordlayout'));
    expect(ipc.invoke).toHaveBeenLastCalledWith(DROP_CHANNEL, 'layoutPresets.dropFile', {
      path: '/in/mine.ordlayout',
    });
    await bridge.dropProjectFile(file('mine.ordproject'));
    expect(ipc.invoke).toHaveBeenLastCalledWith(DROP_CHANNEL, 'projects.dropFile', {
      path: '/in/mine.ordproject',
    });
    expect(ipc.invoke).toHaveBeenCalledTimes(4);
  });

  it('send nothing for files without a path, or what is not a file', async () => {
    const { ipc } = fakeIpc();
    const bridge = createBridge(ipc, pathForFile, fakePorts().ports);
    expect(await bridge.dropFiles([file('made-by-the-page')])).toEqual({ ok: true, value: [] });
    const fake = { name: 'x', size: 1, type: '', lastModified: 0 };
    expect(await bridge.dropFiles([fake])).toEqual({ ok: true, value: [] });
    for (const dropOne of [bridge.dropLayoutPresetFile, bridge.dropProjectFile]) {
      expect(await dropOne(fake)).toMatchObject({
        ok: false,
        error: { code: 'BAD_REQUEST', message: expect.stringContaining('Save it first') },
      });
    }
    const noPrefs = {} as Parameters<typeof bridge.dropMediaFiles>[1];
    expect(await bridge.dropMediaFiles([file('made-by-the-page'), fake], noPrefs)).toEqual({
      ok: true,
      value: [],
    });
    const dropFiles = bridge.dropFiles as (files: unknown) => Promise<unknown>;
    expect(await dropFiles('/etc/passwd')).toMatchObject({ ok: false });
    const dropMedia = bridge.dropMediaFiles as (files: unknown, prefs: unknown) => Promise<unknown>;
    expect(await dropMedia('/etc/passwd', noPrefs)).toMatchObject({ ok: false });
    expect(ipc.invoke).not.toHaveBeenCalled();
  });

  it('gives the main process one end of a channel and the page the other', () => {
    const { ipc } = fakeIpc();
    const { ports, posted } = fakePorts();
    const bridge = createBridge(ipc, () => '', ports);
    bridge.openFrameChannel('token-1');
    expect(ipc.postMessage).toHaveBeenCalledWith(FRAME_PORT_CHANNEL, null, ['main end']);
    expect(posted).toEqual([{ token: 'token-1', port: 'page end' }]);
  });

  it('refuses a token that is not a short, non-empty string', () => {
    const { ipc } = fakeIpc();
    const { ports, posted } = fakePorts();
    const bridge = createBridge(ipc, () => '', ports);
    for (const token of ['', 'x'.repeat(101), 5 as unknown as string]) {
      expect(() => bridge.openFrameChannel(token)).toThrow(TypeError);
    }
    expect(ipc.postMessage).not.toHaveBeenCalled();
    expect(posted).toEqual([]);
  });
});
