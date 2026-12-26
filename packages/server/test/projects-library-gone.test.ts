/** The library folder goes away (its drive is taken out) while the projects are read or written. */
import { renameSync, rmSync } from 'node:fs';
import { mkdtemp, rename, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { TINY_PNG, TINY_PNG_SHA256 } from '../../../test-support/layout-presets.ts';
import { AssetLibrary } from '../src/assets/asset-library.ts';
import { ProjectService } from '../src/projects/service.ts';

const injected = vi.hoisted(() => ({
  /** Runs once, just before the next look at a project file (by its path, or opening it). */
  beforeStat: null as null | (() => Promise<void>),
  /** Runs once, just before a project file is read for the files it names. */
  beforeScan: null as null | (() => void),
}));

vi.mock('node:fs', async (original) => {
  const actual = await original<typeof import('node:fs')>();
  return {
    ...actual,
    createReadStream: (...args: Parameters<typeof actual.createReadStream>) => {
      const run = injected.beforeScan;
      if (run !== null && String(args[0]).endsWith('.json')) {
        injected.beforeScan = null;
        run();
      }
      return actual.createReadStream(...args);
    },
  };
});

vi.mock('node:fs/promises', async (original) => {
  const actual = await original<typeof import('node:fs/promises')>();
  const look = async (file: string): Promise<void> => {
    const run = injected.beforeStat;
    if (run !== null && file.endsWith('.json')) {
      injected.beforeStat = null;
      await run();
    }
  };
  return {
    ...actual,
    stat: async (file: string) => {
      await look(file);
      return actual.stat(file);
    },
    open: async (file: string, flags?: string) => {
      await look(file);
      return actual.open(file, flags);
    },
  };
});

let base: string;
let library: string;

beforeEach(async () => {
  base = await mkdtemp(path.join(os.tmpdir(), 'ord-projects-gone-'));
  library = await mkdtemp(path.join(base, 'library-'));
});

afterEach(async () => {
  injected.beforeStat = null;
  injected.beforeScan = null;
  await rm(base, { recursive: true, force: true });
});

const ID = 'aaaaaaaaaaaa';
const META = {
  name: 'T',
  plays: [{ kind: 'replay' as const, hash: 'a'.repeat(32) }],
  title: 'T',
  subtitle: 'S',
  beatmapMd5: null,
  durationMs: 1000,
  mediaCount: 0,
  createdAt: 1,
};

const service = (): ProjectService =>
  new ProjectService({
    assets: {} as never,
    websitePictures: {} as never,
    library: {} as never,
    resolveFile: async () => null,
    appVersion: '0.0.0-test',
    libraryDir: () => library,
    onChange: () => {},
    warn: () => {},
  });

it.each([
  ['listing', (projects: ProjectService) => projects.list()],
  ['saving', (projects: ProjectService) => projects.save(ID, META, { edited: true }, false)],
])('is told as that, not as a deleted project, when it goes during %s', async (_, act) => {
  const projects = service();
  await projects.save(ID, META, {}, true);
  const away = path.join(base, 'away');
  injected.beforeStat = () => rename(library, away);
  await expect(act(projects)).rejects.toMatchObject({ code: 'FOLDER_UNREACHABLE' });
  await rename(away, library);
  expect(await projects.list()).toHaveLength(1);
  await rm(path.join(library, 'projects', `${ID}.json`));
  expect(await projects.list()).toEqual([]);
  await expect(projects.save(ID, META, {}, false)).rejects.toMatchObject({ code: 'NOT_FOUND' });
});

it('keeps the files of the projects from being listed as unused', async () => {
  const projects = service();
  const assets = new AssetLibrary({
    folder: () => path.join(base, 'assets'),
    inUse: () => projects.assetHashes(),
    // An hour later than the file was added, so that it is no longer "just added".
    now: () => Date.now() + 60 * 60 * 1000,
  });
  const picture = path.join(base, 'picture.png');
  await writeFile(picture, TINY_PNG);
  await assets.addFile(picture, ['png']);
  await projects.save(ID, META, { picture: TINY_PNG_SHA256 }, true);
  const away = path.join(base, 'away');
  for (const ask of [() => assets.unusedFiles([]), () => projects.fileUses()]) {
    injected.beforeScan = () => renameSync(library, away);
    await expect(ask()).rejects.toMatchObject({ code: 'FOLDER_UNREACHABLE' });
    await rename(away, library);
  }
  expect((await assets.unusedFiles([])).files).toEqual([]);
  // A project deleted at that moment uses nothing.
  injected.beforeScan = () => rmSync(path.join(library, 'projects', `${ID}.json`));
  expect((await assets.unusedFiles([])).files).toHaveLength(1);
});

it('does not take the files of one project for unused whose file is a link to a drive that is not there', async () => {
  const projects = service();
  await projects.save(ID, META, { picture: TINY_PNG_SHA256 }, true);
  const file = path.join(library, 'projects', `${ID}.json`);
  await rm(file);
  await symlink(path.join(base, 'unplugged', 'project.json'), file, 'junction');
  await expect(projects.assetHashes()).rejects.toMatchObject({ code: 'FOLDER_UNREACHABLE' });
  await expect(projects.unreadableUses()).rejects.toMatchObject({ code: 'FOLDER_UNREACHABLE' });
  expect(await projects.list()).toEqual([]);
});
