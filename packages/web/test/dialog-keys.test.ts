/** The keys pressed while a modal dialog is open and the focus is on the page, not in the dialog. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { listenToWindow } from '../src/play/playback-events.ts';
import type { PlayContext } from '../src/play/playback-types.ts';
import { openDialog } from '../src/ui/dialog.ts';
import { FakeElement, fireOnDocument, installFakeDom } from './fake-dom.ts';

type Listener = (event: object) => void;

const onWindow = new Map<string, Listener[]>();

/** Presses the key `code` on `target`; whether the page took it from the browser. */
function press(code: string, target: FakeElement = FakeElement.body, more: object = {}): boolean {
  let taken = false;
  const event = {
    code,
    key: code,
    target,
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
    metaKey: false,
    repeat: false,
    preventDefault: () => (taken = true),
    ...more,
  };
  for (const listener of onWindow.get('keydown') ?? []) listener(event);
  return taken;
}

beforeEach(() => {
  onWindow.clear();
  installFakeDom();
  vi.stubGlobal('window', {
    addEventListener: (type: string, listener: Listener) =>
      onWindow.set(type, [...(onWindow.get(type) ?? []), listener]),
  });
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe(): void {}
      disconnect(): void {}
    },
  );
});
afterEach(() => vi.unstubAllGlobals());

describe('the player’s keys', () => {
  function player() {
    const run = vi.fn();
    const exported = vi.fn(async () => {});
    listenToWindow(
      {
        controller: { run },
        fullScreen: { subscribe: () => () => {} },
        chrome: { stage: new FakeElement('div') },
        signal: new AbortController().signal,
        wake: () => {},
      } as unknown as PlayContext,
      exported,
    );
    return { run, exported };
  }

  it('are left to the dialog that is open, wherever the focus is', () => {
    const { run, exported } = player();
    const { dialog, close } = openDialog({ title: 'Files', name: 'files' });
    const places = [FakeElement.body, dialog as unknown as FakeElement];
    for (const target of places) {
      for (const code of ['Escape', 'Space', 'ArrowLeft', 'Digit1', 'KeyH']) {
        expect(press(code, target), code).toBe(false);
      }
    }
    press('KeyE', FakeElement.body, { ctrlKey: true });
    expect(run).not.toHaveBeenCalled();
    expect(exported).not.toHaveBeenCalled();
    close();
    expect(press('Escape')).toBe(true);
    expect(run).toHaveBeenCalledExactlyOnceWith({ type: 'back' });
  });

  it('do not leave the player at an Esc still held down since it closed a dialog', () => {
    const { run } = player();
    press('Escape', FakeElement.body, { repeat: true });
    expect(run).not.toHaveBeenCalled();
    press('ArrowLeft', FakeElement.body, { repeat: true });
    expect(run).toHaveBeenCalledOnce();
  });
});

describe('a dialog that may not be closed now', () => {
  const pressEscape = (): boolean => fireOnDocument('keydown', { key: 'Escape' });

  it('keeps Esc from the browser, which would close it at the second', () => {
    let done = false;
    const { close } = openDialog({ title: 'Moving', name: 'moving', canClose: () => done });
    expect(pressEscape()).toBe(true);
    expect(fireOnDocument('keydown', { key: 'a' })).toBe(false);
    const top = openDialog({ title: 'Top', name: 'top' });
    expect(pressEscape()).toBe(false);
    top.close();
    expect(top.dialog.open).toBe(false);
    done = true;
    expect(pressEscape()).toBe(false);
    close();
  });

  it('is not asked when something in it took the key', () => {
    const canClose = vi.fn(() => false);
    openDialog({ title: 'Writing', name: 'writing', canClose });
    fireOnDocument('keydown', { key: 'Escape', defaultPrevented: true });
    expect(canClose).not.toHaveBeenCalled();
  });
});
