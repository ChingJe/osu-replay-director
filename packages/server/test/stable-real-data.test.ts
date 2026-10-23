import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { fileIndexKey, mainBpm, parseBeatmap, processBeatmap } from '@ord/core';
import { LOCAL_FILES, describeWithLocalData, localPath } from '../../../test-support/local-data.ts';
import { parseOsuDb } from '../src/installs/stable/osu-db.ts';
import { readBackgrounds } from '../src/installs/stable/stable-backgrounds.ts';
import { scanStable } from '../src/installs/stable/stable-index.ts';
import { buildFileIndex } from '../src/library/file-index.ts';
import { makeTempRoot, removeTempRoot } from './helpers.ts';

interface InstallManifest {
  stable: {
    osuDbBeatmaps: number;
    beatmapSets: number;
    beatmaps: number;
    skins: number;
    replays: number;
    replayFiles: number;
  };
}

/** The names, sizes and times of a folder's entries: what reading must leave unchanged. */
async function listing(folder: string): Promise<string[]> {
  // A stable folder may lack Skins or Replays; a missing folder must stay missing.
  if (!existsSync(folder)) return ['(missing)'];
  const names = (await readdir(folder)).sort();
  return Promise.all(
    names.map(async (name) => {
      const info = await stat(path.join(folder, name));
      return `${name} ${info.isDirectory() ? 'dir' : info.size} ${info.mtimeMs}`;
    }),
  );
}

/** Within a factor of two: the installation grows after the manifest was written. */
function sameMagnitude(actual: number, expected: number): boolean {
  return actual >= expected / 2 && actual <= expected * 2;
}

/** Every `.osr` file of `Data/r` and `Replays`, counted independently of the scanner. */
async function countReplayFiles(stable: string): Promise<number> {
  let count = 0;
  for (const folder of [path.join(stable, 'Data', 'r'), path.join(stable, 'Replays')]) {
    const entries = await readdir(folder, { withFileTypes: true }).catch(() => []);
    count += entries.filter((e) => e.isFile() && e.name.toLowerCase().endsWith('.osr')).length;
  }
  return count;
}

