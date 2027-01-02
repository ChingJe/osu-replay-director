/** A Save as… or Save a copy as… that is told as failed is tried again under the id its dialog chose. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ProjectSummary } from '@ord/core';
import type { VersionFile } from '../src/studio/versions/file-host.ts';
import { askSaveAs } from '../src/studio/versions/version-actions.ts';
import { LibraryProjects } from '../src/shell/projects/library-projects.ts';
import type { DropdownItem } from '../src/ui/dropdown.ts';
import { FakeElement, allOf, installFakeDom } from './fake-dom.ts';
import { ID_A, META } from './project-files-fake.ts';

const dialogs = vi.hoisted(() => ({
  open: [] as { body: unknown; footer: unknown; close(): void }[],
}));
vi.mock('../src/ui/dialog.ts', async (original) => ({
  ...(await original<object>()),
  openDialog: (options: { onClose?: () => void }) => {
    const dialog = new FakeElement('div');
    FakeElement.body.append(dialog);
    const shown = {
      dialog,
      body: new FakeElement('div'),
      footer: new FakeElement('div'),
      close: () => {
        dialog.remove();
        options.onClose?.();
      },
    };
    dialogs.open.push(shown);
    return shown;
  },
}));
vi.mock('../src/ui/toast.ts', () => ({ showToast: () => ({ dismiss: () => {} }) }));

const FIELD = { value: '', select: () => {} };
const settle = () => new Promise((resolve) => setImmediate(resolve));

beforeEach(() => {
  installFakeDom();
  // What the fake elements lack of a text field.
  for (const [key, value] of Object.entries(FIELD)) {
    Object.defineProperty(FakeElement.prototype, key, {
      value,
      writable: true,
      configurable: true,
    });
  }
  vi.stubGlobal('IntersectionObserver', class {});
  dialogs.open.length = 0;
});
afterEach(() => {
  for (const key of Object.keys(FIELD)) Reflect.deleteProperty(FakeElement.prototype, key);
  vi.unstubAllGlobals();
});

/** Types `name` in the dialog shown last and confirms it; resolves once the answer came. */
async function confirm(name: string): Promise<void> {
  const { body, footer } = dialogs.open.at(-1)!;
  const field = allOf(body as FakeElement, '[data-field="version-name"]')[0]!;
  Object.assign(field, { value: name });
  field.dispatch('input');
  allOf(footer as FakeElement, '[data-action="confirm"]')[0]!.click();
  await settle();
}

const LOST = Object.assign(new Error('The project was not saved.'), { code: 'WRITE_FAILED' });

it('saves as under one id in a dialog, whose name may change, and another id in the next', async () => {
  const tried: [string, string][] = [];
  let fails = 1;
  const file: VersionFile = {
    id: () => ID_A,
    name: () => 'Song',
    versions: async () => [],
    saveAs: async (name, id) => {
      tried.push([name, id]);
      if (fails-- > 0) throw LOST;
    },
    rename: async () => {},
    ask: () => () => true,
    switchTo: async () => true,
    shape: () => 'horizontal',
    hasPlaysOf: () => true,
    createVertical: async () => null,
    startHorizontal: async () => true,
    stay: () => {},
    play: () => ({ title: 'Song', subtitle: 'Auto' }),
  };
  const first = askSaveAs(file, () => {});
  await settle();
  await confirm('Song 2');
  await confirm('Song two');
  await first;
  const second = askSaveAs(file, () => {});
  await settle();
  await confirm('Song 3');
  await second;
  expect(tried.map(([name]) => name)).toEqual(['Song 2', 'Song two', 'Song 3']);
  const [[, a], [, b], [, c]] = tried as [[string, string], [string, string], [string, string]];
  expect(b).toBe(a);
  expect(c).not.toBe(a);
});

it('copies under one id in a dialog, and another id in the next', async () => {
  const listed: ProjectSummary[] = [
    { id: ID_A, meta: META, modifiedAt: 1, bytes: 1, damaged: false },
  ];
  const copies: { name: string; copyId: string }[] = [];
  let fails = 1;
  const ord = {
    invoke: async (channel: string, request: { name: string; copyId: string }) => {
      if (channel === 'projects.list') return { ok: true, value: listed };
      if (channel !== 'projects.duplicate') throw new Error(channel);
      copies.push({ name: request.name, copyId: request.copyId });
      if (fails-- > 0) return { ok: false, error: { code: 'WRITE_FAILED', message: 'lost' } };
      return { ok: true, value: { ...listed[0]!, id: request.copyId } };
    },
    on: () => () => {},
  };
  vi.stubGlobal('window', { ord, addEventListener: () => {} });
  const projects = new LibraryProjects({
    index: () => ({ sets: [], replays: [] }),
    onSelect: () => {},
    play: () => {},
    onProblem: () => {},
    onError: () => {},
    deleting: { confirmDelete: () => true, stopConfirming: () => {}, exporting: () => false },
  });
  const copy = (): void => {
    const items = (projects as unknown as { menu(p: ProjectSummary): DropdownItem[] }).menu(
      listed[0]!,
    );
    items.find((item) => item.name === 'copy-project')!.run({} as MouseEvent);
  };
  copy();
  await confirm('Song 2');
  await confirm('Song two');
  copy();
  await confirm('Song 3');
  projects.dispose();
  expect(copies.map(({ name }) => name)).toEqual(['Song 2', 'Song two', 'Song 3']);
  expect(copies[1]!.copyId).toBe(copies[0]!.copyId);
  expect(copies[2]!.copyId).not.toBe(copies[0]!.copyId);
});
