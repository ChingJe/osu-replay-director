import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { listenFileDrops } from '../src/shell/screen/library-input.ts';

let dialogOpen: boolean;
let page: EventTarget;
let marked: Set<string>;
let dropped: File[][];

beforeEach(() => {
  dialogOpen = false;
  page = new EventTarget();
  marked = new Set();
  dropped = [];
  vi.stubGlobal('window', page);
  vi.stubGlobal('document', { querySelector: () => (dialogOpen ? {} : null) });
  const screen = { classList: marked, contains: () => false } as unknown as HTMLElement;
  Object.assign(marked, { remove: (name: string) => marked.delete(name) });
  listenFileDrops(screen, (files) => dropped.push(files), new AbortController().signal);
});
afterEach(() => vi.unstubAllGlobals());

const file = new File(['x'], 'a.osz');
function drag(type: string): { dropEffect: string; prevented: boolean } {
  const dataTransfer = { types: ['Files'], files: [file], dropEffect: 'copy' };
  const event = Object.assign(new Event(type, { cancelable: true }), { dataTransfer });
  page.dispatchEvent(event);
  return { dropEffect: dataTransfer.dropEffect, prevented: event.defaultPrevented };
}

it('takes the files dropped on the library', () => {
  drag('dragenter');
  expect(marked).toContain('is-over');
  expect(drag('dragover')).toEqual({ dropEffect: 'copy', prevented: true });
  drag('drop');
  expect(marked.size).toBe(0);
  expect(dropped).toEqual([[file]]);
});

it('refuses them while a dialog is open, without leaving the page for them', () => {
  dialogOpen = true;
  drag('dragenter');
  expect(marked.size).toBe(0);
  expect(drag('dragover')).toEqual({ dropEffect: 'none', prevented: true });
  expect(drag('drop').prevented).toBe(true);
  expect(dropped).toEqual([]);
});
