import { chmod, mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ProjectMeta } from '@ord/core';
import { OutputFile } from '../src/export/output-file.ts';
import { ProjectStore } from '../src/projects/store.ts';
import { SettingsStore } from '../src/settings/store.ts';

const ID = 'abcdefghijkl';
const META: ProjectMeta = {
  name: 'Mine',
  plays: [{ kind: 'auto', md5: '0'.repeat(32) }],
} as unknown as ProjectMeta;

let root: string;
let locked: string;

beforeEach(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), 'ord-failed-saves-'));
  locked = path.join(root, 'locked');
  await mkdir(locked);
  await chmod(locked, 0o500);
});

afterEach(async () => {
  await chmod(locked, 0o700);
  await rm(root, { recursive: true, force: true });
});

const settingsIn = (folder: string): SettingsStore =>
  new SettingsStore({
    portableFile: () => path.join(folder, 'settings.json'),
    machineFile: path.join(folder, 'machine.json'),
    warn: () => {},
  });

// Windows ignores the mode of a folder.
describe.skipIf(process.platform === 'win32')('a folder that cannot be written to', () => {
  it('is told when the settings are saved', async () => {
    await expect(settingsIn(locked).write('portable', {})).rejects.toMatchObject({
      code: 'WRITE_FAILED',
      message: expect.stringMatching(/read-only folder\); the settings were not saved\.$/),
    });
  });

  it('is told when the settings are exported', async () => {
    await expect(
      settingsIn(root).exportTo(path.join(locked, 'mine.json'), {}),
    ).rejects.toMatchObject({
      code: 'WRITE_FAILED',
      message: expect.stringMatching(/the settings were not exported\.$/),
    });
  });

  it('is told when a video is started', async () => {
    await expect(OutputFile.create(locked, 'video')).rejects.toMatchObject({
      code: 'WRITE_FAILED',
      message: expect.stringMatching(/the video was not made\.$/),
    });
  });

  it('is told when a settings file is imported from it', async () => {
    const file = path.join(root, 'secret.json');
    await writeFile(file, '{}');
    await chmod(file, 0o000);
    await expect(settingsIn(root).importFrom(file)).rejects.toMatchObject({
      code: 'WRITE_FAILED',
      message: 'A file could not be read (permission denied); the settings were not imported.',
    });
  });
});

describe('a folder that is not there', () => {
  it('is told when the settings are exported', async () => {
    await expect(
      settingsIn(root).exportTo(path.join(root, 'gone', 'mine.json'), {}),
    ).rejects.toMatchObject({ code: 'FOLDER_UNREACHABLE' });
  });

  it('fails the save of a project, new or not, and makes no library in its place', async () => {
    const store = new ProjectStore(
      () => path.join(root, 'library', 'projects'),
      () => {},
    );
    for (const create of [true, false]) {
      await expect(store.save(ID, META, {}, create)).rejects.toMatchObject({
        code: 'FOLDER_UNREACHABLE',
        message:
          'The library folder cannot be reached; the project was not saved. Check that its drive is connected, then try again.',
      });
    }
    expect(await readdir(root)).toEqual(['locked']);
  });

  it('still takes a project that was deleted for one that is gone', async () => {
    const store = new ProjectStore(
      () => path.join(root, 'projects'),
      () => {},
    );
    await expect(store.save(ID, META, {}, false)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});
