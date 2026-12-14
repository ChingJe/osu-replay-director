// The buttons of the rows of a watched folder: one action at a time (a second click while the first
// runs does nothing, the button says it is busy and keeps the focus), and the second answer
// `unsaved` of a write that was confirmed says the folder changed again and nothing was written.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { StyleFolderState } from '@ord/core';
import type { StyleLinks } from '../src/project/style-links.ts';
import { FakeElement } from './fake-dom.ts';
import { installFakeDom } from './fake-dom.ts';

const confirmed = vi.hoisted(() => ({ answer: true, calls: 0 }));
const toasts = vi.hoisted(() => [] as string[]);
vi.mock('../src/ui/confirm-dialog.ts', () => ({
  confirmDialog: async () => {
    confirmed.calls++;
    return confirmed.answer;
  },
}));
vi.mock('../src/ui/toast.ts', () => ({
  showToast: (message: string) => toasts.push(message),
}));

const { guardedButton } = await import('../src/studio/style/style-folder-attention.ts');
const { CHANGED_AGAIN, useVersionOf } = await import('../src/studio/style/style-folder-rows.ts');

beforeEach(() => {
  installFakeDom();
  vi.stubGlobal('document', {
    ...document,
    querySelector: () => null,
    body: new FakeElement('body'),
  });
  confirmed.answer = true;
  confirmed.calls = 0;
  toasts.length = 0;
});
afterEach(() => vi.unstubAllGlobals());

const asNode = (node: HTMLButtonElement): FakeElement => node as unknown as FakeElement;

describe('a button of the rows', () => {
  it('does nothing when clicked again while its action runs, says it is busy and is not disabled', async () => {
    let release!: () => void;
    let runs = 0;
    const node = asNode(
      guardedButton(
        'a'.repeat(32),
        'Stop watching',
        'folder-stop',
        () =>
          new Promise<void>((resolve) => {
            runs++;
            release = resolve;
          }),
      ),
    );
    node.click();
    node.click();
    expect(runs).toBe(1);
    expect(node.getAttribute('aria-busy')).toBe('true');
    expect(node.getAttribute('aria-disabled')).toBe('true');
    expect(node.disabled).toBe(false);
    release();
    await vi.waitFor(() => expect(node.getAttribute('aria-busy')).toBeNull());
    expect(node.getAttribute('aria-disabled')).toBeNull();
    node.click();
    expect(runs).toBe(2);
    release();
  });

  it('is busy also when the rows are drawn again while its action runs', async () => {
    let release!: () => void;
    const make = () =>
      asNode(
        guardedButton(
          'b'.repeat(32),
          'Install…',
          'folder-install',
          () =>
            new Promise<void>((resolve) => {
              release = resolve;
            }),
        ),
      );
    const first = make();
    first.click();
    const again = make();
    expect(again.getAttribute('aria-busy')).toBe('true');
    again.click();
    release();
    await vi.waitFor(() => expect(first.getAttribute('aria-busy')).toBeNull());
  });
});

function folder(shown: number): StyleFolderState {
  return { link: 'c'.repeat(32), shown } as StyleFolderState;
}

describe('Use this version', () => {
  it('says the folder changed again, and that nothing was written, when the second answer is unsaved', async () => {
    const useVersion = vi.fn(async () => 'unsaved' as const);
    const links = { useVersion, states: () => [folder(2)] } as unknown as StyleLinks;
    await useVersionOf(links, folder(2))();
    expect(useVersion).toHaveBeenCalledTimes(2);
    expect(toasts).toEqual([CHANGED_AGAIN]);
    expect(CHANGED_AGAIN).toMatch(/changed again.*nothing was written/);
  });

  it('sends the version shown when the person confirmed', async () => {
    const useVersion = vi.fn(async (_link: string, _number: number, replace: boolean) =>
      replace ? ('done' as const) : ('unsaved' as const),
    );
    let at = folder(2);
    const links = { useVersion, states: () => [at] } as unknown as StyleLinks;
    // The folder shows another version by the time the dialog is answered.
    confirmed.answer = true;
    const run = useVersionOf(links, folder(2))();
    at = folder(3);
    await run;
    expect(useVersion.mock.calls.map(([, number, replace]) => [number, replace])).toEqual([
      [2, false],
      [3, true],
    ]);
    expect(toasts).toEqual([]);
  });

  it('writes nothing when the person does not confirm', async () => {
    const useVersion = vi.fn(async () => 'unsaved' as const);
    confirmed.answer = false;
    await useVersionOf({ useVersion, states: () => [] } as unknown as StyleLinks, folder(2))();
    expect(useVersion).toHaveBeenCalledTimes(1);
  });
});
