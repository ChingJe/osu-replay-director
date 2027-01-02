import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { isFirstStart } from '../src/settings/first-start.ts';
import { makeTempRoot, removeTempRoot } from './helpers.ts';

let root: string;
const settings = (name = ''): string => path.join(root, 'settings', name);
const library = (name = ''): string => path.join(root, 'library', name);
const first = (): Promise<boolean> =>
  isFirstStart({
    settingsDir: settings(),
    files: ['machine-settings.json', 'boot-background.json'],
    libraryDir: library(),
  });

beforeEach(async () => {
  root = await makeTempRoot();
});

afterEach(() => removeTempRoot(root));

it('is the first start without the folders, and with only the browser’s own files in them', async () => {
  expect(await first()).toBe(true);
  await mkdir(library());
  await mkdir(settings('Local Storage'), { recursive: true });
  await writeFile(settings('Preferences'), '{}');
  expect(await first()).toBe(true);
});

it.each(['machine-settings.json', 'boot-background.json', 'machine-settings.json.damaged'])(
  'is not with %s',
  async (name) => {
    await mkdir(settings());
    await writeFile(settings(name), '{}');
    expect(await first()).toBe(false);
  },
);

it('is not with a library and no settings', async () => {
  await mkdir(library('songs'), { recursive: true });
  expect(await first()).toBe(false);
});

it('is not when a folder cannot be read', async () => {
  await writeFile(library(), 'a file where the folder goes');
  expect(await first()).toBe(false);
});
