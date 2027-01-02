import { readFile, rename, rm, utimes, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ordUrl, replayUrl } from '@ord/core';
import type { LibraryKind, LocalSourceStatus } from '@ord/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  fakeLazerIndex,
  lazerHash,
  makeFakeLazerInstall,
} from '../../../test-support/lazer-install.ts';
import type { FakeLazerContent } from '../../../test-support/lazer-install.ts';
import { osuDbFile } from '../../../test-support/osu-db.ts';
import { osrFile } from '../../../test-support/osr.ts';
import { sampleOsuFile } from '../../../test-support/osu-file.ts';
import { makeFakeStableInstall, snapshotTree } from '../../../test-support/stable-install.ts';
import type { FakeStableInstall } from '../../../test-support/stable-install.ts';
import { HelperClient } from '../src/helper/client.ts';
import { DirectoryListings, dataPaths, openLibrary, resolveOrdUrl } from '../src/index.ts';
import type { LibraryService, OrdRoots } from '../src/index.ts';
import { nodeDetectHost } from '../src/installs/detect.ts';
import type { DetectHost } from '../src/installs/detect.ts';
import { lazerFilePath } from '../src/installs/lazer/lazer-index.ts';
import type { LazerIndex } from '../src/installs/lazer/lazer-index.ts';
import { lazerCacheDir, scanLazer } from '../src/installs/lazer/lazer-scan.ts';
import { LocalSources } from '../src/installs/sources.ts';
import type { LocalSourcesOptions } from '../src/installs/sources.ts';
import { importBytes, makeTempRoot, makeZip, removeTempRoot, settled } from './helpers.ts';
import { until } from '../../../test-support/timing.ts';

const FAKE_HELPER = fileURLToPath(
  new URL('../../../test-support/fake-helper.mjs', import.meta.url),
);

const SET_ID = '0a7c4c5e-3b1f-4c55-9a51-000000000001';
const SKIN_ID = '2a000000-0000-4000-8000-000000000002';

let root: string;
let stable: FakeStableInstall;
let lazerRoot: string;
let cacheDir: string;
let record: string;
let indexFile: string;
let stableBefore: Record<string, string>;
let lazerBefore: Record<string, string>;
let opened: { sources: LocalSources; helper: HelperClient | null }[];
let changes: LibraryKind[][];
let statuses: LocalSourceStatus[][];
let progressEvents: string[];

/** lazer's content: one set of its own, stable's Alpha set again, a skin, and two replays. */
function lazerContent(install: FakeStableInstall, alphaText: string): FakeLazerContent {
  const own = sampleOsuFile({ title: 'Lazer Only', version: 'Hard' });
  return {
    sets: [
      {
        id: SET_ID,
        files: { 'own.osu': own, 'audio.mp3': 'audio', 'sb/Star.png': 'star' },
        beatmaps: [{ osuFile: 'own.osu', title: 'Lazer Only', audioFile: 'AUDIO.mp3' }],
      },
      {
        id: '0a7c4c5e-3b1f-4c55-9a51-000000000002',
        files: { 'alpha.osu': alphaText },
        beatmaps: [{ osuFile: 'alpha.osu', title: 'Alpha' }],
      },
      {
        id: '0a7c4c5e-3b1f-4c55-9a51-000000000003',
        files: { 'gone.osu': own },
        beatmaps: [{ osuFile: 'gone.osu' }],
        deletePending: true,
      },
    ],
    skins: [
      { id: SKIN_ID, name: 'Lazer Skin', files: { 'skin.ini': '[General]\nName: From ini\n' } },
    ],
    scores: [
      { id: 's1', replay: install.replays.alpha, beatmapMd5: install.md5.alpha },
      {
        id: 's2',
        replay: osrFile({
          beatmapMd5: install.md5.alpha,
          timestamp: Date.UTC(2026, 1, 1),
          score: 9,
        }),
        fileName: 'lazer.osr',
      },
      { id: 's3', replay: osrFile({ mode: 1 }), ruleset: 'taiko' },
    ],
  };
}

beforeEach(async () => {
  root = await makeTempRoot();
  stable = await makeFakeStableInstall(path.join(root, 'osu!'));
  const alphaText = await readFile(
    path.join(stable.root, 'Songs', stable.folders.alpha, 'alpha.osu'),
    'utf-8',
  );
  lazerRoot = path.join(root, 'lazer');
  const { indexText } = await makeFakeLazerInstall(lazerRoot, lazerContent(stable, alphaText));
  indexFile = path.join(root, 'index.ndjson');
  await writeFile(indexFile, indexText);
  cacheDir = path.join(root, 'cache');
  record = path.join(root, 'record.ndjson');
  stableBefore = await snapshotTree(stable.root);
  lazerBefore = await snapshotTree(lazerRoot);
  opened = [];
  changes = [];
  statuses = [];
  progressEvents = [];
});

