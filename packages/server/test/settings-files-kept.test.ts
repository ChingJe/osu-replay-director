/**
 * The small settings files that name the library folder and the osu! installations: one that is
 * damaged or cannot be read is never replaced as if it had been empty.
 */
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nodeDetectHost } from '../src/installs/detect.ts';
import { osuFoldersOf } from '../src/installs/osu-folders.ts';
import { readLocalSourceSettings, writeLocalSourceSettings } from '../src/installs/settings.ts';
import { LocalSources } from '../src/installs/sources.ts';
import { LibraryLocationService } from '../src/library/library-location.ts';
import {
  readLibrarySettings,
  resolveLibraryDir,
  writeLibrarySetting,
} from '../src/library/library-setting.ts';
import { makeTempRoot, openTestLibrary, removeTempRoot } from './helpers.ts';

/** Stands for a program that holds a file: reading it fails while `file` names it. */
const held = vi.hoisted(() => ({ file: null as string | null }));

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  const read = (async (file: Parameters<typeof actual.readFile>[0], ...rest: unknown[]) => {
    if (held.file !== null && String(file) === held.file) {
      throw Object.assign(new Error('EBUSY'), { code: 'EBUSY', syscall: 'open' });
    }
    return (actual.readFile as (...args: unknown[]) => unknown)(file, ...rest);
  }) as typeof actual.readFile;
  return { ...actual, default: { ...actual, readFile: read }, readFile: read };
});

let root: string;
let settings: string;
let warnings: string[];
const warn = (message: string) => void warnings.push(message);

beforeEach(async () => {
  root = await makeTempRoot();
  settings = path.join(root, 'settings');
  await mkdir(settings);
  warnings = [];
});
afterEach(async () => {
  held.file = null;
  await removeTempRoot(root);
});

describe('the file that names the library folder', () => {
  const file = () => path.join(settings, 'app-settings.json');
  const defaultDir = () => path.join(root, 'library');
  const resolve = () =>
    resolveLibraryDir({ settingsFile: file(), defaultDir: defaultDir(), fixed: false, warn });

  it.each(['\0\0\0\0', '', '{ "version": 9 }'])(
    'is logged and kept when damaged (%j)',
    async (text) => {
      await writeFile(file(), text);
      expect(await resolve()).toBe(defaultDir());
      expect(warnings.join()).toContain('app-settings.json is damaged');
      expect(await readFile(file(), 'utf8')).toBe(text);

      const chosen = path.join(root, 'chosen');
      await writeLibrarySetting(file(), { dir: chosen, movedFrom: null });
      expect(await readFile(`${file()}.damaged`, 'utf8')).toBe(text);
      expect((await readLibrarySettings(file())).dir).toBe(chosen);
      // A good file is replaced without a copy.
      await writeLibrarySetting(file(), { dir: null, movedFrom: null });
      expect((await readdir(settings)).sort()).toEqual([
        'app-settings.json',
        'app-settings.json.damaged',
      ]);
    },
  );

  it('is not written while it cannot be read: a move is refused before anything is copied', async () => {
    const chosen = path.join(root, 'chosen');
    const { library } = await openTestLibrary(chosen);
    await writeLibrarySetting(file(), { dir: chosen, movedFrom: null });
    const before = await readFile(file(), 'utf8');
    const location = new LibraryLocationService({
      library,
      settingsFile: file(),
      defaultDir: defaultDir(),
      fixed: false,
      cacheDir: path.join(root, 'cache'),
      overlapsOsu: async () => false,
      onSwitch: () => {},
      onProgress: () => {},
      warn,
    });
    held.file = file();
    expect(await resolve()).toBe(defaultDir());
    expect(warnings.join()).toContain('app-settings.json cannot be read');
    const target = path.join(root, 'target');
    await expect(location.move(target)).rejects.toMatchObject({ code: 'IN_USE' });
    held.file = null;
    expect(await readFile(file(), 'utf8')).toBe(before);
    expect(await readdir(root)).not.toContain('target');
  });
});

