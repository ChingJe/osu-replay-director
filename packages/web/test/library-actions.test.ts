/**
 * Delete and Remove link in the media library window: the files are dealt with first, and the
 * project's clips go only for the files that really went.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LibraryFile } from '../src/studio/media-library/library-model.ts';

const state = {
  trashed: [] as string[],
  failing: new Set<string>(),
  removedFromProject: [] as (readonly string[] | undefined)[],
  order: [] as string[],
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
    removeFromProject: (only?: readonly string[]) => {
      state.order.push('project');
      state.removedFromProject.push(only);
      return null;
    },
  }),
}));
vi.mock('../src/studio/media/media-links.ts', () => ({
  copyIntoLibrary: async () => {},
  showFile: async () => {},
  forgetLinks: async (_host: unknown, files: { key: string }[]) => {
    state.order.push('forget');
    return files.filter((file) => !state.failing.has(file.key)).map((file) => file.key);
  },
}));
vi.mock('../src/assets/asset-catalogue.ts', () => ({ knownAssets: () => new Map() }));

const { runLibraryAction } = await import('../src/studio/media-library/library-actions.ts');

const file = (key: string): LibraryFile =>
  ({ key, name: `${key}.png`, storage: 'copied', copied: true, onDisk: 10 }) as LibraryFile;

const said: string[] = [];
const host = { project: null, say: (message: string) => void said.push(message) };

beforeEach(() => {
  state.trashed = [];
  state.failing.clear();
  state.removedFromProject = [];
  state.order = [];
  said.length = 0;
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
    expect(state.removedFromProject).toEqual([]);
    expect(said.join('\n')).toContain('Could not move a');
  });
});