afterEach(async () => {
  await Promise.all(
    opened.map(({ sources, helper }) => Promise.all([sources.close(), helper?.close()])),
  );
  await removeTempRoot(root);
});

/** The installations must be exactly as they were: same files, sizes, times and contents. */
async function expectUntouched(): Promise<void> {
  expect(await snapshotTree(stable.root)).toEqual(stableBefore);
  expect(await snapshotTree(lazerRoot)).toEqual(lazerBefore);
}

function fakeHelper(behaviour: Record<string, unknown> = {}): HelperClient {
  return new HelperClient({
    executable: process.execPath,
    args: [FAKE_HELPER, JSON.stringify({ indexFile, record, ...behaviour })],
    cacheDir: path.join(cacheDir, 'local', 'lazer'),
  });
}

function makeSources(
  options: {
    helper?: HelperClient | null;
    env?: Record<string, string>;
    lazerRetryMs?: number;
    warn?: (message: string) => void;
    kind?: DetectHost['kind'];
  } = {},
): LocalSources {
  const helper = options.helper === undefined ? fakeHelper() : options.helper;
  // The machine's own osu! folders must never be found: no registry, an empty home.
  const env = options.env ?? { ORD_STABLE_PATH: stable.root, ORD_LAZER_PATH: lazerRoot };
  const sourceOptions: LocalSourcesOptions = {
    settingsFile: path.join(root, 'settings', 'local-sources.json'),
    cacheDir,
    helper,
    host: {
      ...nodeDetectHost(),
      env,
      homedir: path.join(root, 'home'),
      queryRegistry: async () => null,
      ...(options.kind ? { kind: options.kind } : {}),
    },
    onChange: (kinds) => changes.push(kinds),
    onStatus: (next) => statuses.push(next),
    onProgress: (source, progress) => progressEvents.push(`${source}:${progress.phase}`),
    ...(options.lazerRetryMs === undefined ? {} : { lazerRetryMs: options.lazerRetryMs }),
    ...(options.warn ? { warn: options.warn } : {}),
  };
  const sources = new LocalSources(sourceOptions);
  opened.push({ sources, helper });
  return sources;
}

async function helperReads(method = 'lazer.readIndex'): Promise<number> {
  try {
    return (await readFile(record, 'utf-8'))
      .split('\n')
      .filter((line) => line.includes(`"${method}"`)).length;
  } catch {
    return 0;
  }
}

/** Waits until the helper has been asked to read lazer's database `count` times in all. */
async function readsAsked(count: number): Promise<void> {
  await until(async () => (await helperReads()) >= count);
}

/**
 * Waits until the helper has recorded one `$/cancel`, then checks that it is exactly one. The
 * client writes the cancel to the helper's pipe and carries on, and the fake helper records it
 * from its own process, so the record can come a moment after the scan is reported as ended.
 */
async function cancelRecorded(): Promise<void> {
  await until(async () => (await helperReads('$/cancel')) >= 1);
  expect(await helperReads('$/cancel')).toBe(1);
}

async function library(sources: LocalSources): Promise<LibraryService> {
  return openLibrary({
    paths: dataPaths(path.join(root, 'library')),
    builtinSkins: path.join(root, 'no-builtin-skins'),
    local: sources,
    logger: { warn: () => {}, error: () => {} },
  });
}