describeWithLocalData(
  "the user's osu! stable folder",
  [LOCAL_FILES.stableInstall, LOCAL_FILES.osuInstallManifest],
  () => {
    let stable: string;
    let manifest: InstallManifest;
    let root: string;
    // The folders whose listings must not change. Stable must be closed while this runs: it
    // writes osu!.db, scores and replays itself, which would look like a change made here.
    const watched = (): string[] =>
      ['', 'Data', path.join('Data', 'r'), 'Songs', 'Skins', 'Replays'].map((folder) =>
        path.join(stable, folder),
      );
    let before: string[][];

    beforeAll(async () => {
      stable = localPath(LOCAL_FILES.stableInstall);
      manifest = JSON.parse(await readFile(localPath(LOCAL_FILES.osuInstallManifest), 'utf8'));
      root = await makeTempRoot();
      before = await Promise.all(watched().map(listing));
    });

    afterAll(async () => {
      await removeTempRoot(root);
    });

    it('parses osu!.db to its last byte, and its MD5s match the .osu files', async () => {
      const started = performance.now();
      const db = parseOsuDb(await readFile(path.join(stable, 'osu!.db')));
      const elapsed = performance.now() - started;
      console.info(
        `osu!.db: version ${db.version}, ${db.entryCount} entries, ${db.beatmaps.length} ` +
          `osu!standard (${db.invalidMd5Count} without an MD5), read and parsed in ${elapsed.toFixed(0)} ms`,
      );
      expect(sameMagnitude(db.beatmaps.length, manifest.stable.osuDbBeatmaps)).toBe(true);
      // 20 difficulties spread over the database.
      const samples = Array.from(
        { length: 20 },
        (_, i) => db.beatmaps[Math.floor((i * db.beatmaps.length) / 20)]!,
      );
      for (const beatmap of samples) {
        const bytes = await readFile(path.join(stable, 'Songs', beatmap.folder, beatmap.osuFile));
        expect(createHash('md5').update(bytes).digest('hex')).toBe(beatmap.md5);
      }
    });

    it('scans the folder and lists every replay file it can read', async () => {
      const cacheDir = path.join(root, 'cache');
      const first = await scanStable({ root: stable, cacheDir });
      const second = await scanStable({ root: stable, cacheDir });
      const { index, problem, report } = first;
      const counts = index.counts;
      console.info(
        `stable: ${counts.beatmapSets} sets, ${counts.beatmaps} beatmaps ` +
          `(${report.songs.fromOsuDb} sets from osu!.db, ${report.songs.scannedNow} folders scanned, ` +
          `${report.songs.missingFolders} osu!.db folders missing, ${report.songs.withoutBeatmaps} ` +
          `folders without beatmaps, ${report.songs.nested} nested), ${counts.skins} skins, ` +
          `${counts.replays} replays (${report.replays.files} files, ${report.replays.duplicates} ` +
          `duplicates, ${report.replays.otherModes} other modes, ${report.replays.unreadable} ` +
          `unreadable); first scan ${report.elapsedMs} ms, cached scan ${second.report.elapsedMs} ms`,
      );
      expect(problem).toBeNull();
      expect(report.osuDb.status).toBe('read');
      expect(second.report.osuDb.status).toBe('cached');
      expect(second.index.counts).toEqual(counts);
      expect(sameMagnitude(counts.beatmapSets, manifest.stable.beatmapSets)).toBe(true);
      expect(sameMagnitude(counts.beatmaps, manifest.stable.beatmaps)).toBe(true);
      expect(sameMagnitude(counts.skins, manifest.stable.skins)).toBe(true);
      expect(sameMagnitude(counts.replays, manifest.stable.replays)).toBe(true);

      const replayFiles = await countReplayFiles(stable);
      expect(sameMagnitude(replayFiles, manifest.stable.replayFiles)).toBe(true);
      expect(report.replays.files).toBe(replayFiles);
      expect(report.replays.unreadable).toBe(0);
      expect(counts.replays + report.replays.duplicates + report.replays.otherModes).toBe(
        replayFiles,
      );
    }, 600_000);

    it('reads the backgrounds of the difficulties osu!.db describes', async () => {
      const cacheDir = path.join(root, 'cache');
      // The previous test's cache: the sets are listed at once.
      const { index, backgrounds } = await scanStable({ root: stable, cacheDir });
      const tasks = index.backgroundTasks(backgrounds);
      const started = performance.now();
      await readBackgrounds({
        tasks,
        known: backgrounds,
        cacheDir,
        onFound: (names) => index.addBackgrounds(names),
        warn: (message) => console.warn(message),
      });
      const elapsed = performance.now() - started;
      const sets = index.listBeatmapSets();
      const withBackground = sets.filter((set) =>
        set.difficulties.some((difficulty) => difficulty.background !== null),
      );
      const difficulties = sets.flatMap((set) => set.difficulties);
      const named = difficulties.filter((difficulty) => difficulty.background !== null);
      // Whether the names are of files that exist, on 100 sets spread over the list.
      const sample = Array.from(
        { length: 100 },
        (_, i) => withBackground[Math.floor((i * withBackground.length) / 100)]!,
      );
      let present = 0;
      for (const set of sample) {
        const folder = path.join(stable, 'Songs', set.id.slice('stable:'.length));
        const name = set.difficulties.find((difficulty) => difficulty.background)!.background!;
        const index = await buildFileIndex(folder);
        if (index[fileIndexKey(name)] !== undefined) present++;
      }
      console.info(
        `stable backgrounds: ${tasks.length} .osu files read in ${elapsed.toFixed(0)} ms; ` +
          `${withBackground.length} of ${sets.length} sets ` +
          `(${((100 * withBackground.length) / sets.length).toFixed(1)} %) and ${named.length} of ` +
          `${difficulties.length} difficulties have a background; the file exists for ` +
          `${present} of ${sample.length} sampled sets`,
      );
      expect(withBackground.length / sets.length).toBeGreaterThan(0.9);
      expect(present).toBeGreaterThanOrEqual(90);
      // Read once: the next scan has nothing left to read.
      const again = await scanStable({ root: stable, cacheDir });
      expect(again.index.backgroundTasks(again.backgrounds)).toEqual([]);
    }, 900_000);

    it('takes the BPM from osu!.db as core finds it in the .osu files', async () => {
      const db = parseOsuDb(await readFile(path.join(stable, 'osu!.db')));
      const sample = Array.from(
        { length: 300 },
        (_, i) => db.beatmaps[Math.floor((i * db.beatmaps.length) / 300)]!,
      );
      const differences: string[] = [];
      let same = 0;
      for (const beatmap of sample) {
        const text = await readFile(
          path.join(stable, 'Songs', beatmap.folder, beatmap.osuFile),
          'utf8',
        );
        const parsed = parseBeatmap(text);
        const end = processBeatmap(parsed, { mods: [] }).hitObjects.reduce(
          (time, object) => Math.max(time, object.endTime),
          0,
        );
        const expected = mainBpm(
          parsed.timingPoints.filter((point) => point.uninherited),
          end,
        );
        if (expected === beatmap.bpm) same++;
        else differences.push(`${beatmap.bpm} instead of ${expected}`);
      }
      console.info(
        `stable BPM: ${same} of ${sample.length} sampled difficulties as core finds it in the ` +
          `.osu file${differences.length > 0 ? ` (others: ${differences.join(', ')})` : ''}`,
      );
      expect(same / sample.length).toBeGreaterThanOrEqual(0.98);
    }, 600_000);

    it('leaves the stable folder as it was', async () => {
      expect(await Promise.all(watched().map(listing))).toEqual(before);
    });
  },
);
