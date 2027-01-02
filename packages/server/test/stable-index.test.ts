import { chmod, cp, mkdir, readFile, rename, rm, utimes, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { osrFile } from '../../../test-support/osr.ts';
import { osuDbFile } from '../../../test-support/osu-db.ts';
import { sampleOsuFile } from '../../../test-support/osu-file.ts';
import { makeFakeStableInstall, snapshotTree } from '../../../test-support/stable-install.ts';
import type { FakeStableInstall } from '../../../test-support/stable-install.ts';
import { replayIdOf } from '../src/model/replays.ts';
import type { ScanProgress } from '../src/installs/scan-progress.ts';
import { isReplayRelPath } from '../src/installs/stable/replay-paths.ts';
import { stableCachePath } from '../src/installs/stable/stable-cache.ts';
import { resolveStableFile } from '../src/installs/stable/stable-files.ts';
import type { StableIndex } from '../src/installs/stable/stable-index.ts';
import { DirectoryListings } from '../src/directory-listings.ts';
import { cachedStableIndex, scanStable } from '../src/installs/stable/stable-index.ts';
import type { StableScanOptions } from '../src/installs/stable/stable-index.ts';
import { isCaseSensitiveDir, makeTempRoot, removeTempRoot } from './helpers.ts';

let root: string;
let install: FakeStableInstall;
let cacheDir: string;
let warnings: string[];
let before: Record<string, string>;

function scan(options: Partial<StableScanOptions> = {}) {
  return scanStable({
    root: install.root,
    cacheDir,
    warn: (message) => warnings.push(message),
    ...options,
  });
}

beforeEach(async () => {
  root = await makeTempRoot();
  install = await makeFakeStableInstall(path.join(root, 'osu!'));
  cacheDir = path.join(root, 'cache');
  warnings = [];
  before = await snapshotTree(install.root);
});

afterEach(async () => {
  await removeTempRoot(root);
});

/** The installation must be exactly as it was: same files, sizes, times and contents. */
async function expectUntouched(): Promise<void> {
  expect(await snapshotTree(install.root)).toEqual(before);
}

describe('scanStable', () => {
  it('lists the sets of osu!.db and of the folders it does not know', async () => {
    const { index, problem, report } = await scan();
    expect(problem).toBeNull();
    const sets = index.listBeatmapSets();
    expect(sets.map((set) => set.id)).toEqual([
      `stable:${install.folders.alpha}`,
      `stable:${install.folders.beta}`,
      `stable:${install.folders.gamma}`,
    ]);
    const [alpha, beta, gamma] = sets;
    // From osu!.db: its values, the name of the audio as the .osu gives it, no background.
    expect(alpha!.difficulties).toEqual([
      {
        filename: 'alpha.osu',
        version: 'Insane',
        title: 'Alpha',
        artist: 'Test Artist',
        creator: 'Test Mapper',
        cs: 4,
        ar: 9,
        od: 8,
        hp: 5,
        lengthMs: 4000,
        objectCount: 4,
        audio: 'Audio.mp3',
        previewTime: 1500,
        background: null,
        md5: install.md5.alpha,
        bpm: 120,
        starRating: null,
      },
    ]);
    expect(beta!.difficulties.map((d) => d.md5)).toEqual([install.md5.betaEasy]);
    // Scanned: from the .osu itself.
    expect(gamma!.title).toBe('Gamma');
    expect(gamma!.difficulties.map((d) => [d.md5, d.audio])).toEqual([
      [install.md5.gamma, 'audio.mp3'],
    ]);
    expect(report.osuDb).toEqual({
      status: 'read',
      version: 20_260_924,
      beatmaps: 3,
      invalidMd5: 0,
    });
    expect(report.songs).toEqual({
      folders: 5,
      skippedNames: 0,
      fromOsuDb: 2,
      missingFolders: 1,
      scannedNow: 3,
      withoutBeatmaps: 2,
      nested: 1,
      unreadable: 0,
    });
    await expectUntouched();
  });

  it('lists the skins by their skin.ini, or by folder without one', async () => {
    const { index, report } = await scan();
    expect(index.listSkins()).toEqual([
      { id: 'stable:Clean Skin', name: 'Clean', author: 'Me', builtin: false, readOnly: true },
      { id: 'stable:No Ini', name: 'No Ini', author: '', builtin: false, readOnly: true },
      { id: 'stable:Upper', name: 'Shouting', author: '', builtin: false, readOnly: true },
    ]);
    expect(report.skins).toEqual({ count: 3, readNow: 3, skipped: 0, unreadable: 0 });
    const manifest = await index.skinManifest('clean skin');
    expect(manifest?.id).toBe('stable:Clean Skin');
    expect(manifest?.files['hitcircle.png']).toBe('hitcircle.png');
    expect(manifest?.ini.general.name).toBe('Clean');
    await expectUntouched();
  });

  it('lists each osu!standard replay once, newest first, identified by its contents', async () => {
    const { index, report } = await scan();
    const ids = {
      alpha: replayIdOf(install.replays.alpha),
      beta: replayIdOf(install.replays.beta),
      exported: replayIdOf(install.replays.exported),
    };
    expect(index.listReplays().map((replay) => [replay.id, replay.fileName])).toEqual([
      [`stable:${ids.exported}`, 'exported.OSR'],
      [`stable:${ids.beta}`, `${install.md5.betaEasy}-2.osr`],
      [`stable:${ids.alpha}`, `${install.md5.alpha}-1.osr`],
    ]);
    expect(index.listReplays(install.md5.alpha.toUpperCase()).map((r) => r.score)).toEqual([3, 1]);
    expect(index.replayFile(ids.exported)).toBe(path.join(install.root, 'Replays', 'exported.OSR'));
    expect(index.replayFile('0'.repeat(32))).toBeNull();
    expect(report.replays).toEqual({
      count: 3,
      files: 5,
      readNow: 5,
      duplicates: 1,
      otherModes: 1,
      unreadable: 0,
    });
    await expectUntouched();
  });

  it('looks sets up case-insensitively and indexes their files on demand', async () => {
    const { index } = await scan();
    expect(index.beatmapSetFolder(install.folders.alpha.toUpperCase())).toBe(
      path.join(install.root, 'Songs', install.folders.alpha),
    );
    expect(index.beatmapSetFolder(install.deletedFolder)).toBeNull();
    const manifest = await index.beatmapSetManifest(install.folders.alpha);
    expect(manifest).toEqual({
      id: `stable:${install.folders.alpha}`,
      files: { 'alpha.osu': 'alpha.osu', 'audio.mp3': 'audio.mp3' },
    });
    expect(await index.beatmapSetManifest('nothing')).toBeNull();
    expect(index.skinFolder('UPPER')).toBe(path.join(install.root, 'Skins', 'Upper'));
    expect(index.counts).toEqual({ beatmapSets: 3, beatmaps: 3, skins: 3, replays: 3 });
  });

  it('reuses the cache for whatever did not change', async () => {
    const first = await scan();
    const second = await scan();
    expect(second.report.osuDb.status).toBe('cached');
    expect(second.report.songs.scannedNow).toBe(0);
    expect(second.report.skins.readNow).toBe(0);
    expect(second.report.replays.readNow).toBe(0);
    expect(second.index.listBeatmapSets()).toEqual(first.index.listBeatmapSets());
    expect(second.index.listSkins()).toEqual(first.index.listSkins());
    expect(second.index.listReplays()).toEqual(first.index.listReplays());
    await expectUntouched();
  });

  it('notices added, changed and removed folders and files', async () => {
    await scan();
    const songs = path.join(install.root, 'Songs');
    await mkdir(path.join(songs, '6 Added'));
    await writeFile(path.join(songs, '6 Added', 'added.osu'), sampleOsuFile({ title: 'Added' }));
    await writeFile(
      path.join(songs, install.folders.gamma, 'gamma 2.osu'),
      sampleOsuFile({ title: 'Gamma', version: 'Extra' }),
    );
    // Make sure the folder's time changes even on file systems with coarse times.
    await utimes(path.join(songs, install.folders.gamma), new Date(), new Date(2030, 0, 1));
    await rm(path.join(songs, install.folders.nested), { recursive: true });
    await rm(path.join(install.root, 'Replays', 'exported.OSR'));

    const { index, report } = await scan();
    expect(index.listBeatmapSets().map((set) => [set.title, set.difficulties.length])).toEqual([
      ['Added', 1],
      ['Alpha', 1],
      ['Beta', 1],
      ['Gamma', 2],
    ]);
    expect(report.songs).toMatchObject({ scannedNow: 2, withoutBeatmaps: 1, nested: 0 });
    expect(index.listReplays()).toHaveLength(2);
    expect(report.replays.readNow).toBe(0);
  });

  it('re-reads everything on a forced scan', async () => {
    await scan();
    const { report } = await scan({ force: true });
    expect(report.osuDb.status).toBe('read');
    expect(report.skins.readNow).toBe(3);
    // Replays are compared by size and time; unchanged ones are not read again.
    expect(report.replays.readNow).toBe(0);
    await expectUntouched();
  });

  it('lists a replay whose frames are damaged: the list shows only its header', async () => {
    const damaged = osrFile({
      beatmapMd5: install.md5.alpha,
      score: 77,
      rawFrames: Uint8Array.from([0xff, 0, 0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]),
    });
    await writeFile(path.join(install.root, 'Replays', 'damaged.osr'), damaged);
    const { index, report } = await scan();
    expect(report.replays).toMatchObject({ count: 4, files: 6, unreadable: 0 });
    expect(index.listReplays().find((replay) => replay.score === 77)).toMatchObject({
      id: `stable:${replayIdOf(damaged)}`,
      fileName: 'damaged.osr',
    });
  });

  it('re-reads a replay whose size changed on a forced scan', async () => {
    await scan();
    await writeFile(path.join(install.root, 'Replays', 'exported.OSR'), install.replays.beta);
    const { index, report } = await scan({ force: true });
    expect(report.replays.readNow).toBe(1);
    expect(index.listReplays()).toHaveLength(2);
  });

  it('scans every folder when osu!.db cannot be parsed, and says why', async () => {
    const db = await readFile(path.join(install.root, 'osu!.db'));
    await writeFile(path.join(install.root, 'osu!.db'), db.subarray(0, db.length - 1));
    const { index, problem, report } = await scan();
    expect(problem).toBeNull();
    expect(report.osuDb.status).toBe('unsupported');
    expect(report.osuDb.version).toBe(20_260_924);
    expect(index.listBeatmapSets().map((set) => set.title)).toEqual(['Alpha', 'Beta', 'Gamma']);
    // Scanned from the .osu: the real background, the audio as it exists.
    const alpha = index.listBeatmapSets()[0]!.difficulties[0]!;
    expect([alpha.audio, alpha.background]).toEqual(['audio.mp3', null]);
    expect(warnings.some((warning) => warning.includes('could not be parsed'))).toBe(true);
  });

  it('scans every folder when there is no osu!.db', async () => {
    await rm(path.join(install.root, 'osu!.db'));
    const { index, report } = await scan();
    expect(report.osuDb.status).toBe('missing');
    expect(index.listBeatmapSets()).toHaveLength(3);
  });

  it('reports songsMissing when most of osu!.db folders are not in Songs', async () => {
    await writeFile(
      path.join(install.root, 'osu!.db'),
      osuDbFile({
        entries: Array.from({ length: 10 }, (_, i) => ({
          folder: `elsewhere ${i}`,
          md5: i.toString(16).padStart(32, '0'),
        })),
      }),
    );
    const { index, problem } = await scan();
    expect(problem).toBe('songsMissing');
    expect(index.listBeatmapSets()).toEqual([]);
    expect(index.listReplays()).toHaveLength(3);
  });

  it('reports songsMissing without a Songs folder, and reads a named one', async () => {
    const moved = path.join(root, 'D-drive', 'Songs');
    const { problem } = await scan({ songsPath: path.join(root, 'nowhere') });
    expect(problem).toBe('songsMissing');
    // Elsewhere, as when the user moved the Songs folder.
    await mkdir(moved, { recursive: true });
    await mkdir(path.join(moved, install.folders.gamma));
    await writeFile(path.join(moved, install.folders.gamma, 'g.osu'), sampleOsuFile());
    for (const folder of [install.folders.alpha, install.folders.beta]) {
      await mkdir(path.join(moved, folder));
    }
    const named = await scan({ songsPath: moved });
    expect(named.problem).toBeNull();
    expect(named.index.songsPath).toBe(moved);
    expect(named.index.listBeatmapSets()).toHaveLength(3);
  });

  it('keeps the earlier folder scans while the Songs folder is missing', async () => {
    await scan();
    const songs = path.join(install.root, 'Songs');
    await rename(songs, `${songs}-away`);
    expect((await scan()).problem).toBe('songsMissing');
    await rename(`${songs}-away`, songs);
    const { problem, report } = await scan();
    expect(problem).toBeNull();
    expect(report.songs.scannedNow).toBe(0);
  });

  it('merges the sets of osu!.db folder names that differ only in case, once per file', async () => {
    // The lower-case name sorts after the folder's own spelling, so its sets come second.
    const second = install.folders.alpha.toLowerCase();
    const first = install.folders.alpha;
    await writeFile(
      path.join(install.root, 'osu!.db'),
      osuDbFile({
        entries: [
          { folder: second, osuFile: 'alpha.osu', md5: 'a'.repeat(32), title: 'Second' },
          { folder: second, osuFile: 'aaa.osu', md5: 'd'.repeat(32), title: 'Head' },
          { folder: first, osuFile: 'ALPHA.osu', md5: 'b'.repeat(32), title: 'First' },
          { folder: first, osuFile: 'extra.osu', md5: 'c'.repeat(32), title: 'First' },
        ],
      }),
    );
    const { index } = await scan();
    const alpha = index
      .listBeatmapSets()
      .find((set) => set.id === `stable:${install.folders.alpha}`);
    // alpha.osu and ALPHA.osu are one file: the second name's entry is kept. The merged
    // difficulties are sorted, and the set is named after the first of them.
    expect(alpha?.difficulties.map((d) => [d.filename, d.md5[0]])).toEqual([
      ['aaa.osu', 'd'],
      ['alpha.osu', 'a'],
      ['extra.osu', 'c'],
    ]);
    expect(alpha?.title).toBe('Head');
  });

  it('reads backgrounds only from plain file names inside the set folder', async () => {
    const folder = install.folders.alpha;
    const names = ['..', 'CON', 'con.osu', '../alpha.osu', 'a\\..\\b.osu', 'alpha.osu'];
    await writeFile(
      path.join(install.root, 'osu!.db'),
      osuDbFile({
        entries: names.map((osuFile, i) => ({
          folder,
          osuFile,
          md5: i.toString(16).padStart(32, '0'),
        })),
      }),
    );
    const { index } = await scan();
    expect(index.backgroundTasks(new Map()).map((task) => task.osuFile)).toEqual(['alpha.osu']);
  });

  it('rebuilds a damaged cache and ignores the cache of another installation', async () => {
    await scan();
    await writeFile(stableCachePath(cacheDir), '{"format":');
    expect((await scan()).report.osuDb.status).toBe('read');
    const other = await makeFakeStableInstall(path.join(root, 'other'));
    const { report } = await scan({ root: other.root });
    expect(report.osuDb.status).toBe('read');
    expect(report.replays.readNow).toBe(5);
  });

  describe('online offsets', () => {
    const OTHER_MD5 = 'd'.repeat(32);

    async function withOffsets(alpha: number, other: number): Promise<void> {
      const { folders, md5 } = install;
      await writeFile(
        path.join(install.root, 'osu!.db'),
        osuDbFile({
          entries: [
            { folder: folders.alpha, osuFile: 'alpha.osu', md5: md5.alpha, onlineOffsetMs: alpha },
            {
              folder: folders.alpha,
              osuFile: 'other.osu',
              md5: OTHER_MD5,
              localOffsetMs: 90,
              onlineOffsetMs: other,
            },
            { folder: folders.beta, osuFile: 'easy.osu', md5: md5.betaEasy, localOffsetMs: 90 },
          ],
        }),
      );
    }

    it('gives the offset of one difficulty to its whole set, and none to another set', async () => {
      await withOffsets(0, -24);
      const expected = new Map([
        [install.md5.alpha, -24],
        [OTHER_MD5, -24],
      ]);
      expect((await scan()).index.onlineOffsets).toEqual(expected);
      const second = await scan();
      expect(second.report.osuDb.status).toBe('cached');
      expect(second.index.onlineOffsets).toEqual(expected);
      const options = { root: install.root, songsPath: null, cacheDir };
      expect((await cachedStableIndex(options))!.index.onlineOffsets).toEqual(expected);
    });

    it('takes an offset out of range for none', async () => {
      await withOffsets(1001, -32_768);
      expect((await scan()).index.onlineOffsets.size).toBe(0);
      await withOffsets(1001, 1000);
      expect((await scan({ force: true })).index.onlineOffsets.get(OTHER_MD5)).toBe(1000);
    });

    it('reads osu!.db again when the cache has an offset that cannot be one', async () => {
      await withOffsets(60, 0);
      await scan();
      const file = stableCachePath(cacheDir);
      const json = JSON.parse(await readFile(file, 'utf-8'));
      expect(json.onlineOffsets[install.md5.alpha]).toBe(60);
      json.onlineOffsets[install.md5.alpha] = 2000;
      await writeFile(file, JSON.stringify(json));
      const { index, report } = await scan();
      expect(report.osuDb.status).toBe('read');
      expect(index.onlineOffsets.get(install.md5.alpha)).toBe(60);
    });
  });

  it('throws away a cache whose replay paths leave Data/r and Replays', async () => {
    const { index } = await scan();
    const id = replayIdOf(install.replays.exported);
    const file = stableCachePath(cacheDir);
    const json = JSON.parse(await readFile(file, 'utf-8'));
    const entry = json.replays['Replays/exported.OSR'];
    expect(entry).toBeDefined();
    delete json.replays['Replays/exported.OSR'];
    json.replays['../secret.osr'] = entry;
    await writeFile(file, JSON.stringify(json));
    const second = await scan();
    expect(second.report.osuDb.status).toBe('read');
    expect(second.report.replays.readNow).toBe(5);
    expect(second.index.replayFile(id)).toBe(index.replayFile(id));
  });

  // Windows cannot make a file named like a device; stable on Linux (wine) can.
  it.skipIf(process.platform === 'win32')(
    'skips a replay whose name is not safe everywhere, and keeps the cache',
    async () => {
      await cp(
        path.join(install.root, 'Replays', 'exported.OSR'),
        path.join(install.root, 'Replays', 'aux.osr'),
      );
      before = await snapshotTree(install.root);
      const first = await scan();
      expect(first.report.replays).toMatchObject({ count: 3, files: 6, unreadable: 1 });
      const second = await scan();
      expect(second.report.osuDb.status).toBe('cached');
      expect(second.report.replays).toMatchObject({ count: 3, readNow: 0, unreadable: 1 });
      expect(second.index.listBeatmapSets()).toHaveLength(3);
      await expectUntouched();
    },
  );

  it('takes only .osr files directly inside Data/r or Replays as replay paths', () => {
    for (const ok of ['Data/r/a.osr', 'data/R/b.OSR', 'Replays/c.osr', 'REPLAYS/d.osr']) {
      expect(isReplayRelPath(ok), ok).toBe(true);
    }
    for (const bad of [
      '../secret.osr',
      'Replays/../secret.osr',
      'Replays/sub/a.osr',
      'Data/a.osr',
      'Data/r',
      'Songs/a.osr',
      'a.osr',
      '/Replays/a.osr',
      'C:/Replays/a.osr',
      'Replays\\..\\a.osr',
      'Replays/a.txt',
      'Replays/',
      'Data//r/a.osr',
    ]) {
      expect(isReplayRelPath(bad), bad).toBe(false);
    }
  });

  it('never serves a replay outside the replay folders, whatever the index says', async () => {
    // An index whose paths were not checked (the scan and the cache reader drop such paths).
    const { index } = await scan();
    for (const relPath of ['Songs/x.osr', 'osu!.db', '../secret.osr', 'Replays/sub/a.osr']) {
      const unchecked = Object.create(index) as StableIndex;
      unchecked.replayRelPath = () => relPath;
      const result = await resolveStableFile(
        unchecked,
        'replays',
        [`${'a'.repeat(32)}.osr`],
        new DirectoryListings(),
      );
      expect(result, relPath).toMatchObject({ ok: false, status: 403 });
    }
  });

  it('stops when cancelled, without writing a cache', async () => {
    const controller = new AbortController();
    const progress: ScanProgress[] = [];
    const scanning = scan({
      signal: controller.signal,
      onProgress: (report) => {
        progress.push(report);
        if (report.phase === 'songs') controller.abort(new Error('cancelled'));
      },
    });
    await expect(scanning).rejects.toThrow('cancelled');
    await expect(readFile(stableCachePath(cacheDir))).rejects.toThrow();
    expect(progress.map((report) => report.phase)).toContain('osuDb');
  });

  it('reports progress for every phase, ending with done equal to total', async () => {
    const progress: ScanProgress[] = [];
    await scan({ onProgress: (report) => progress.push(report) });
    const last = new Map(progress.map((report) => [report.phase, report]));
    expect([...last.keys()]).toEqual(['osuDb', 'songs', 'skins', 'replays']);
    for (const report of last.values()) expect(report.done).toBe(report.total);
  });

  it('reads osu!.db again once it changed', async () => {
    await scan();
    const dbFile = path.join(install.root, 'osu!.db');
    await writeFile(
      dbFile,
      osuDbFile({
        entries: [
          {
            folder: install.folders.alpha,
            osuFile: 'alpha.osu',
            title: 'Renamed',
            md5: 'd'.repeat(32),
          },
          {
            folder: install.folders.beta,
            osuFile: 'beta easy.osu',
            title: 'Beta',
            md5: 'e'.repeat(32),
          },
        ],
      }),
    );
    await utimes(dbFile, new Date(), new Date(2030, 0, 1));
    const { index, report } = await scan();
    expect(report.osuDb.status).toBe('read');
    expect(index.listBeatmapSets().map((set) => [set.title, set.difficulties[0]!.md5])).toEqual([
      ['Beta', 'e'.repeat(32)],
      ['Gamma', install.md5.gamma],
      ['Renamed', 'd'.repeat(32)],
    ]);
  });

  it('keeps the last entry of a .osu file osu!.db lists twice', async () => {
    await writeFile(
      path.join(install.root, 'osu!.db'),
      osuDbFile({
        entries: [
          { folder: install.folders.alpha, osuFile: 'alpha.osu', md5: 'a'.repeat(32) },
          { folder: install.folders.alpha, osuFile: 'alpha.osu', md5: 'b'.repeat(32) },
        ],
      }),
    );
    const { index } = await scan();
    const alpha = index
      .listBeatmapSets()
      .find((set) => set.id === `stable:${install.folders.alpha}`);
    expect(alpha?.difficulties.map((d) => d.md5)).toEqual(['b'.repeat(32)]);
  });

  it('accepts the Songs folder when exactly half of the sampled folders are missing', async () => {
    await writeFile(
      path.join(install.root, 'osu!.db'),
      osuDbFile({
        entries: [install.folders.alpha, install.folders.beta, 'gone 1', 'gone 2'].map(
          (folder, i) => ({ folder, md5: i.toString(16).padStart(32, '0') }),
        ),
      }),
    );
    const { problem, report } = await scan();
    expect(problem).toBeNull();
    expect(report.songs.missingFolders).toBe(2);
  });

  it('ignores the cache of another stable folder with the same Songs folder', async () => {
    const songsPath = path.join(install.root, 'Songs');
    await scan({ songsPath });
    const other = await makeFakeStableInstall(path.join(root, 'other'));
    const { report } = await scan({ root: other.root, songsPath });
    expect(report.osuDb.status).toBe('read');
    expect(report.replays.readNow).toBe(5);
  });

  it('ignores the cache of another Songs folder of the same stable folder', async () => {
    await scan();
    const copy = path.join(root, 'Songs copy');
    await cp(path.join(install.root, 'Songs'), copy, { recursive: true });
    const { report } = await scan({ songsPath: copy });
    expect(report.osuDb.status).toBe('read');
    expect(report.songs.scannedNow).toBe(3);
  });

  it('reads a skin.ini again when its folder changed, and only then', async () => {
    const skin = path.join(install.root, 'Skins', 'Clean Skin');
    // Whole seconds, so that setting the time again gives exactly the same value.
    const time = new Date(2025, 0, 1);
    await utimes(skin, time, time);
    await scan();
    await writeFile(path.join(skin, 'skin.ini'), '[General]\nName: Renamed\n');
    // Edited in place: the folder's time is unchanged, so the cached name stays.
    await utimes(skin, time, time);
    const unchanged = await scan();
    expect(unchanged.report.skins.readNow).toBe(0);
    expect(unchanged.index.listSkins().map((s) => s.name)).toContain('Clean');
    await utimes(skin, new Date(), new Date(2030, 0, 1));
    const changed = await scan();
    expect(changed.report.skins.readNow).toBe(1);
    expect(changed.index.listSkins().map((s) => s.name)).toContain('Renamed');
  });

  it('tries a replay that cannot be read again on the next scan', async () => {
    await writeFile(path.join(install.root, 'Replays', 'broken.osr'), new Uint8Array([0, 1, 2]));
    const first = await scan();
    expect(first.report.replays).toMatchObject({ unreadable: 1, otherModes: 1, readNow: 5 });
    const second = await scan();
    expect(second.report.replays).toMatchObject({ unreadable: 1, otherModes: 1, readNow: 0 });
    expect(warnings.filter((w) => w.includes('broken.osr'))).toHaveLength(2);
  });

  it('stops the Songs scan as soon as it is cancelled', async () => {
    const controller = new AbortController();
    const songs: ScanProgress[] = [];
    const scanning = scan({
      signal: controller.signal,
      onProgress: (report) => {
        if (report.phase !== 'songs') return;
        songs.push(report);
        // The first report comes before the first folder; reports in between are throttled.
        if (report.done === 0) controller.abort(new Error('cancelled'));
      },
    });
    await expect(scanning).rejects.toThrow('cancelled');
    expect(songs.map((report) => report.done)).toEqual([0]);
  });

  it('offers the sets before it reads the skins and the replays', async () => {
    let phase = '';
    const offered: { phase: string; sets: string[]; replays: number; skins: number }[] = [];
    const { index } = await scan({
      onProgress: (report) => {
        phase = report.phase;
      },
      onPartial: (partial) =>
        offered.push({
          phase,
          sets: partial.listBeatmapSets().map((set) => set.id),
          replays: partial.listReplays().length,
          skins: partial.listSkins().length,
        }),
    });
    expect(offered).toHaveLength(1);
    // The sets of osu!.db come first; the one folder osu!.db does not list follows.
    expect(offered[0]!.phase).toBe('songs');
    expect(offered[0]!.replays).toBe(0);
    expect(offered[0]!.skins).toBe(0);
    const all = index.listBeatmapSets().map((set) => set.id);
    expect(offered[0]!.sets.length).toBeGreaterThan(0);
    expect(all).toEqual(expect.arrayContaining(offered[0]!.sets));
    expect(index.listReplays().length).toBeGreaterThan(0);
  });

  it('offers the sets found so far at a bounded rate when it scans every folder', async () => {
    await rm(path.join(install.root, 'osu!.db'));
    const sizes: number[] = [];
    await scan({
      partialIntervalMs: 0,
      onPartial: (partial) => sizes.push(partial.listBeatmapSets().length),
    });
    // Offered ahead of each folder once one set is found, each time with the sets found so far.
    expect(sizes.length).toBeGreaterThan(1);
    expect(sizes[0]).toBe(1);
    expect(sizes).toEqual([...sizes].sort((a, b) => a - b));

    const rare: number[] = [];
    await scan({
      partialIntervalMs: 1_000_000,
      onPartial: (partial) => rare.push(partial.listBeatmapSets().length),
    });
    expect(rare).toEqual([]);
  });

  it('writes no cache when cancelled after the last replay', async () => {
    const controller = new AbortController();
    const scanning = scan({
      signal: controller.signal,
      onProgress: (report) => {
        if (report.phase === 'replays' && report.done === report.total) {
          controller.abort(new Error('cancelled'));
        }
      },
    });
    await expect(scanning).rejects.toThrow('cancelled');
    await expect(readFile(stableCachePath(cacheDir))).rejects.toThrow();
  });

  it.skipIf(process.platform === 'win32')(
    'leaves out skin folders whose names cannot be served',
    async () => {
      await mkdir(path.join(install.root, 'Skins', 'Trailing dot.'));
      const { index, report } = await scan();
      expect(report.skins.skipped).toBe(1);
      expect(index.listSkins()).toHaveLength(3);
    },
  );

  it.skipIf(process.platform === 'win32')(
    'leaves out folders whose names cannot be served or differ from another only in case',
    async () => {
      const songs = path.join(install.root, 'Songs');
      await mkdir(path.join(songs, 'Trailing dot.'));
      await writeFile(path.join(songs, 'Trailing dot.', 'x.osu'), sampleOsuFile());
      const caseSensitive = await isCaseSensitiveDir(root);
      if (caseSensitive) {
        await mkdir(path.join(songs, install.folders.gamma.toUpperCase()));
        await writeFile(
          path.join(songs, install.folders.gamma.toUpperCase(), 'y.osu'),
          sampleOsuFile(),
        );
      }
      const { index, report } = await scan();
      expect(report.songs.skippedNames).toBe(caseSensitive ? 2 : 1);
      expect(index.listBeatmapSets()).toHaveLength(3);
    },
  );

  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)(
    "reports a skin folder's progress after reading it",
    async () => {
      // The last skin folder cannot be listed, so reading it warns.
      const upper = path.join(install.root, 'Skins', 'Upper');
      await chmod(upper, 0o000);
      try {
        const events: string[] = [];
        await scanStable({
          root: install.root,
          cacheDir,
          warn: (message) => {
            if (message.includes('Upper')) events.push('warning');
          },
          onProgress: (report) => {
            if (report.phase === 'skins' && report.done === report.total) events.push('done');
          },
        });
        expect(events).toEqual(['warning', 'done']);
      } finally {
        await chmod(upper, 0o755);
      }
    },
  );

  it('works on an installation with nothing but an empty Songs folder', async () => {
    const empty = path.join(root, 'empty');
    await mkdir(path.join(empty, 'Songs'), { recursive: true });
    const { index, problem, report } = await scan({ root: empty });
    expect(problem).toBeNull();
    expect(report.osuDb.status).toBe('missing');
    expect(index.counts).toEqual({ beatmapSets: 0, beatmaps: 0, skins: 0, replays: 0 });
  });
});

describe('stable dates added', () => {
  it('are the times of the sets’ folders', async () => {
    const songs = path.join(install.root, 'Songs');
    const alphaTime = new Date(Date.UTC(2024, 4, 5));
    const gammaTime = new Date(Date.UTC(2025, 6, 7));
    await utimes(path.join(songs, install.folders.alpha), alphaTime, alphaTime);
    await utimes(path.join(songs, install.folders.gamma), gammaTime, gammaTime);
    const dates = async () =>
      Object.fromEntries(
        (await scanStable({ root: install.root, cacheDir })).index
          .listBeatmapSets()
          .map((set) => [set.title, set.dateAdded]),
      );
    // Alpha from osu!.db, Gamma scanned.
    const first = await dates();
    expect(first.Alpha).toBe(alphaTime.getTime());
    expect(first.Gamma).toBe(gammaTime.getTime());
    // Kept in the cache while osu!.db does not change.
    expect(await dates()).toEqual(first);
  });
});
