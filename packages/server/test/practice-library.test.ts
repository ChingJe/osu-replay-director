import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { mediaWorkers } from '../../../test-support/media-workers.ts';
import { useGeneratedSamples } from '../../../test-support/practice-samples.ts';
import { makeFakeStableInstall } from '../../../test-support/stable-install.ts';
import { createAppServices } from '../src/app-services.ts';
import type { AppServices } from '../src/app-services.ts';
import type { DetectHost } from '../src/installs/detect.ts';
import { fillPracticeLibrary } from '../src/library/practice-library.ts';
import { makeTempRoot, noKeychain, removeTempRoot } from './helpers.ts';

const samples = useGeneratedSamples();

const noInstalls = (homedir: string): DetectHost => ({
  platform: process.platform,
  env: {},
  homedir,
  kind: async () => null,
  readText: async () => null,
  queryRegistry: async () => null,
});

let root: string;
let services: AppServices;
const fetch = vi.fn(async () => {
  throw new Error('No network in tests.');
});

beforeEach(async () => {
  root = await makeTempRoot();
  fetch.mockClear();
  const stable = await makeFakeStableInstall(path.join(root, 'osu!'));
  vi.stubEnv('ORD_STABLE_PATH', stable.root);
  vi.stubEnv('ORD_LAZER_PATH', path.join(root, 'lazer'));
  const builtinSkins = path.join(root, 'builtin');
  await mkdir(path.join(builtinSkins, 'clean'), { recursive: true });
  await writeFile(path.join(builtinSkins, 'clean', 'skin.ini'), '[General]\nName: Clean\n');
  const library = path.join(root, 'practice', 'library');
  services = await createAppServices({
    dataDir: library,
    dataDirFixed: true,
    cacheDir: path.join(root, 'practice', 'cache'),
    cacheDirFixed: true,
    settingsDir: path.join(root, 'practice', 'settings'),
    helperExecutable: null,
    builtinSkins,
    pathOverrides: true,
    detectHost: noInstalls(library),
    appVersion: '0.0.0-test',
    ...mediaWorkers(),
    encryption: noKeychain,
    defaultVideoFolder: path.join(root, 'Videos'),
    fetch,
    updateFetch: null,
    emit: () => {},
    log: { info: () => {}, note: () => {}, warn: () => {}, error: () => {} },
  });
});

afterEach(async () => {
  await services.close();
  vi.unstubAllEnvs();
  await removeTempRoot(root);
});

test('a practice library holds the sample data and nothing of the osu! folders', async () => {
  services.start({ libraryPerformance: false });
  const scratch = path.join(root, 'scratch');
  await mkdir(scratch);
  await fillPracticeLibrary(samples(), {
    library: services.library,
    apiCache: services.apiCache,
    assets: services.assets,
    picturesFolder: services.roots.pictures,
    scratch,
  });
  await services.local.idle();

  expect(services.local.statuses().map((status) => status.state)).toEqual(['notFound', 'notFound']);
  const sets = await services.library.listBeatmapSets();
  expect(sets.map((set) => set.title).sort()).toEqual(['Sample March', 'Sample Waltz']);
  expect(sets.every((set) => set.id.startsWith('imported:'))).toBe(true);
  const replays = await services.library.listReplays();
  expect(replays.map((replay) => replay.playerName)).toEqual(['Player', 'Player']);
  const players = await services.knownPlayers.list();
  expect(players.map((player) => player.username)).toEqual(['Sample Player']);
  expect(players[0]!.avatar).toMatch(/^[0-9a-f]{64}$/);
  const pictures = await services.assets.list();
  expect(pictures.map((picture) => picture.name).sort()).toEqual(['Mountains.png', 'Waves.png']);
  expect(fetch).not.toHaveBeenCalled();
});
