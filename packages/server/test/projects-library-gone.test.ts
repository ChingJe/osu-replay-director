/** The library folder goes away (its drive is taken out) while the projects are read or written. */
import { mkdtemp, rename, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ProjectService } from '../src/projects/service.ts';

const injected = vi.hoisted(() => ({
  /** Runs once, just before the next look at a project file. */
  beforeStat: null as null | (() => Promise<void>),
}));

vi.mock('node:fs/promises', async (original) => {
  const actual = await original<typeof import('node:fs/promises')>();
  return {
    ...actual,
    stat: async (file: string) => {
      const run = injected.beforeStat;
      if (run !== null && file.endsWith('.json')) {
        injected.beforeStat = null;
        await run();
      }
      return actual.stat(file);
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

it.each([
  ['listing', (projects: ProjectService) => projects.list()],
  ['saving', (projects: ProjectService) => projects.save(ID, META, { edited: true }, false)],
])('is told as that, not as a deleted project, when it goes during %s', async (_, act) => {
  const projects = new ProjectService({
    assets: {} as never,
    library: {} as never,
    resolveFile: async () => null,
    appVersion: '0.0.0-test',
    libraryDir: () => library,
    onChange: () => {},
    warn: () => {},
  });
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
