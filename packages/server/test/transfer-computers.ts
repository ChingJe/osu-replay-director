// Computers for the project file tests: services on folders of their own, and what a user does there.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach } from 'vitest';
import type { ProjectExportPlan, ProjectMeta, ProjectPack, ProjectPlay } from '@ord/core';
import { PROJECT_ARCHIVE_LIMITS, newProjectId } from '@ord/core';
import { TINY_PNG, TINY_PNG_SHA256 } from '../../../test-support/layout-presets.ts';
import { mediaWorkers } from '../../../test-support/media-workers.ts';
import { osrFile } from '../../../test-support/osr.ts';
import { createAppServices } from '../src/app-services.ts';
import type { AppServices } from '../src/app-services.ts';
import {
  importBytes,
  makeTempRoot,
  makeZip,
  noKeychain,
  removeTempRoot,
  sampleOsuFile,
} from './helpers.ts';

/** The folder of the test at hand. */
export let root: string;
const services: AppServices[] = [];
/** What the services warned of. */
export const warnings: string[] = [];
/** The names of the events the services sent. */
export const events: string[] = [];

/** Gives each test its own folder, and closes what it started there. */
export function useComputers(): void {
  beforeEach(async () => {
    warnings.length = 0;
    events.length = 0;
    root = await makeTempRoot();
  });
  afterEach(async () => {
    for (const started of services.splice(0)) await started.close();
    await removeTempRoot(root);
  });
}

/** Starts services on the folders `name` under the test's root. */
export async function start(name: string): Promise<AppServices> {
  const base = path.join(root, name);
  const builtinSkins = path.join(base, 'builtin');
  await mkdir(path.join(builtinSkins, 'clean'), { recursive: true });
  await writeFile(path.join(builtinSkins, 'clean', 'skin.ini'), '[General]\nName: Clean\n');
  const started = await createAppServices({
    dataDir: path.join(base, 'library'),
    cacheDir: path.join(base, 'cache'),
    settingsDir: path.join(base, 'settings'),
    helperExecutable: null,
    builtinSkins,
    pathOverrides: false,
    appVersion: '0.0.0-test',
    ...mediaWorkers(),
    encryption: noKeychain,
    defaultVideoFolder: path.join(base, 'Videos'),
    fetch: async () => {
      throw new Error('No network in tests.');
    },
    emit: (event) => events.push(event),
    log: {
      info: () => {},
      note: () => {},
      warn: (message) => warnings.push(message),
      error: () => {},
    },
  });
  services.push(started);
  return started;
}

/** What a computer has: a beatmap set and a replay of its difficulty, imported. */
export async function withPlay(computer: AppServices, folder: string) {
  const dir = path.join(root, folder);
  await mkdir(dir, { recursive: true });
  const set = await importBytes(
    computer.library,
    dir,
    'set.osz',
    makeZip([{ name: 'Easy.osu', data: sampleOsuFile() }]),
  );
  const [info] = await computer.library.listBeatmapSets();
  const md5 = info!.difficulties[0]!.md5;
  const bytes = osrFile({
    beatmapMd5: md5,
    playerName: 'somebody',
    counts: { n300: 3, n100: 1, n50: 0, miss: 0 },
  });
  const replay = await importBytes(computer.library, dir, 'play.osr', bytes);
  if (!set.ok || !replay.ok) throw new Error('import failed');
  return { md5, replayId: replay.id, setId: set.id, replayBytes: bytes };
}

/** What a test says of a project; the play (`plays`) is the key's (see `create`). */
export type Described = Omit<ProjectMeta, 'plays'>;

export const META = (
  md5: string | null,
  title = 'Artist - Song [Easy]',
  name = title,
): Described => ({
  name,
  title,
  subtitle: 'Replay by somebody',
  beatmapMd5: md5,
  durationMs: 60_000,
  mediaCount: 0,
  createdAt: 1_700_000_000_000,
});

/** The play a test key (`replay:<hash>`, `auto:<md5>`) names. */
export const playOfKey = (key: string): ProjectPlay =>
  key.startsWith('auto:')
    ? { kind: 'auto', md5: key.slice('auto:'.length) }
    : { kind: 'replay', hash: key.slice('replay:'.length) };

/** Makes a project for the play `key` names, as a new version; its id. */
export async function create(
  computer: AppServices,
  key: string,
  meta: Described,
  project: unknown,
): Promise<string> {
  const id = newProjectId();
  await computer.projects.save(id, { ...meta, plays: [playOfKey(key)] }, project, true);
  return id;
}

/** The ids of the versions of the play `key` names, the most recently saved first. */
export async function versionsOf(computer: AppServices, key: string): Promise<string[]> {
  const wanted = playOfKey(key);
  return (await computer.projects.list())
    .filter((entry) =>
      entry.meta?.plays.some((play) => JSON.stringify(play) === JSON.stringify(wanted)),
    )
    .map((entry) => entry.id);
}

export const hashOf = (replayId: string): string => replayId.slice(replayId.indexOf(':') + 1);

/** An asset file added to the computer's asset folder. */
export async function addPicture(computer: AppServices, folder: string): Promise<void> {
  const file = path.join(root, folder, 'logo.png');
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, TINY_PNG);
  await computer.assets.addFile(file, ['png']);
}

export async function exportProject(
  computer: AppServices,
  key: string,
  includeBeatmapSet: boolean,
  fileName = 'out.ordproject',
  choose?: (plan: ProjectExportPlan) => ProjectPack,
) {
  const [id] = await versionsOf(computer, key);
  const file = path.join(root, 'files', fileName);
  await mkdir(path.dirname(file), { recursive: true });
  const plan = await computer.projects.exportPlan(id!);
  // By default, as the dialog starts: the files that can be packed and the replay, the beatmap set as asked.
  const pack = choose?.(plan) ?? {
    assets: plan.assets
      .filter((asset) => asset.bytes <= PROJECT_ARCHIVE_LIMITS.assetBytes)
      .map((asset) => asset.sha256),
    replays: plan.replays.map(({ hash }) => hash),
    beatmapSet: includeBeatmapSet,
    website: true,
  };
  const result = await computer.projects.exportFile(id!, pack, file);
  return { file, result, plan };
}

export const PROJECT = { layout: { elements: [{ picture: TINY_PNG_SHA256 }] }, edited: true };
