/** "Save as thumbnail style": what its dialog says is saved is what is saved. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { newThumbnailDesign } from '@ord/core';
import { saveThumbnailStyle } from '../src/thumbnail/save-style.ts';
import { FakeElement, allOf, installFakeDom } from './fake-dom.ts';

const dialog = vi.hoisted(() => ({ body: null as unknown, close: () => {} }));
vi.mock('../src/ui/dialog.ts', () => ({
  openDialog: (options: { onClose: () => void }) => {
    const body = new FakeElement('div');
    Object.assign(dialog, { body, close: options.onClose });
    return { body, footer: new FakeElement('div'), close: options.onClose };
  },
}));

beforeEach(installFakeDom);
afterEach(() => {
  vi.unstubAllGlobals();
});

it('says that the values typed and the player’s picture and country are not saved', async () => {
  const layoutPresets = { find: () => null } as unknown as Parameters<typeof saveThumbnailStyle>[2];
  const saving = saveThumbnailStyle(
    newThumbnailDesign(),
    { title: '', description: '' },
    layoutPresets,
    null,
  );
  const [words] = allOf(dialog.body as FakeElement, 'p');
  expect(words!.textContent).toMatch(
    /values you typed and the player’s picture and country are not saved/,
  );
  dialog.close();
  await expect(saving).resolves.toBeNull();
});
