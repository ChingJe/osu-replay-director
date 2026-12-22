import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DialogFolders, DialogPurpose } from '../src/files/dialog-folders.ts';
import { createDialogFolders, rememberingDialogs } from '../src/files/dialog-folders.ts';

let root: string;
let file: string;
let folderA: string;
let folderB: string;

beforeEach(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), 'ord-dialog-folders-'));
  file = path.join(root, 'settings', 'dialog-folders.json');
  folderA = path.join(root, 'a');
  folderB = path.join(root, 'b');
  await mkdir(folderA);
  await mkdir(folderB);
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe('the remembered dialog folders', () => {
  it('has no folder before one is remembered', async () => {
    const folders = createDialogFolders(file);
    expect(await folders.startPath('add-media')).toBeUndefined();
    expect(await folders.startPath('export-thumbnail', 'cover.png')).toBeUndefined();
  });

  it('remembers the folder of the file chosen, with the suggested name joined to it', async () => {
    const folders = createDialogFolders(file);
    await folders.remember('export-thumbnail', path.join(folderA, 'cover.png'));
    expect(await folders.startPath('export-thumbnail')).toBe(folderA);
    expect(await folders.startPath('export-thumbnail', 'next.png')).toBe(
      path.join(folderA, 'next.png'),
    );
  });

  it('opens in the default folder of a purpose, made when missing, until one is chosen', async () => {
    const fallback = path.join(root, 'videos', 'app');
    const folders = createDialogFolders(file, { 'export-thumbnail': fallback });
    expect(await folders.startPath('export-thumbnail', 'cover.png')).toBe(
      path.join(fallback, 'cover.png'),
    );
    expect((await stat(fallback)).isDirectory()).toBe(true);
    // Other purposes have no default.
    expect(await folders.startPath('add-media')).toBeUndefined();
    await folders.remember('export-thumbnail', path.join(folderA, 'mine.png'));
    expect(await folders.startPath('export-thumbnail')).toBe(folderA);
    // A remembered folder that is gone falls back to the default again.
    await rm(folderA, { recursive: true });
    expect(await folders.startPath('export-thumbnail')).toBe(fallback);
  });

  it('leaves the choice to the system when the default folder cannot be made', async () => {
    const blocked = path.join(root, 'blocked');
    await writeFile(blocked, '');
    const folders = createDialogFolders(file, { 'export-thumbnail': path.join(blocked, 'x') });
    expect(await folders.startPath('export-thumbnail', 'cover.png')).toBeUndefined();
  });

  it('does not make a default folder where nothing may be made', async () => {
    const fallback = path.join(root, 'osu', 'videos');
    const defaults = { 'export-thumbnail': fallback };
    const folders = createDialogFolders(file, defaults, async () => false);
    expect(await folders.startPath('export-thumbnail', 'cover.png')).toBeUndefined();
    await expect(stat(path.join(root, 'osu'))).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('keeps a folder for each purpose', async () => {
    const folders = createDialogFolders(file);
    await folders.remember('import-project', path.join(folderA, 'one.ordproject'));
    await folders.remember('export-project', path.join(folderB, 'two.ordproject'));
    expect(await folders.startPath('import-project')).toBe(folderA);
    expect(await folders.startPath('export-project')).toBe(folderB);
    expect(await folders.startPath('add-media')).toBeUndefined();
    await folders.remember('import-project', path.join(folderB, 'three.ordproject'));
    expect(await folders.startPath('import-project')).toBe(folderB);
    expect(await folders.startPath('export-project')).toBe(folderB);
  });

  it('saves the folders and reads them back in a new session', async () => {
    await createDialogFolders(file).remember('choose-ffmpeg', path.join(folderA, 'ffmpeg'));
    expect(JSON.parse(await readFile(file, 'utf8'))).toEqual({
      folders: { 'choose-ffmpeg': folderA },
    });
    expect(await createDialogFolders(file).startPath('choose-ffmpeg')).toBe(folderA);
  });

  it('falls back to the system default when the folder is gone or is a file', async () => {
    const folders = createDialogFolders(file);
    await folders.remember('add-asset', path.join(folderA, 'logo.png'));
    await rm(folderA, { recursive: true });
    expect(await folders.startPath('add-asset', 'x.png')).toBeUndefined();
    await writeFile(folderA, 'a file where the folder was');
    expect(await folders.startPath('add-asset')).toBeUndefined();
  });

  it('ignores a settings file that is damaged or of another form', async () => {
    await mkdir(path.dirname(file), { recursive: true });
    for (const content of [
      'not json',
      'null',
      '[]',
      '{"folders":[]}',
      '{"folders":{"add-media":5}}',
    ]) {
      await writeFile(file, content);
      const folders = createDialogFolders(file);
      expect(await folders.startPath('add-media'), content).toBeUndefined();
      await folders.remember('add-media', path.join(folderA, 'x.mp4'));
      expect(await folders.startPath('add-media'), content).toBe(folderA);
    }
  });

  it('keeps the other purposes when many are remembered at once', async () => {
    const folders = createDialogFolders(file);
    const purposes: DialogPurpose[] = [
      'import-settings',
      'export-settings',
      'import-style-pack',
      'style-folder',
    ];
    await Promise.all(
      purposes.map((purpose) => folders.remember(purpose, path.join(folderA, 'f'))),
    );
    const saved = JSON.parse(await readFile(file, 'utf8')) as { folders: Record<string, string> };
    expect(Object.keys(saved.folders).sort()).toEqual([...purposes].sort());
  });

  it('does not fail when the folders cannot be saved', async () => {
    // The settings folder's place is a file, so it cannot be created.
    const blocked = path.join(root, 'blocked');
    await writeFile(blocked, '');
    const folders = createDialogFolders(path.join(blocked, 'dialog-folders.json'));
    await expect(folders.remember('add-media', path.join(folderA, 'x.mp4'))).rejects.toThrow();
    // The folder is used for the rest of the session and later saves still run.
    expect(await folders.startPath('add-media')).toBe(folderA);
    await expect(folders.remember('add-media', path.join(folderB, 'y.mp4'))).rejects.toThrow();
    expect(await folders.startPath('add-media')).toBe(folderB);
  });
});

describe('the dialogs that remember folders', () => {
  interface Options {
    title: string;
    defaultPath?: string;
  }
  function setup(answers: { open?: string[]; save?: string | null } = {}) {
    const folders = createDialogFolders(file);
    const open = vi.fn(async (_options: Options) => answers.open ?? []);
    const save = vi.fn(async (_options: Options) => answers.save ?? null);
    return { folders, open, save, dialogs: rememberingDialogs(folders, { open, save }) };
  }

  it('opens where the last dialog of the same purpose ended', async () => {
    const { dialogs, open } = setup({ open: [path.join(folderA, 'one.osr')] });
    await dialogs.open({ title: 'Import' }, 'import-library-files');
    expect(open).toHaveBeenLastCalledWith({ title: 'Import' });
    await dialogs.open({ title: 'Import' }, 'import-library-files');
    expect(open).toHaveBeenLastCalledWith({ title: 'Import', defaultPath: folderA });
    // Another purpose does not start there.
    await dialogs.open({ title: 'Media' }, 'add-media');
    expect(open).toHaveBeenLastCalledWith({ title: 'Media' });
  });

  it('starts the next style folder dialog beside the folder chosen last, apart from the style pack files', async () => {
    const { dialogs, open } = setup({ open: [path.join(folderA, 'my-combo')] });
    await dialogs.open({ title: 'Folder' }, 'style-folder');
    await dialogs.open({ title: 'Folder' }, 'style-folder');
    expect(open).toHaveBeenLastCalledWith({ title: 'Folder', defaultPath: folderA });
    await dialogs.open({ title: 'Pack' }, 'import-style-pack');
    expect(open).toHaveBeenLastCalledWith({ title: 'Pack' });
  });

  it('saves under the suggested name in the last folder of the purpose', async () => {
    const { dialogs, save } = setup({ save: path.join(folderB, 'mine.png') });
    await dialogs.save({ title: 'Export', defaultPath: 'cover.png' }, 'export-thumbnail');
    expect(save).toHaveBeenLastCalledWith({ title: 'Export', defaultPath: 'cover.png' });
    await dialogs.save({ title: 'Export', defaultPath: 'next.png' }, 'export-thumbnail');
    expect(save).toHaveBeenLastCalledWith({
      title: 'Export',
      defaultPath: path.join(folderB, 'next.png'),
    });
  });

  it('opens at the system default when the folder is gone', async () => {
    const { dialogs, open } = setup({ open: [path.join(folderA, 'one.osr')] });
    await dialogs.open({ title: 'Import' }, 'import-library-files');
    await rm(folderA, { recursive: true });
    await dialogs.open({ title: 'Import' }, 'import-library-files');
    expect(open).toHaveBeenLastCalledWith({ title: 'Import' });
  });

  it('remembers nothing when the dialog is cancelled', async () => {
    const { dialogs, folders } = setup();
    expect(await dialogs.open({ title: 'Import' }, 'add-media')).toEqual([]);
    expect(await dialogs.save({ title: 'Export' }, 'export-settings')).toBeNull();
    expect(await folders.startPath('add-media')).toBeUndefined();
    expect(await folders.startPath('export-settings')).toBeUndefined();
  });

  it('remembers the folder of the first file of several', async () => {
    const { dialogs, folders } = setup({
      open: [path.join(folderB, 'x.mp4'), path.join(folderA, 'y.mp4')],
    });
    expect(await dialogs.open({ title: 'Media' }, 'add-media')).toHaveLength(2);
    expect(await folders.startPath('add-media')).toBe(folderB);
  });

  it('still answers when the folder cannot be saved', async () => {
    const folders: DialogFolders = {
      startPath: async () => undefined,
      remember: async () => {
        throw new Error('disk full');
      },
    };
    const dialogs = rememberingDialogs(folders, {
      open: async () => ['/chosen/x.osr'],
      save: async () => '/chosen/y.png',
    });
    expect(await dialogs.open({}, 'add-media')).toEqual(['/chosen/x.osr']);
    expect(await dialogs.save({}, 'export-thumbnail')).toBe('/chosen/y.png');
  });
});
