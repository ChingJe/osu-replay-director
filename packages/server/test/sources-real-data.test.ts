import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile, readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { parseOsr } from '@ord/core';
import type { LocalSourceStatus } from '@ord/core';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeRealDataWithHelper, helperExecutable } from '../../../test-support/helper.ts';
import { LOCAL_FILES, describeWithLocalData, localPath } from '../../../test-support/local-data.ts';
import { HelperClient } from '../src/helper/client.ts';
import { dataPaths, openLibrary } from '../src/index.ts';
import { nodeDetectHost } from '../src/installs/detect.ts';
import { lazerCacheDir } from '../src/installs/lazer/lazer-scan.ts';
import { LocalSources } from '../src/installs/sources.ts';
import { makeTempRoot, removeTempRoot } from './helpers.ts';

interface InstallManifest {
  lazer: { beatmapSets: number; beatmaps: number; scores: number };
  stable: { beatmapSets: number; skins: number; replays: number };
}

/**
 * Files and folders a running osu! rewrites itself (lazer's settings, its realm lock, its online
 * cache and logs; stable's per-user settings, databases and logs). They change with the game
 * open whatever reads the folders, so they are left out of the comparison; only the names are
 * matched, never the contents.
 */
const WRITTEN_BY_THE_GAME =
  /^(game\.ini|framework\.ini|client\.realm.*|online\.db.*|logs|osu!\..*\.cfg|.*\.db)$/i;

/** The names, sizes and times of a folder's entries: what reading must leave unchanged. */
async function listing(folder: string): Promise<string[]> {
  if (!existsSync(folder)) return ['(missing)'];
  const names = (await readdir(folder)).filter((name) => !WRITTEN_BY_THE_GAME.test(name)).sort();
  return Promise.all(
    names.map(async (name) => {
      const info = await stat(path.join(folder, name));
      return `${name} ${info.isDirectory() ? 'dir' : info.size} ${info.mtimeMs}`;
    }),
  );
}

/** Within a factor of two: the installations grow after the manifest was written. */
function sameMagnitude(actual: number, expected: number): boolean {
  return actual >= expected / 2 && actual <= expected * 2;
}

/** Waits until no scan is queued or running, a quiet check included. */
async function settled(sources: LocalSources): Promise<LocalSourceStatus[]> {
  await sources.idle();
  return sources.statuses();
}

function every<T>(items: readonly T[], count: number): T[] {
  return Array.from(
    { length: Math.min(count, items.length) },
    (_, i) => items[Math.floor((i * items.length) / Math.min(count, items.length))]!,
  );
}