describe('LocalSources', () => {
  it('lists stable’s sets, then reads their backgrounds as the end of the scan', async () => {
    const sources = makeSources({ helper: null, env: { ORD_STABLE_PATH: stable.root } });
    await sources.start();
    await settled(sources);
    const alpha = sources.listBeatmapSets('stable').find((set) => set.title === 'Alpha');
    expect(alpha!.difficulties[0]!.background).toBe('bg.jpg');
    const phases = progressEvents.filter((event) => event.startsWith('stable:'));
    expect(phases.at(-1)).toBe('stable:backgrounds');
    expect(phases.indexOf('stable:backgrounds')).toBeGreaterThan(
      phases.lastIndexOf('stable:replays'),
    );
    // The sets were listed when the scan read them, and again with their backgrounds.
    expect(changes.filter((kinds) => kinds.includes('songs')).length).toBeGreaterThanOrEqual(2);
    // A check finds nothing new to read.
    progressEvents.length = 0;
    await sources.check();
    await settled(sources);
    expect(progressEvents).not.toContain('stable:backgrounds');
    await expectUntouched();
  });

  it('reads both installations, then lists their items read-only', async () => {
    const sources = makeSources();
    await sources.start();
    const [stableStatus, lazerStatus] = await settled(sources);
    expect(stableStatus).toMatchObject({
      source: 'stable',
      mode: 'auto',
      path: stable.root,
      state: 'ready',
      counts: { beatmapSets: 3, skins: 3, replays: 3 },
    });
    expect(lazerStatus).toMatchObject({
      source: 'lazer',
      path: lazerRoot,
      state: 'ready',
      counts: { beatmapSets: 2, skins: 1, replays: 2 },
    });
    expect(lazerStatus!.scannedAt).toEqual(expect.any(Number));
    expect(sources.listSkins('lazer')).toEqual([
      { id: `lazer:${SKIN_ID}`, name: 'Lazer Skin', author: '', builtin: false, readOnly: true },
    ]);
    expect(sources.listSkins('stable').every((skin) => skin.readOnly)).toBe(true);
    expect(changes.flat()).toEqual(expect.arrayContaining(['songs', 'skins', 'replays']));
    await expectUntouched();
  });

  it('lists the same set and replay once, under the first source, with the others in alsoIn', async () => {
    const sources = makeSources();
    await sources.start();
    await settled(sources);
    const service = await library(sources);
    const sets = await service.listBeatmapSets();
    const alpha = sets.filter((set) => set.title === 'Alpha');
    expect(alpha).toHaveLength(1);
    expect(alpha[0]!.id).toBe(`stable:${stable.folders.alpha}`);
    expect(alpha[0]!.alsoIn).toEqual(['lazer:0a7c4c5e-3b1f-4c55-9a51-000000000002']);
    const own = sets.find((set) => set.title === 'Lazer Only');
    expect(own).toMatchObject({ id: `lazer:${SET_ID}` });
    expect(own).not.toHaveProperty('alsoIn');
    expect(own!.difficulties[0]).toMatchObject({ filename: 'own.osu', audio: 'audio.mp3' });

    const replays = await service.listReplays(stable.md5.alpha);
    // stable's alpha replay is in lazer too; lazer's own one is listed under lazer.
    expect(replays.map((replay) => replay.id.split(':')[0])).toEqual(['lazer', 'stable', 'stable']);
    const shared = replays.find((replay) => replay.alsoIn !== undefined);
    expect(shared!.id.startsWith('stable:')).toBe(true);
    expect(shared!.alsoIn).toEqual([`lazer:${shared!.id.slice('stable:'.length)}`]);
    await expectUntouched();
  });

  describe('the online offset of a set', () => {
    const LAZER_ALPHA = 'lazer:0a7c4c5e-3b1f-4c55-9a51-000000000002';

    /** The offsets that the manifests of Alpha in both installs, lazer's own set and two imported sets give. */
    async function offsetsWith(given: { stable: number; lazer: number; own: number }) {
      const folder = stable.folders.alpha;
      const alpha = { folder, osuFile: 'alpha.osu', md5: stable.md5.alpha, title: 'Alpha' };
      await writeFile(
        path.join(stable.root, 'osu!.db'),
        osuDbFile({ entries: [{ ...alpha, onlineOffsetMs: given.stable }] }),
      );
      const alphaFile = path.join(stable.root, 'Songs', folder, 'alpha.osu');
      const alphaText = await readFile(alphaFile, 'utf-8');
      const content = lazerContent(stable, alphaText);
      content.sets![0]!.onlineOffsetMs = given.own;
      content.sets![1]!.onlineOffsetMs = given.lazer;
      await writeFile(indexFile, fakeLazerIndex(content));

      const sources = makeSources();
      await sources.start();
      await settled(sources);
      const service = await library(sources);
      const importSet = async (name: string, text: string): Promise<string> => {
        const osz = makeZip([{ name: 'a.osu', data: text }]);
        const result = await importBytes(service, root, name, osz);
        if (!result.ok) throw new Error(result.error.message);
        return result.id;
      };
      const ids = {
        stable: `stable:${folder}`,
        lazer: LAZER_ALPHA,
        own: `lazer:${SET_ID}`,
        imported: await importSet('alpha.osz', alphaText),
        unknown: await importSet('unknown.osz', sampleOsuFile({ title: 'Unknown' })),
      };
      const found: Record<string, number | undefined> = {};
      for (const [name, id] of Object.entries(ids)) {
        const manifest = await service.beatmapSetManifest(id);
        if ('songOffsetMs' in manifest) found[name] = manifest.songOffsetMs;
      }
      return found;
    }

    it('is stable’s where it has one, for every copy of the set', async () => {
      const found = await offsetsWith({ stable: -24, lazer: 16, own: 60 });
      expect(found).toEqual({ stable: -24, lazer: -24, own: 60, imported: -24 });
    });

    it('is lazer’s where stable has none, and absent where neither has one', async () => {
      const found = await offsetsWith({ stable: 0, lazer: 16, own: 0 });
      expect(found).toEqual({ stable: 16, lazer: 16, imported: 16 });
    });
  });

  it('lists the cached index at the next start before reading, and does not read an unchanged database again', async () => {
    const first = makeSources();
    await first.start();
    await settled(first);
    await first.close();
    expect(await helperReads()).toBe(1);

    const second = makeSources({ helper: null });
    await second.start();
    // Listed at once from the cache, while the scans run.
    expect(second.listBeatmapSets('lazer')).toHaveLength(2);
    expect(second.listBeatmapSets('stable')).toHaveLength(3);
    expect(second.listReplays('lazer')).toHaveLength(2);
    const [, lazerStatus] = await settled(second);
    // Unchanged: the cached index is enough, even without the helper.
    expect(lazerStatus).toMatchObject({ state: 'ready' });
    expect(lazerStatus).not.toHaveProperty('problem');
    expect(await helperReads()).toBe(1);
    await expectUntouched();
  });

  it('reads lazer again when client.realm changed, or on a rescan', async () => {
    const sources = makeSources();
    await sources.start();
    await settled(sources);
    await sources.check();
    await settled(sources);
    expect(await helperReads()).toBe(1);
    await sources.rescan(['lazer']);
    await settled(sources);
    expect(await helperReads()).toBe(2);

    // lazer wrote its database: a check reads it again.
    const later = new Date(Date.now() + 60_000);
    await utimes(path.join(lazerRoot, 'client.realm'), later, later);
    lazerBefore = await snapshotTree(lazerRoot);
    await sources.check();
    await settled(sources);
    expect(await helperReads()).toBe(3);
    await expectUntouched();
  });

  it('disables only lazer when the helper is missing', async () => {
    const helper = new HelperClient({
      executable: path.join(root, 'no-such-helper'),
      cacheDir: path.join(cacheDir, 'local', 'lazer'),
    });
    const sources = makeSources({ helper });
    await sources.start();
    const [stableStatus, lazerStatus] = await settled(sources);
    expect(stableStatus).toMatchObject({ state: 'ready' });
    expect(stableStatus).not.toHaveProperty('problem');
    expect(lazerStatus).toMatchObject({ state: 'error', problem: 'helperMissing' });
    expect(sources.listBeatmapSets('lazer')).toEqual([]);
    const service = await library(sources);
    await expect(service.beatmapSetManifest(`lazer:${SET_ID}`)).rejects.toMatchObject({
      code: 'SOURCE_UNAVAILABLE',
    });
    await expectUntouched();
  });

  it('keeps the last index of a database it cannot read now, marked stale', async () => {
    const first = makeSources();
    await first.start();
    await settled(first);
    await first.close();
    const later = new Date(Date.now() + 60_000);
    await utimes(path.join(lazerRoot, 'client.realm'), later, later);
    const sources = makeSources({
      helper: fakeHelper({
        errors: {
          'lazer.readIndex': {
            code: 'REALM_SCHEMA_UNSUPPORTED',
            message: 'x',
            data: { missing: ['Beatmap.X'] },
          },
        },
      }),
    });
    await sources.start();
    const [, lazerStatus] = await settled(sources);
    expect(lazerStatus).toMatchObject({ state: 'stale', problem: 'schemaUnsupported' });
    expect(sources.listBeatmapSets('lazer')).toHaveLength(2);
  });

  it('reports installations that are not found or turned off', async () => {
    const sources = makeSources({
      env: {
        ORD_STABLE_PATH: path.join(root, 'nothing'),
        ORD_LAZER_PATH: path.join(root, 'nothing'),
      },
    });
    await sources.start();
    expect(await settled(sources)).toEqual([
      expect.objectContaining({ source: 'stable', state: 'notFound', path: null }),
      expect.objectContaining({ source: 'lazer', state: 'notFound', path: null }),
    ]);
  });

  it('saves settings, cancels the scan in progress and reads the new folder', async () => {
    const sources = makeSources({
      helper: fakeHelper({ delayMs: { 'lazer.readIndex': 400 } }),
      env: {},
    });
    await sources.start();
    // Without an override, a manual folder is used.
    const status = await sources.configure({ source: 'lazer', mode: 'manual', path: lazerRoot });
    expect(status).toMatchObject({ mode: 'manual', path: lazerRoot, state: 'scanning' });
    // A new configuration while reading cancels the read and starts again.
    await sources.configure({ source: 'lazer', mode: 'manual', path: lazerRoot });
    const [, lazerStatus] = await settled(sources);
    expect(lazerStatus).toMatchObject({ state: 'ready', counts: { beatmapSets: 2 } });
    const saved = JSON.parse(
      await readFile(path.join(root, 'settings', 'local-sources.json'), 'utf-8'),
    );
    expect(saved.lazer).toEqual({ mode: 'manual', path: lazerRoot });

    await sources.configure({ source: 'lazer', mode: 'off' });
    expect(sources.statuses()[1]).toMatchObject({ mode: 'off', state: 'off', path: null });
    expect(sources.listBeatmapSets('lazer')).toEqual([]);
    await expect(
      sources.configure({ source: 'stable', mode: 'manual', path: 'relative/path' }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });

  it('does not start a second full read while one runs', async () => {
    const sources = makeSources({ helper: fakeHelper({ delayMs: { 'lazer.readIndex': 300 } }) });
    await sources.start();
    await settled(sources);
    await Promise.all([sources.rescan(), sources.rescan(), sources.check()]);
    await settled(sources);
    expect(await helperReads()).toBe(2);
  });

  it('lets the helper be tried again for a rescan of lazer only', async () => {
    const helper = fakeHelper();
    const reset = vi.spyOn(helper, 'resetAvailability');
    const sources = makeSources({ helper });
    await sources.start();
    await settled(sources);
    await sources.check();
    await sources.rescan(['stable']);
    expect(reset).not.toHaveBeenCalled();
    await sources.rescan(['lazer']);
    expect(reset).toHaveBeenCalledTimes(1);
    await sources.rescan();
    expect(reset).toHaveBeenCalledTimes(2);
    await settled(sources);
  });

  it('cancels the running scan at once when closing', async () => {
    // The read is answered only when cancelled, so closing ends only by cancelling it.
    const sources = makeSources({ helper: fakeHelper({ hangOn: 'lazer.readIndex' }) });
    await sources.start();
    await readsAsked(1);
    await sources.close();
    await cancelRecorded();
  });

  it('cancels a running check when a rescan is asked for', async () => {
    const sources = makeSources({ helper: fakeHelper({ delayMs: { 'lazer.readIndex': 400 } }) });
    await sources.start();
    await readsAsked(1);
    await sources.rescan(['lazer']);
    await settled(sources);
    await cancelRecorded();
    expect(await helperReads()).toBe(2);
  });

  it('cancels the running scan when the folder changes, and never lists its result', async () => {
    const sources = makeSources({
      helper: fakeHelper({ delayMs: { 'lazer.readIndex': 400 } }),
      env: {},
    });
    await sources.configure({ source: 'lazer', mode: 'manual', path: lazerRoot });
    await readsAsked(1);
    await sources.configure({ source: 'lazer', mode: 'off' });
    const [, lazerStatus] = await settled(sources);
    await cancelRecorded();
    expect(lazerStatus).toMatchObject({ state: 'off', path: null, counts: { beatmapSets: 0 } });
    expect(sources.listBeatmapSets('lazer')).toEqual([]);
  });

  it('cancels the running scan at once when the new folder takes long to find', async () => {
    const other = path.join(root, 'other-lazer');
    const base = nodeDetectHost();
    let releaseOther = (): void => {};
    const otherFound = new Promise<void>((resolve) => {
      releaseOther = resolve;
    });
    const sources = makeSources({
      // The read is answered only when it is cancelled, so it can never finish and be listed.
      helper: fakeHelper({ hangOn: 'lazer.readIndex' }),
      env: {},
      async kind(target) {
        if (target.startsWith(other)) await otherFound;
        return base.kind(target);
      },
    });
    await sources.configure({ source: 'lazer', mode: 'manual', path: lazerRoot });
    await readsAsked(1);
    const configured = sources.configure({ source: 'lazer', mode: 'manual', path: other });
    // The read of the old folder is cancelled while the new folder is still being looked for.
    await cancelRecorded();
    expect(sources.listBeatmapSets('lazer')).toEqual([]);
    releaseOther();
    await configured;
    expect((await settled(sources))[1]).toMatchObject({ path: null, state: 'notFound' });
  });

  it('checks a listed installation without showing a scan when nothing changed', async () => {
    const sources = makeSources();
    await sources.start();
    await settled(sources);
    // A check of an unchanged lazer keeps the index it has (no new parse, no new read).
    await rm(path.join(cacheDir, 'local', 'lazer', 'lazer-index.ndjson'));
    statuses = [];
    progressEvents = [];
    changes = [];
    await sources.check();
    await settled(sources);
    expect(statuses.flat().map((status) => status.state)).not.toContain('scanning');
    expect(progressEvents).toEqual([]);
    expect(changes).toEqual([]);
    expect(sources.listBeatmapSets('lazer')).toHaveLength(2);
    expect(await helperReads()).toBe(1);
  });

  it('tries a lazer replay it could not read again at a check once the wait is over', async () => {
    const file = lazerFilePath(lazerRoot, lazerHash(stable.replays.alpha));
    await rename(file, `${file}.away`);
    const sources = makeSources({ lazerRetryMs: 0 });
    await sources.start();
    await settled(sources);
    expect(sources.listReplays('lazer')).toHaveLength(1);
    await rename(`${file}.away`, file);
    lazerBefore = await snapshotTree(lazerRoot);
    // client.realm is unchanged: only the replay that was left out is read now.
    await sources.check();
    await settled(sources);
    expect(sources.listReplays('lazer')).toHaveLength(2);
    expect(await helperReads()).toBe(1);
    await expectUntouched();
  });

  it('keeps a lazer index with an unreadable replay instead of parsing it again', async () => {
    const file = lazerFilePath(lazerRoot, lazerHash(stable.replays.alpha));
    await rename(file, `${file}.away`);
    lazerBefore = await snapshotTree(lazerRoot);
    const sources = makeSources();
    await sources.start();
    await settled(sources);
    expect(sources.listReplays('lazer')).toHaveLength(1);
    // Kept, not parsed again: the checks still list it without its cached index file.
    await rm(path.join(cacheDir, 'local', 'lazer', 'lazer-index.ndjson'));
    for (let i = 0; i < 3; i++) {
      await sources.check();
      await settled(sources);
    }
    expect(sources.listReplays('lazer')).toHaveLength(1);
    expect(await helperReads()).toBe(1);
    await expectUntouched();
  });

  describe('reporting an unreadable lazer replay', () => {
    let file: string;
    let warnings: string[];
    const reports = (): number =>
      warnings.filter((message) => message.includes('could not be read')).length;
    const checkTwice = async (sources: LocalSources): Promise<void> => {
      for (let i = 0; i < 2; i++) {
        await sources.check();
        await settled(sources);
      }
    };

    beforeEach(async () => {
      file = lazerFilePath(lazerRoot, lazerHash(stable.replays.alpha));
      await rename(file, `${file}.away`);
      lazerBefore = await snapshotTree(lazerRoot);
      warnings = [];
    });

    it('reports it once, though every check tries it again', async () => {
      const sources = makeSources({ lazerRetryMs: 0, warn: (message) => warnings.push(message) });
      await sources.start();
      await settled(sources);
      await checkTwice(sources);
      expect(reports()).toBe(1);
    });

    it('reports it again after a rescan', async () => {
      const sources = makeSources({ lazerRetryMs: 0, warn: (message) => warnings.push(message) });
      await sources.start();
      await settled(sources);
      await sources.rescan(['lazer']);
      await settled(sources);
      expect(reports()).toBe(2);
      await checkTwice(sources);
      expect(reports()).toBe(2);
    });

    it('keeps reporting once what a rescan found unreadable', async () => {
      const sources = makeSources({ lazerRetryMs: 0, warn: (message) => warnings.push(message) });
      await sources.start();
      await settled(sources);
      expect(reports()).toBe(1);
      // A second replay becomes unreadable: the rescan reports both.
      const second = osrFile({
        beatmapMd5: stable.md5.alpha,
        timestamp: Date.UTC(2026, 1, 1),
        score: 9,
      });
      const secondFile = lazerFilePath(lazerRoot, lazerHash(second));
      await rename(secondFile, `${secondFile}.away`);
      lazerBefore = await snapshotTree(lazerRoot);
      // Its header is not cached any more, so the rescan reads it (and fails).
      await rm(path.join(cacheDir, 'local', 'lazer', 'replays.json'));
      await sources.rescan(['lazer']);
      await settled(sources);
      expect(reports()).toBe(3);
      // The checks that try them again remember both.
      await checkTwice(sources);
      expect(reports()).toBe(3);
    });

    it('reports it again once the folder was changed', async () => {
      const sources = makeSources({
        env: {},
        lazerRetryMs: 0,
        warn: (message) => warnings.push(message),
      });
      await sources.configure({ source: 'lazer', mode: 'manual', path: lazerRoot });
      await settled(sources);
      expect(reports()).toBe(1);
      await sources.configure({ source: 'lazer', mode: 'off' });
      await sources.configure({ source: 'lazer', mode: 'manual', path: lazerRoot });
      await settled(sources);
      await checkTwice(sources);
      expect(reports()).toBe(2);
    });

    it('tries it again when the wait is over, though checks keep coming', async () => {
      const sources = makeSources({ lazerRetryMs: 300, warn: (message) => warnings.push(message) });
      await sources.start();
      await settled(sources);
      await rename(`${file}.away`, file);
      lazerBefore = await snapshotTree(lazerRoot);
      // Each check keeps the index; the wait must not start over at every one.
      await until(async () => {
        await sources.check();
        await settled(sources);
        return sources.listReplays('lazer').length >= 2;
      });
      expect(sources.listReplays('lazer')).toHaveLength(2);
      await expectUntouched();
    });
  });

  it('keeps an earlier lazer index only when it was made from the same read', async () => {
    const sources = makeSources();
    await sources.start();
    await settled(sources);
    const lazerCache = lazerCacheDir(cacheDir);
    const meta = JSON.parse(await readFile(path.join(lazerCache, 'lazer-meta.json'), 'utf-8'));
    const earlier = { root: lazerRoot } as LazerIndex;
    const scanWith = (readAt: number) =>
      scanLazer({
        root: lazerRoot,
        cacheDir: lazerCache,
        client: null,
        previous: { index: earlier, readAt },
      });
    expect((await scanWith(meta.readAt)).index).toBe(earlier);
    // A read since (cancelled before its index was taken, say): the cached index is newer.
    const other = await scanWith(meta.readAt - 1);
    expect(other.index).not.toBe(earlier);
    expect(other.index?.listBeatmapSets()).toHaveLength(2);
  });

  it('shows a check as a scan once it takes a while', async () => {
    const sources = makeSources({
      helper: fakeHelper({ delayMs: { 'lazer.readIndex': 900 }, progress: 2 }),
    });
    await sources.start();
    await settled(sources);
    const later = new Date(Date.now() + 60_000);
    await utimes(path.join(lazerRoot, 'client.realm'), later, later);
    lazerBefore = await snapshotTree(lazerRoot);
    statuses = [];
    progressEvents = [];
    const checked = await sources.check();
    // Not at once: most checks end before anything is shown.
    expect(checked[1]?.state).toBe('ready');
    await settled(sources);
    expect(statuses.some((next) => next[1]?.state === 'scanning')).toBe(true);
    expect(progressEvents.length).toBeGreaterThan(0);
    expect(sources.statuses()[1]).toMatchObject({ state: 'ready' });
    await expectUntouched();
  });
});

describe('ord://stable and ord://lazer', () => {
  let sources: LocalSources;
  let roots: OrdRoots;

  beforeEach(async () => {
    sources = makeSources();
    await sources.start();
    await settled(sources);
    roots = {
      songs: root,
      skins: root,
      replays: root,
      assets: root,
      pictures: root,
      builtinSkins: root,
      app: null,
      local: sources,
    };
  });

  const resolve = (url: string) => resolveOrdUrl(url, roots, new DirectoryListings());

  it('serves the files of listed items, in any case', async () => {
    const alpha = `stable:${stable.folders.alpha}`;
    const found = await resolve(ordUrl('songs', alpha, 'AUDIO.MP3'));
    expect(found).toEqual({
      ok: true,
      filePath: path.join(stable.root, 'Songs', stable.folders.alpha, 'audio.mp3'),
    });
    const lazerAudio = await resolve(ordUrl('songs', `lazer:${SET_ID}`, 'Audio.mp3'));
    expect(lazerAudio.ok).toBe(true);
    if (lazerAudio.ok) expect(await readFile(lazerAudio.filePath, 'utf-8')).toBe('audio');
    const star = await resolve(ordUrl('songs', `lazer:${SET_ID}`, 'sb/star.PNG'));
    expect(star.ok).toBe(true);
    const ini = await resolve(ordUrl('skins', `lazer:${SKIN_ID}`, 'skin.ini'));
    expect(ini.ok).toBe(true);
    const skin = await resolve(ordUrl('skins', 'stable:clean skin', 'hitcircle.png'));
    expect(skin.ok).toBe(true);
  });

  it('serves replays by id from Data/r, Replays and lazer’s files', async () => {
    for (const replay of [...sources.listReplays('stable'), ...sources.listReplays('lazer')]) {
      const found = await resolve(replayUrl(replay.id));
      expect(found.ok, replay.id).toBe(true);
    }
    expect((await resolve(replayUrl(`lazer:${'0'.repeat(32)}`))).ok).toBe(false);
  });

  it('refuses unknown items, traversal and escapes', async () => {
    const alpha = encodeURIComponent(stable.folders.alpha);
    for (const url of [
      `ord://stable/songs/${alpha}/..%2F..%2Fosu!.db`,
      `ord://stable/songs/${alpha}/../../osu!.db`,
      'ord://stable/songs/9%20Gone%20-%20Deleted/gone.osu',
      `ord://stable/songs/${encodeURIComponent(stable.folders.taikoOnly)}/drums.osu`,
      'ord://stable/replays/../osu!.db',
      'ord://stable/osu!.db/x/y',
      `ord://lazer/songs/${SET_ID}/missing.osu`,
      `ord://lazer/songs/${SET_ID}/..%2Fclient.realm`,
      'ord://lazer/files/0/00/x',
      `ord://lazer/skins/${SET_ID}/own.osu`,
      `ord://stable/songs/${alpha}/%2e%2e/%2e%2e/osu!.db`,
      `ord://stable/songs/${alpha}/..%5C..%5Cosu!.db`,
      `ord://stable/songs/${alpha}/%00.osu`,
      'ord://stable/songs/%2Ftmp/x',
      'ord://stable/songs/C:/x',
      'ord://stable/replays/..%2Fx.osr',
      `ord://stable/replays/${'a'.repeat(32)}.osr`,
    ]) {
      const result = await resolve(url);
      expect(result.ok, url).toBe(false);
    }
  });

  it('never serves a replay from outside the replay folders, whatever the cache says', async () => {
    await sources.close();
    await writeFile(path.join(root, 'secret.osr'), 'secret');
    const file = path.join(cacheDir, 'local', 'stable-index.json');
    const json = JSON.parse(await readFile(file, 'utf-8'));
    const [key, entry] = Object.entries(json.replays).find(
      ([, value]) => (value as { id: unknown }).id !== null,
    ) as [string, { id: string }];
    delete json.replays[key];
    json.replays['../secret.osr'] = entry;
    await writeFile(file, JSON.stringify(json));

    const again = makeSources();
    const result = await resolveOrdUrl(replayUrl(`stable:${entry.id}`), { ...roots, local: again });
    if (result.ok) expect(path.relative(stable.root, result.filePath)).not.toMatch(/^\.\./);
    await settled(again);
    const found = await resolveOrdUrl(replayUrl(`stable:${entry.id}`), { ...roots, local: again });
    expect(found.ok).toBe(true);
    if (found.ok) expect(path.relative(stable.root, found.filePath)).not.toMatch(/^\.\./);
  });

  it('answers 404 when the installation is not read', async () => {
    // The test override wins over "off", so this one has none.
    const off = makeSources({ env: {} });
    await off.configure({ source: 'lazer', mode: 'off' });
    const result = await resolveOrdUrl(ordUrl('songs', `lazer:${SET_ID}`, 'own.osu'), {
      ...roots,
      local: off,
    });
    expect(result).toMatchObject({ ok: false, status: 404 });
  });

  it('never escapes through a symbolic link inside a set', async () => {
    const link = path.join(stable.root, 'Songs', stable.folders.gamma, 'escape.osu');
    try {
      const { symlink } = await import('node:fs/promises');
      await symlink(path.join(stable.root, 'osu!.db'), link, 'file');
    } catch {
      return; // Not allowed on this system (Windows without the privilege).
    }
    const result = await resolve(ordUrl('songs', `stable:${stable.folders.gamma}`, 'escape.osu'));
    expect(result).toMatchObject({ ok: false, status: 403 });
    await rm(link);
  });
});
