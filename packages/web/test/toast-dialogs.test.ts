/** Toasts while a modal dialog is open: what lies outside it takes no input. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ExportQueueItem } from '@ord/core';
import { QueueFailures } from '../src/export-ui/queue-failures.ts';
import { openMoveDialog } from '../src/shell/screen/library-dialogs.ts';
import { blockInput } from '../src/ui/block-input.ts';
import { openDialog } from '../src/ui/dialog.ts';
import { setToastSlot, showToast } from '../src/ui/toast.ts';
import { FakeElement, allOf, installFakeDom } from './fake-dom.ts';

/** Lets the dialogs that were closed tell of it. */
const settled = (): Promise<void> => Promise.resolve();
const openNames = (): (string | null)[] =>
  allOf(FakeElement.body, 'dialog[open]').map((dialog) => dialog.getAttribute('data-dialog'));
/** The dialog a toast is in, or `page`. */
const placeOf = (text: string): string | null => {
  const toast = allOf(FakeElement.body, '.toast').find((one) => one.textContent.includes(text))!;
  return toast.closest('dialog')?.getAttribute('data-dialog') ?? 'page';
};
const press = (label: string): void =>
  allOf(FakeElement.body, '[data-toast-action]')
    .find((button) => button.textContent === label)!
    .click();

let answerMove: () => void;

beforeEach(() => {
  vi.useFakeTimers();
  installFakeDom();
  Object.assign(document, { hasFocus: () => true });
  vi.stubGlobal('window', {
    setTimeout: (run: () => void, ms: number) => setTimeout(run, ms),
    clearTimeout: (id: number) => clearTimeout(id),
    addEventListener: () => {},
    removeEventListener: () => {},
    ord: {
      on: () => () => {},
      invoke: (name: string) =>
        new Promise((_, reject) => {
          if (name === 'library.resetLocation') answerMove = () => reject(new Error('no'));
        }),
    },
  });
});

afterEach(async () => {
  setToastSlot(null);
  vi.runAllTimers();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('the toasts while a dialog is open', () => {
  it('are in the dialog on top, and on the page again when the last one is closed', async () => {
    showToast('Saved.');
    expect(placeOf('Saved')).toBe('page');
    const below = openDialog({ title: 'Below', name: 'below' });
    expect(placeOf('Saved')).toBe('below');
    const top = openDialog({ title: 'Top', name: 'top' });
    expect(placeOf('Saved')).toBe('top');
    showToast('Copied.');
    expect(placeOf('Copied')).toBe('top');
    top.close();
    await settled();
    expect([placeOf('Saved'), placeOf('Copied')]).toEqual(['below', 'below']);
    below.close();
    await settled();
    expect([placeOf('Saved'), placeOf('Copied')]).toEqual(['page', 'page']);
    expect(allOf(FakeElement.body, '.toast-region')).toHaveLength(1);
  });

  it('are on the page when shown just after a dialog was closed', () => {
    openDialog({ title: 'Top', name: 'top' }).close();
    showToast('Saved.');
    expect(placeOf('Saved')).toBe('page');
  });

  it('are taken out of the top bar, where they could not be pressed', async () => {
    const slot = new FakeElement('div');
    FakeElement.body.append(slot);
    setToastSlot(slot as unknown as HTMLElement);
    const undo = vi.fn();
    showToast('Removed.', 'info', { action: { label: 'Undo', run: undo } });
    expect(slot.childElementCount).toBe(1);
    const { close } = openDialog({ title: 'Top', name: 'top' });
    expect(slot.childElementCount).toBe(0);
    expect(placeOf('Removed')).toBe('top');
    close();
    await settled();
    expect(slot.childElementCount).toBe(1);
    press('Undo');
    expect(undo).toHaveBeenCalledOnce();
  });

  it('go back to the top bar without the one that was just dismissed', async () => {
    const slot = new FakeElement('div');
    FakeElement.body.append(slot);
    setToastSlot(slot as unknown as HTMLElement);
    const { close } = openDialog({ title: 'Top', name: 'top' });
    showToast('Removed.', 'info', { action: { label: 'Undo', run: () => {} } });
    showToast('Copied.').dismiss();
    close();
    await settled();
    expect(slot.textContent).toContain('Removed.');
    expect(slot.textContent).not.toContain('Copied.');
  });

  it('go on with their time when moved away from under the pointer', () => {
    showToast('Saved.');
    const toast = allOf(FakeElement.body, '.toast')[0]!;
    Object.assign(toast.querySelector('.msg')!, { scrollWidth: 1, clientWidth: 1 });
    toast.dispatch('pointerenter');
    openDialog({ title: 'Top', name: 'top' });
    vi.advanceTimersByTime(4500);
    expect(allOf(FakeElement.body, '.toast')).toHaveLength(0);
  });
});

describe('a toast under the pointer', () => {
  it('stays there when another one is shown', () => {
    showToast('Saved.');
    const toast = allOf(FakeElement.body, '.toast')[0]!;
    Object.assign(toast.querySelector('.msg')!, { scrollWidth: 1, clientWidth: 1 });
    toast.dispatch('pointerenter');
    showToast('Copied.');
    vi.advanceTimersByTime(4500);
    expect(allOf(FakeElement.body, '.toast .msg').map((text) => text.textContent)).toEqual([
      'Saved.',
    ]);
  });
});

describe('Show of a failed export while a dialog is open', () => {
  let opened: string[];
  let uncovered: number;

  /** Fails an export, whose notice is shown. */
  function fail(): void {
    const failures = new QueueFailures();
    opened = [];
    uncovered = 0;
    failures.uncover = () => uncovered++;
    failures.opensWith((id) => opened.push(id));
    for (const state of ['running', 'failed'])
      failures.changed({
        items: [{ id: 'a', title: 'Song', state, error: null }] as unknown as ExportQueueItem[],
        paused: false,
      });
  }

  it('closes the dialogs as their Cancel does and opens the queue', async () => {
    const closed: string[] = [];
    for (const name of ['below', 'top'])
      openDialog({ title: name, name, onClose: () => closed.push(name) });
    fail();
    expect(placeOf('Song')).toBe('top');
    press('Show');
    expect(openNames()).toEqual([]);
    expect([opened, uncovered]).toEqual([['a'], 1]);
    await settled();
    expect(closed).toEqual(['top', 'below']);
    vi.advanceTimersByTime(500);
    expect(allOf(FakeElement.body, '.toast')).toHaveLength(0);
  });

  it('leaves a dialog that cannot be left just then, and stays with it', async () => {
    const unblock = blockInput('Opening the library…');
    fail();
    press('Show');
    expect(openNames()).toEqual(['busy']);
    expect([opened, uncovered]).toEqual([[], 0]);
    expect(placeOf('Song')).toBe('busy');
    expect(allOf(FakeElement.body, '.toast.is-leaving')).toHaveLength(0);
    unblock();
    await settled();
    expect(placeOf('Song')).toBe('page');
    press('Show');
    expect(opened).toEqual(['a']);
  });

  it('leaves the library’s dialog only when no move is running', async () => {
    openMoveDialog({ prepare: () => {}, onFinished: () => {}, reset: true });
    fail();
    press('Show');
    expect(openNames()).toEqual(['library-location']);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    answerMove();
    await vi.advanceTimersByTimeAsync(0);
    press('Show');
    expect(openNames()).toEqual([]);
    expect(opened).toEqual(['a']);
  });
});
