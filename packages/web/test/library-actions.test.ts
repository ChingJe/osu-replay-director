/**
 * Delete and Remove link in the media library window and in the Media tab: the confirmed removal
 * is told which files really went (what it does with them is in `library-removal.test.ts`), and
 * the user what failed.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LibraryFile } from '../src/studio/media-library/model.ts';

const state = {
  trashed: [] as string[],
  failing: new Set<string>(),
  removedFromProject: [] as (readonly string[])[],
  order: [] as string[],
  /** Why the project kept the files; null when it did not. */
  problem: null as string | null,
};

vi.mock('../src/assets/trash-asset.ts', () => ({
  trashAsset: async (sha256: string) => {
    state.order.push(`trash ${sha256}`);
    if (state.failing.has(sha256)) return `Could not move ${sha256}`;
    state.trashed.push(sha256);
    return null;
  },
}));
vi.mock('../src/studio/media/library-removal.ts', () => ({
  askRemoval: async () => ({
    status: 'confirmed',
    affects: null,
    carryOut: async (remove: () => Promise<readonly string[]>) => {
      const removed = await remove();
      state.order.push('project');
      state.removedFromProject.push(removed);
      return { removed, problem: state.problem };
    },
  }),
}));
vi.mock('../src/studio/media/media-links.ts', () => ({
  copyIntoLibrary: async () => {},
  showFile: async () => {},
  forgetLinks: async (
    host: { toast(message: string, kind: string): void },
    files: { key: string }[],
  ) => {
    state.order.push('forget');
    for (const file of files) {
      if (state.failing.has(file.key)) host.toast(`Could not forget ${file.key}.`, 'error');
    }
    return files.filter((file) => !state.failing.has(file.key)).map((file) => file.key);
  },
}));
vi.mock('../src/assets/asset-catalogue.ts', () => ({ knownAssets: () => new Map() }));

const toasts: string[] = [];
vi.mock('../src/ui/toast.ts', () => ({
  showToast: (message: string) => void toasts.push(message),
}));

const { deleteFromLibrary } = await import('../src/studio/media/media-delete.ts');
const { runLibraryAction } = await import('../src/studio/media-library/actions.ts');

const file = (key: string): LibraryFile =>
  ({ key, name: `${key}.png`, storage: 'copied', copied: true, onDisk: 10 }) as LibraryFile;

const said: string[] = [];
const kinds: (string | undefined)[] = [];
const host = {
  project: null,
  say: (message: string, kind?: string) => {
    said.push(message);
    kinds.push(kind);
  },
};

beforeEach(() => {
  state.trashed = [];
  state.failing.clear();
  state.removedFromProject = [];
  state.order = [];
  state.problem = null;
  said.length = 0;
  kinds.length = 0;
  toasts.length = 0;
});

describe('library removal order', () => {
  it('trashes the files first, then takes their clips out of the project', async () => {
    await runLibraryAction(host, 'delete', [file('a'), file('b')], 0);
    expect(state.order).toEqual(['trash a', 'trash b', 'project']);
    expect(state.removedFromProject).toEqual([['a', 'b']]);
  });

  it('takes clips out only for the files that were trashed, and says what failed', async () => {
    state.failing.add('b');
    await runLibraryAction(host, 'delete', [file('a'), file('b')], 0);
    expect(state.removedFromProject).toEqual([['a']]);
    expect(said.join('\n')).toContain('1 could not be deleted');
  });

  it('removes links first too, and clips only for the links removed', async () => {
    state.failing.add('b');
    await runLibraryAction(host, 'unlink', [file('a'), file('b')], 0);
    expect(state.order).toEqual(['forget', 'project']);
    expect(state.removedFromProject).toEqual([['a']]);
    expect(said.join('\n')).toContain('1 could not be removed');
  });

  it('leaves the project alone, with its box ticked, when every operation failed', async () => {
    state.failing.add('a');
    state.failing.add('b');
    await runLibraryAction(host, 'delete', [file('a'), file('b')], 0);
    await runLibraryAction(host, 'unlink', [file('a'), file('b')], 0);
    expect(state.removedFromProject).toEqual([[], []]);
    expect(said.join('\n')).toContain('Could not move a');
  });
});

describe('what the window says of a removal, on its one line', () => {
  const KEPT = '“a.png” was not removed from the project: another version was opened.';

  it.each([
    ['delete', 'Deleted 1 file · 10 bytes freed'],
    ['unlink', 'Removed 1 link'],
  ] as const)('is what went and what did not, with why (%s)', async (action, done) => {
    state.problem = KEPT;
    await runLibraryAction(host, action, [file('a')], 0);
    expect(said).toEqual([`${done}. ${KEPT}`]);
    expect(kinds).toEqual(['error']);
  });

  it.each([
    ['delete', 'Deleted 1 file · 10 bytes freed (1 could not be deleted). Could not move b'],
    ['unlink', 'Removed 1 link (1 could not be removed). Could not forget b.'],
  ] as const)('names a file that stayed and why (%s)', async (action, line) => {
    state.failing.add('b');
    await runLibraryAction(host, action, [file('a'), file('b')], 0);
    expect(said).toEqual([line]);
    expect(kinds).toEqual(['error']);
  });

  it('tells both a file that stayed and one still in the project', async () => {
    state.failing.add('b');
    state.problem = KEPT;
    await runLibraryAction(host, 'unlink', [file('a'), file('b')], 0);
    expect(said).toEqual([`Removed 1 link (1 could not be removed). Could not forget b. ${KEPT}`]);
  });

  it('is a plain success when all of it was done', async () => {
    await runLibraryAction(host, 'delete', [file('a')], 0);
    expect(said).toEqual(['Deleted 1 file · 10 bytes freed']);
    expect(kinds).toEqual(['success']);
  });
});

describe('Delete file from library in the Media tab', () => {
  const asset = { sha256: 'a', type: 'png', name: 'a.png' } as const;

  it('tells the removal that a file the trash refused did not go', async () => {
    state.failing.add('a');
    await deleteFromLibrary({} as never, asset);
    expect(state.removedFromProject).toEqual([[]]);
    expect(toasts).toEqual(['Could not move a']);
  });

  it('says that the file went, once it did', async () => {
    await deleteFromLibrary({} as never, asset);
    expect(state.order).toEqual(['trash a', 'project']);
    expect(toasts).toEqual(['Moved “a.png” to the trash']);
  });
});
