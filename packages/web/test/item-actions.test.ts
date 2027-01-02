import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LibraryItemKey } from '@ord/core';
import type { IndexedReplay } from '../src/library/library-index.ts';
import { ItemActions } from '../src/shell/screen/item-actions.ts';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('deleting from the item menus', () => {
  it('lets go of the item first, then deletes it', async () => {
    const steps: string[] = [];
    const deleted = new Promise<void>((resolve) => {
      vi.stubGlobal('window', {
        ord: {
          invoke: async (channel: string, request: { items: LibraryItemKey[] }) => {
            steps.push(`${channel} ${request.items.map((item) => item.id).join(' ')}`);
            resolve();
            // No results, so that no toast (which needs a page) is shown.
            return { ok: true, value: [] };
          },
        },
      });
    });
    const actions = new ItemActions({
      confirmDelete: () => false,
      stopConfirming: () => {},
      findSet: () => undefined,
      beforeDelete: (item) => steps.push(`before ${item.kind} ${item.id}`),
      openInStudio: () => {},
      verticalVersion: () => null,
      openVertical: () => {},
      compare: () => {},
      onError: () => {},
    });
    actions.deleteSet('imported:Some Set');
    await deleted;
    expect(steps).toEqual(['before songs imported:Some Set', 'library.delete imported:Some Set']);
    // Items of the osu! folders are never deleted, nor let go of.
    actions.deleteSet('stable:Some Set');
    expect(steps).toHaveLength(2);
  });
});

describe('a replay’s menu', () => {
  const replay = (difficulty: object | null) =>
    ({ id: 'imported:abc', difficulty }) as unknown as IndexedReplay;

  it('opens the replay in the studio, first in the list', () => {
    const opened: string[] = [];
    const actions = new ItemActions({
      confirmDelete: () => false,
      stopConfirming: () => {},
      findSet: () => undefined,
      beforeDelete: () => {},
      openInStudio: (entry) => opened.push(entry.id),
      verticalVersion: () => null,
      openVertical: () => {},
      compare: () => {},
      onError: () => {},
    });
    const [first] = actions.replayMenu(replay({}));
    expect(first).toMatchObject({ name: 'open-in-studio', label: 'Open in studio' });
    expect(first?.disabled).toBeFalsy();
    first?.run({} as MouseEvent);
    expect(opened).toEqual(['imported:abc']);
  });

  it('cannot open a replay whose beatmap is not in the library', () => {
    const actions = new ItemActions({
      confirmDelete: () => false,
      stopConfirming: () => {},
      findSet: () => undefined,
      beforeDelete: () => {},
      openInStudio: () => {},
      verticalVersion: () => null,
      openVertical: () => {},
      compare: () => {},
      onError: () => {},
    });
    expect(actions.replayMenu(replay(null))[0]?.disabled).toBe(true);
  });

  it('makes a vertical version, or opens the one the replay has when the menu opens', () => {
    const asked: (string | null)[] = [];
    let id: string | null = null;
    const actions = new ItemActions({
      confirmDelete: () => false,
      stopConfirming: () => {},
      findSet: () => undefined,
      beforeDelete: () => {},
      openInStudio: () => {},
      verticalVersion: () => id,
      openVertical: (_, version) => asked.push(version),
      compare: () => {},
      onError: () => {},
    });
    const item = (difficulty: object | null = {}) =>
      actions.replayMenu(replay(difficulty)).find(({ name }) => name === 'vertical-version')!;
    expect(item().label).toBe('Make vertical version');
    item().run({} as MouseEvent);
    id = 'tall';
    expect(item().label).toBe('Open vertical version');
    item().run({} as MouseEvent);
    expect(asked).toEqual([null, 'tall']);
    expect(item(null).disabled).toBe(true);
  });

  it('compares the replay with another, after the versions and before the files', () => {
    const compared: string[] = [];
    const actions = new ItemActions({
      confirmDelete: () => false,
      stopConfirming: () => {},
      findSet: () => undefined,
      beforeDelete: () => {},
      openInStudio: () => {},
      verticalVersion: () => null,
      openVertical: () => {},
      compare: (entry) => compared.push(entry.id),
      onError: () => {},
    });
    const menu = actions.replayMenu(replay({}));
    expect(menu.map(({ name }) => name)).toEqual([
      'open-in-studio',
      'vertical-version',
      'compare',
      'show-in-folder',
      'delete',
    ]);
    const compare = menu[2]!;
    expect(compare).toMatchObject({ label: 'Compare with…', separated: true });
    compare.run({} as MouseEvent);
    expect(compared).toEqual(['imported:abc']);
    expect(actions.replayMenu(replay(null))[2]?.disabled).toBe(true);
  });
});
