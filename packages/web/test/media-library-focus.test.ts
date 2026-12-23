/**
 * The focus goes back to where an action of the media library window was asked from as soon as
 * the action ends, and stays wherever it goes while who uses the files is still being read.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { FakeElement, installFakeDom } from './fake-dom.ts';

const SHA = 'a'.repeat(64);
const ASSET = { sha256: SHA, type: 'wav', name: 'hit.wav', bytes: 1, addedAt: 0 };
const UNUSED = { sha256: 'b'.repeat(64), name: 'old.wav', bytes: 1, linked: false };

vi.mock('../src/project/asset-keep.ts', () => ({
  judgeLibrary: () => Promise.resolve({ files: [UNUSED], kept: new Map(), held: new Set() }),
  removeUnusedAssets: () =>
    Promise.resolve({ stayed: new Set(), moved: 1, links: 0, used: 0, problem: null }),
}));

let holdUsage: boolean;
let answerUsage: () => void;

const find = (selector: string): FakeElement => FakeElement.body.querySelector(selector)!;
const settle = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

beforeEach(async () => {
  vi.resetModules();
  installFakeDom();
  vi.stubGlobal('Element', FakeElement);
  vi.stubGlobal('HTMLInputElement', class {});
  holdUsage = false;
  const invoke = async (channel: string) => {
    if (channel === 'assets.list') return { ok: true, value: [ASSET] };
    if (channel === 'assets.usage') {
      if (holdUsage) await new Promise<void>((resolve) => (answerUsage = resolve));
      return { ok: true, value: [] };
    }
    if (channel === 'library.problem') return { ok: true, value: null };
    return { ok: true, value: [] };
  };
  vi.stubGlobal('window', {
    ord: { invoke, on: () => () => {} },
    addEventListener: () => {},
    removeEventListener: () => {},
    setTimeout,
    clearTimeout,
    setInterval: () => 0,
    clearInterval: () => {},
  });
  const { openMediaLibrary } = await import('../src/studio/media-library/media-library-window.ts');
  openMediaLibrary({ project: null });
  await settle();
  holdUsage = true;
});

afterEach(() => vi.unstubAllGlobals());

it('gives the row the focus back when the action ends, and leaves it where it goes next', async () => {
  const row = find('[data-library-file]');
  row.dispatch('mousedown', { button: 0 });
  row.focus();
  find('[data-library-action="show"]').click();
  // As a question does, which takes the focus while the action runs.
  row.blur();
  await settle();
  expect(document.activeElement).toBe(row);
  row.blur();
  answerUsage();
  await settle();
  expect(document.activeElement).toBeNull();
});

it('gives "Remove unused files…" the focus back before who uses the files is read again', async () => {
  const button = find('[data-library-unused]');
  button.focus();
  button.click();
  // A button that is switched off loses the focus to the page.
  document.body.focus();
  await settle();
  find('[data-dialog="library-unused"] [data-action="confirm"]').click();
  // The closed question leaves the focus on the page.
  document.body.focus();
  await settle();
  expect(document.activeElement).toBe(button);
  button.blur();
  document.body.focus();
  answerUsage();
  await settle();
  expect(document.activeElement).toBe(document.body);
});
