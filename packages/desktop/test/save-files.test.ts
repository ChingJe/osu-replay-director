import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { OrdError } from '@ord/server';
import { createDialogFolders, rememberingDialogs } from '../src/files/dialog-folders.ts';
import { outsideOsu } from '../src/files/save-files.ts';

let root: string;
beforeEach(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), 'ord-save-files-'));
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

it('refuses a file chosen inside an osu! folder, and does not remember that folder', async () => {
  const osu = path.join(root, 'osu');
  const refuse = async (target: string) => {
    if (target.startsWith(osu)) throw new OrdError('WRITE_FAILED', 'inside an osu! folder');
  };
  let answer: string | null = path.join(osu, 'Skins', 'a.png');
  const folders = createDialogFolders(path.join(root, 'dialog-folders.json'));
  const dialogs = rememberingDialogs(folders, {
    open: async () => [],
    save: outsideOsu(async (_options: { defaultPath?: string }) => answer, { refuse }),
  });
  await expect(dialogs.save({}, 'export-thumbnail')).rejects.toMatchObject({
    code: 'WRITE_FAILED',
  });
  expect(await folders.startPath('export-thumbnail')).toBeUndefined();
  answer = path.join(root, 'a.png');
  expect(await dialogs.save({}, 'export-thumbnail')).toBe(answer);
  expect(await folders.startPath('export-thumbnail')).toBe(root);
  answer = null;
  expect(await dialogs.save({}, 'export-thumbnail')).toBeNull();
});