describe('a move that fails while the file that names the library is held', () => {
  it.each([true, false])('keeps the folder the file names (held to the end: %s)', async (toEnd) => {
    const file = path.join(settings, 'app-settings.json');
    const from = path.join(root, 'library');
    const target = path.join(root, 'target');
    const { library } = await openTestLibrary(from);
    await writeFile(path.join(from, 'songs', 'kept.txt'), 'x');
    const location = new LibraryLocationService({
      library,
      settingsFile: file,
      defaultDir: from,
      fixed: false,
      cacheDir: path.join(root, 'cache'),
      overlapsOsu: async () => false,
      onSwitch: () => {},
      onProgress: () => {},
      warn,
      beforeStep: (step) => {
        if (step === 'reopen') throw new Error('reopen failed');
        if (step === 'revert') held.file = file;
        if (step === 'forward' && !toEnd) held.file = null;
      },
    });
    const outcome = await location.move(target).then(
      () => 'moved',
      () => 'failed',
    );
    held.file = null;
    expect(outcome).toBe(toEnd ? 'failed' : 'moved');
    const { dir } = await readLibrarySettings(file);
    expect(dir).toBe(target);
    expect(await readdir(path.join(target, 'songs'))).toEqual(['kept.txt']);
  });
});

describe('the file that names the osu! installations', () => {
  const file = () => path.join(settings, 'local-sources.json');
  const opened: LocalSources[] = [];
  function sources(): LocalSources {
    const made = new LocalSources({
      settingsFile: file(),
      cacheDir: path.join(root, 'cache'),
      helper: null,
      warn,
      host: { ...nodeDetectHost(), env: {}, homedir: root, queryRegistry: async () => null },
    });
    opened.push(made);
    return made;
  }
  afterEach(async () => {
    held.file = null;
    await Promise.all(opened.splice(0).map((one) => one.close()));
  });

  it('is logged and kept when damaged', async () => {
    await writeFile(file(), '{ "half');
    await sources().configure({ source: 'stable', mode: 'off' });
    expect(warnings.join()).toContain('damaged');
    expect(await readFile(`${file()}.damaged`, 'utf8')).toBe('{ "half');
    expect((await readLocalSourceSettings(file())).stable.mode).toBe('off');
  });

  it('lets nothing be written where it may name osu! while it cannot be read', async () => {
    const songs = path.join(root, 'disk2', 'Beatmaps');
    const stable = { mode: 'off', path: path.join(root, 'osu'), songsPath: songs } as const;
    await writeLocalSourceSettings(file(), { stable, lazer: { mode: 'auto' } });
    held.file = file();
    const rules = [sources().osuFolders, osuFoldersOf(settings, false)];
    for (const rule of rules) {
      await expect(rule.refuse(path.join(songs, 'a.png'))).rejects.toMatchObject({
        code: 'IN_USE',
      });
      await expect(rule.overlap(songs)).rejects.toMatchObject({ code: 'IN_USE' });
    }
    held.file = null;
    for (const rule of rules) expect(await rule.contain(path.join(songs, 'a.png'))).toBe(true);
  });

  it('keeps the choice for lazer when stable is set after a start that could not read it', async () => {
    const lazer = { mode: 'manual', path: path.join(root, 'my lazer') } as const;
    await writeLocalSourceSettings(file(), { stable: { mode: 'auto' }, lazer });
    held.file = file();
    const local = sources();
    await local.start();
    await expect(local.configure({ source: 'stable', mode: 'off' })).rejects.toMatchObject({
      code: 'IN_USE',
    });
    held.file = null;
    await local.configure({ source: 'stable', mode: 'off' });
    expect(await readLocalSourceSettings(file())).toEqual({ stable: { mode: 'off' }, lazer });
  });
});