describeWithLocalData(
  "the user's osu! installations as library sources",
  [LOCAL_FILES.stableInstall, LOCAL_FILES.lazerInstall, LOCAL_FILES.osuInstallManifest],
  () => {
    describeRealDataWithHelper('read by LocalSources with the real helper', () => {
      let stable: string;
      let lazer: string;
      let manifest: InstallManifest;
      let root: string;
      let helpers: HelperClient[];
      // osu! must be closed while this runs: both write these folders themselves.
      const watched = (): string[] => [
        ...['', 'Data', path.join('Data', 'r'), 'Songs', 'Skins', 'Replays'].map((folder) =>
          path.join(stable, folder),
        ),
        lazer,
        path.join(lazer, 'files'),
      ];
      let before: string[][];

      function open(): LocalSources {
        const helper = new HelperClient({
          executable: helperExecutable(),
          cacheDir: lazerCacheDir(path.join(root, 'cache')),
        });
        helpers.push(helper);
        return new LocalSources({
          settingsFile: path.join(root, 'local-sources.json'),
          cacheDir: path.join(root, 'cache'),
          helper,
          host: {
            ...nodeDetectHost(),
            env: { ORD_STABLE_PATH: stable, ORD_LAZER_PATH: lazer },
            queryRegistry: async () => null,
          },
        });
      }

      async function timed(sources: LocalSources): Promise<{ listedMs: number; doneMs: number }> {
        const started = performance.now();
        await sources.start();
        const listedMs = performance.now() - started;
        await settled(sources);
        return { listedMs, doneMs: performance.now() - started };
      }

      beforeAll(async () => {
        stable = localPath(LOCAL_FILES.stableInstall);
        lazer = localPath(LOCAL_FILES.lazerInstall);
        manifest = JSON.parse(await readFile(localPath(LOCAL_FILES.osuInstallManifest), 'utf8'));
        root = await makeTempRoot();
        helpers = [];
        before = await Promise.all(watched().map(listing));
      });

      afterAll(async () => {
        await Promise.all(helpers.map((helper) => helper.close()));
        await removeTempRoot(root);
      });

      it('lists both installations: first start, cached start and rescan', async () => {
        const first = open();
        const firstTimes = await timed(first);
        const [stableStatus, lazerStatus] = first.statuses();
        expect(stableStatus).toMatchObject({ state: 'ready' });
        expect(stableStatus).not.toHaveProperty('problem');
        expect(lazerStatus).toMatchObject({ state: 'ready' });
        expect(lazerStatus).not.toHaveProperty('problem');
        expect(sameMagnitude(stableStatus!.counts.beatmapSets, manifest.stable.beatmapSets)).toBe(
          true,
        );
        expect(sameMagnitude(stableStatus!.counts.replays, manifest.stable.replays)).toBe(true);
        expect(sameMagnitude(lazerStatus!.counts.beatmapSets, manifest.lazer.beatmapSets)).toBe(
          true,
        );
        const lazerDifficulties = first
          .listBeatmapSets('lazer')
          .reduce((total, set) => total + set.difficulties.length, 0);
        expect(sameMagnitude(lazerDifficulties, manifest.lazer.beatmaps)).toBe(true);
        expect(lazerStatus!.counts.replays).toBeGreaterThan(0);
        expect(lazerStatus!.counts.replays).toBeLessThanOrEqual(manifest.lazer.scores * 2);

        const library = await openLibrary({
          paths: dataPaths(path.join(root, 'library')),
          builtinSkins: path.join(root, 'none'),
          local: first,
          logger: { warn: () => {}, error: () => {} },
        });
        const sets = await library.listBeatmapSets();
        const replays = await library.listReplays();
        const mergedSets = sets.filter((set) => set.alsoIn !== undefined).length;
        const mergedReplays = replays.filter((replay) => replay.alsoIn !== undefined).length;
        await first.close();

        const cached = open();
        const cachedTimes = await timed(cached);
        expect(cached.statuses().map((status) => status.counts)).toEqual(
          first.statuses().map((status) => status.counts),
        );
        const rescanStarted = performance.now();
        await cached.rescan();
        await settled(cached);
        const rescanMs = performance.now() - rescanStarted;
        expect(cached.statuses().map((status) => status.state)).toEqual(['ready', 'ready']);

        console.info(
          `local sources: stable ${stableStatus!.counts.beatmapSets} sets, ` +
            `${stableStatus!.counts.skins} skins, ${stableStatus!.counts.replays} replays; ` +
            `lazer ${lazerStatus!.counts.beatmapSets} sets (${lazerDifficulties} osu! difficulties), ` +
            `${lazerStatus!.counts.skins} skins, ${lazerStatus!.counts.replays} replays; ` +
            `merged list ${sets.length} sets (${mergedSets} in several sources), ` +
            `${replays.length} replays (${mergedReplays} in several sources). ` +
            `First start ${firstTimes.doneMs.toFixed(0)} ms; cached start listed in ` +
            `${cachedTimes.listedMs.toFixed(0)} ms, checked in ${cachedTimes.doneMs.toFixed(0)} ms; ` +
            `rescan ${rescanMs.toFixed(0)} ms`,
        );

        // lazer's files through ord:// resolution: .osu files match their MD5, replays their beatmap.
        for (const set of every(cached.listBeatmapSets('lazer'), 20)) {
          const difficulty = set.difficulties[0]!;
          const resolved = await cached.resolve('lazer', 'songs', [
            set.id.slice('lazer:'.length),
            ...difficulty.filename.split('/'),
          ]);
          expect(resolved.ok, difficulty.filename).toBe(true);
          if (!resolved.ok) continue;
          const md5 = createHash('md5')
            .update(await readFile(resolved.filePath))
            .digest('hex');
          expect(md5).toBe(difficulty.md5);
        }
        for (const replay of every(cached.listReplays('lazer'), 20)) {
          const resolved = await cached.resolve('lazer', 'replays', [
            `${replay.id.slice('lazer:'.length)}.osr`,
          ]);
          expect(resolved.ok, replay.id).toBe(true);
          if (!resolved.ok) continue;
          const header = parseOsr(new Uint8Array(await readFile(resolved.filePath)));
          if (header.beatmapMd5) expect(header.beatmapMd5.toLowerCase()).toBe(replay.beatmapMd5);
        }
        await cached.close();
      }, 900_000);

      it('leaves the osu! folders as they were', async () => {
        expect(await Promise.all(watched().map(listing))).toEqual(before);
      });
    });
  },
);
