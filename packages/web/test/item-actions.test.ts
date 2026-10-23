import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LibraryItemKey } from '@ord/core';
import { ItemActions } from '../src/shell/item-actions.ts';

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
