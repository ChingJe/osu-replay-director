import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makePng } from '../../../test-support/images.ts';
import { osrFile } from '../../../test-support/osr.ts';
import { trapWrites } from '../../../test-support/write-trap.ts';
import type { AppServices } from '../src/app-services.ts';
import { dataPaths } from '../src/data-dir.ts';
import { isWritable } from '../src/library/move-fs.ts';
import { ownName } from '../src/library/own-names.ts';
import { importBytes, makeTempRoot, makeZip, removeTempRoot } from './helpers.ts';
import { LibraryRig } from './library-rig.ts';

const entry = (name: string, kind: 'file' | 'folder' | 'link') => ({
  name,
  isFile: () => kind === 'file',
  isDirectory: () => kind === 'folder',
});
const uuid = '01234567-89ab-cdef-0123-456789abcdef';

describe('ownName', () => {
  it('takes the folders of a library, and links in their place', () => {
    const { root: _, ...folders } = dataPaths('');
    for (const name of Object.values(folders)) {
      expect(ownName(entry(name, 'folder'), false)).toBe(name);
      expect(ownName(entry(name, 'link'), false)).toBe(name);
      expect(ownName(entry(name, 'file'), false)).toBeNull();
    }
  });

  it('takes the settings with the copies kept of them and writes cut short', () => {
    for (const name of [
      'settings.json',
      'settings.json.damaged',
      'settings.json.damaged-2',
      'settings.json.newer',
      'settings.json.unreadable-12',
      `settings.json.${uuid}.tmp`,
      `settings.json.damaged.${uuid}.tmp`,
      `.ord-write-check-${uuid}`,
    ]) {
      expect(ownName(entry(name, 'file'), false), name).toBe(name);
    }
    expect(ownName(entry('settings.json', 'folder'), false)).toBeNull();
  });

  it('takes nothing else, and follows the letter case of the file system', () => {
    for (const name of ['settings.json.bak', 'settings.json.damaged.txt', 'notes.damaged']) {
      expect(ownName(entry(name, 'file'), true), name).toBeNull();
    }
    for (const name of ['osu!', 'maps', 'songs2']) {
      expect(ownName(entry(name, 'folder'), true), name).toBeNull();
    }
    expect(ownName(entry('Songs', 'folder'), false)).toBeNull();
    expect(ownName(entry('Songs', 'folder'), true)).toBe('songs');
  });
});

describe('what the application writes at the top of a library', () => {
  let root: string;
  let services: AppServices | undefined;
  beforeEach(async () => {
    root = await makeTempRoot();
  });
  afterEach(async () => {
    await services?.close();
    services = undefined;
    vi.unstubAllEnvs();
    await removeTempRoot(root);
  });

  it('is all among its own names', async () => {
    const rig = new LibraryRig(root);
    const library = rig.defaultDir;
    await mkdir(library, { recursive: true });
    const trap = trapWrites([library]);
    try {
      await writeFile(path.join(library, 'settings.json'), '{');
      services = await rig.start();
      await rig.makeLibrary(library);
      const skin = makeZip([{ name: 'skin.ini', data: '[General]\nName: S\n' }]);
      await importBytes(services.library, root, 's.osk', skin);
      await importBytes(services.library, root, 'r.osr', osrFile());
      await services.settings.read();
      await services.settings.write('portable', { a: 1 });
      await services.assets.addPng(
        makePng(2, 2, () => [0, 0, 0, 255]),
        'a.png',
      );
      await isWritable(library);
    } finally {
      trap.stop();
    }
    const names = new Set(
      trap.writes
        .map(({ target }) => path.relative(library, target).split(path.sep)[0]!)
        .filter((name) => name !== ''),
    );
    expect([...names]).toEqual(expect.arrayContaining(['songs', 'skins', 'replays', 'assets']));
    expect([...names].some((name) => name.startsWith('settings.json.damaged'))).toBe(true);
    const own = (name: string): boolean =>
      ownName(entry(name, 'folder'), false) !== null ||
      ownName(entry(name, 'file'), false) !== null;
    expect([...names].filter((name) => !own(name))).toEqual([]);
  });

  it('is made from the paths of a library, or is the settings file', async () => {
    const roots =
      /path\.join\(\s*[\w.#!]*(?:libraryLocation\.path|libraryDir\(\)|libraryPath|dataDir\(\)|paths\.root|openLibrary\(\))\s*,\s*([^,)]+)/g;
    const found: string[] = [];
    for (const folder of ['packages/server/src', 'packages/desktop/src']) {
      const base = path.resolve(import.meta.dirname, '../../..', folder);
      for (const file of await readdir(base, { recursive: true })) {
        if (!file.endsWith('.ts')) continue;
        const text = await readFile(path.join(base, file), 'utf8');
        for (const [, name] of text.matchAll(roots)) found.push(name!);
      }
    }
    expect(found).toEqual(['PORTABLE_SETTINGS_FILE']);
  });
});
