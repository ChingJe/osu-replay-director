/** What the library knows of a replay's vertical versions while another tab than Projects is shown. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { StudioProject } from '../src/project/project.ts';
import type { IndexedReplay } from '../src/library/library-index.ts';
import { LibraryProjects } from '../src/shell/projects/library-projects.ts';
import { installFakeDom } from './fake-dom.ts';
import { ID_A, ID_B, META, page } from './project-files-fake.ts';

const HASH = 'ab'.repeat(16);
const REPLAY = { id: `imported:${HASH}` } as IndexedReplay;
const settle = () => new Promise((resolve) => setImmediate(resolve));

beforeEach(() => {
  installFakeDom();
  vi.stubGlobal('IntersectionObserver', class {});
});
afterEach(() => vi.unstubAllGlobals());

it('is the vertical version edited last, as the library has it now', async () => {
  const fake = page();
  vi.stubGlobal('window', (globalThis as { window?: unknown }).window);
  const add = (id: string, at: number, shape?: 'vertical'): void => {
    fake.files.set(id, { timeline: { shape } } as unknown as StudioProject);
    fake.metas.set(id, { ...META, name: id, plays: [{ kind: 'replay', hash: HASH }] });
    fake.saved.set(id, at);
  };
  add(ID_A, 5);
  const projects = new LibraryProjects({
    index: () => ({ sets: [], replays: [] }),
    onSelect: () => {},
    play: () => {},
    onProblem: () => {},
    onError: () => {},
    deleting: { confirmDelete: () => true, stopConfirming: () => {}, exporting: () => false },
  });
  expect(projects.verticalVersion(REPLAY)).toBeNull();
  await settle();
  expect(projects.verticalVersion(REPLAY)).toBeNull();
  add(ID_B, 1, 'vertical');
  fake.emit('projects.changed');
  await settle();
  expect(projects.verticalVersion(REPLAY)).toBe(ID_B);
  expect(projects.verticalVersion({ id: `stable:${HASH}` } as IndexedReplay)).toBe(ID_B);
  expect(
    projects.verticalVersion({ id: `imported:${'0'.repeat(32)}` } as IndexedReplay),
  ).toBeNull();
  projects.dispose();
});
