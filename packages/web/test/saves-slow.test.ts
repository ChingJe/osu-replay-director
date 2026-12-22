/** What is refused while a write takes long, and what the user is told: there is nothing to fix. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { removeUnusedAssets } from '../src/project/asset-keep.ts';
import { flushProjects, saveProject } from '../src/project/project-files.ts';
import { exportProject } from '../src/shell/projects/export-project-dialog.ts';
import { switchLibrary } from '../src/ui/library-use-dialog.ts';
import { ID_A, META } from './project-files-fake.ts';

const toasts: string[] = [];
vi.mock('../src/ui/toast.ts', () => ({ showToast: (message: string) => toasts.push(message) }));
vi.mock('../src/ui/block-input.ts', () => ({ blockInput: () => () => {} }));

const SLOW = 'Your changes are still being saved. Try again in a moment.';
let answer: () => void;

beforeEach(() => {
  vi.useFakeTimers();
  toasts.length = 0;
  const invoke = async (channel: string) => {
    if (channel === 'projects.save') await new Promise<void>((resolve) => (answer = resolve));
    return { ok: true, value: null };
  };
  vi.stubGlobal('window', { ord: { invoke }, addEventListener: () => {} });
  saveProject(ID_A, META, { edited: true }, false);
});
afterEach(async () => {
  answer();
  await flushProjects();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it.each([
  ['clear the unused files', () => removeUnusedAssets([])],
  ['open another library', () => switchLibrary(async () => {})],
  ['export a project', () => exportProject({ id: ID_A, meta: META })],
])('says after 5 seconds to try again in a moment when asked to %s', async (_, ask) => {
  void ask().catch((error: Error) => toasts.push(error.message));
  await vi.advanceTimersByTimeAsync(5000);
  expect(toasts).toEqual([SLOW]);
});
