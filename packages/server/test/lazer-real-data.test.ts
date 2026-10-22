import { createHash } from 'node:crypto';
import { copyFile, mkdir, readFile, readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeRealDataWithHelper, helperExecutable } from '../../../test-support/helper.ts';
import { LOCAL_FILES, describeWithLocalData, localPath } from '../../../test-support/local-data.ts';
import { HelperClient } from '../src/helper/client.ts';
import type { LazerBeatmap, LazerIndexLine } from '../src/helper/protocol.ts';
import { readLazerRealm } from '../src/installs/lazer/read-realm.ts';
import { makeTempRoot, removeTempRoot } from './helpers.ts';

interface InstallManifest {
  lazer: { beatmapSets: number; beatmaps: number; scores: number };
}

/** The names, sizes and times of a folder's entries: what reading must leave unchanged. */
async function listing(folder: string): Promise<string[]> {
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

describeWithLocalData(
  "the user's osu!lazer database",
  [LOCAL_FILES.lazerInstall, LOCAL_FILES.osuInstallManifest],
  () => {
    describeRealDataWithHelper('read by the helper', () => {
      let root: string;
      let client: HelperClient;

      beforeAll(async () => {
        root = await makeTempRoot();
      });

      afterAll(async () => {
        await client?.close();
        await removeTempRoot(root);
      });

      it('indexes a copy and leaves the lazer folder unchanged', async () => {
        const lazer = localPath(LOCAL_FILES.lazerInstall);
        const manifest = JSON.parse(
          await readFile(localPath(LOCAL_FILES.osuInstallManifest), 'utf8'),
        ) as InstallManifest;
        const before = await listing(lazer);

        // The test copies the database itself (the only read of lazer's file), into a folder
        // that stands in for lazer's; the product code then copies that copy.
        const lazerCopy = path.join(root, 'lazer');
        await mkdir(lazerCopy);
        const copyStarted = performance.now();
        await copyFile(path.join(lazer, 'client.realm'), path.join(lazerCopy, 'client.realm'));
        const copyMs = performance.now() - copyStarted;

        const cacheDir = path.join(root, 'cache');
        client = new HelperClient({ executable: helperExecutable(), cacheDir });
        const started = performance.now();
        const read = await readLazerRealm({ client, lazerDir: lazerCopy, cacheDir });
        const totalMs = performance.now() - started;
        if (read.status !== 'ok') throw new Error(`read failed: ${JSON.stringify(read)}`);

        const { counts } = read.result;
        console.info(
          `lazer database: ${counts.beatmapSets} sets, ${counts.beatmaps} beatmaps, ` +
            `${counts.skins} skins, ${counts.scores} scores, ${counts.files} file usages; ` +
            `copy from the lazer folder ${copyMs.toFixed(0)} ms, snapshot + helper read ` +
            `${totalMs.toFixed(0)} ms (helper ${read.result.elapsedMs} ms)`,
        );
        expect(sameMagnitude(counts.beatmapSets, manifest.lazer.beatmapSets)).toBe(true);
        expect(sameMagnitude(counts.beatmaps, manifest.lazer.beatmaps)).toBe(true);
        expect(sameMagnitude(counts.scores, manifest.lazer.scores)).toBe(true);
        expect(read.result.schema.unknownProperties.length).toBeGreaterThan(0);

        const lines = (await readFile(read.indexPath, 'utf8'))
          .split('\n')
          .filter((line) => line !== '')
          .map((line) => JSON.parse(line) as LazerIndexLine);
        expect(lines.filter((line) => line.type === 'set')).toHaveLength(counts.beatmapSets);
        expect(lines.filter((line) => line.type === 'score')).toHaveLength(counts.scores);

        // Twenty osu! beatmaps spread over the index: their .osu file, found by the hash in
        // lazer's files folder, has the MD5 the index gives.
        const beatmaps: LazerBeatmap[] = lines.flatMap((line) =>
          line.type === 'set' && !line.deletePending
            ? line.beatmaps.filter((b) => b.ruleset === 'osu' && b.osuFile !== null)
            : [],
        );
        expect(beatmaps.length).toBeGreaterThan(20);
        const step = Math.floor(beatmaps.length / 20);
        for (let i = 0; i < 20; i++) {
          const beatmap = beatmaps[i * step]!;
          const hash = beatmap.sha256;
          const file = path.join(lazer, 'files', hash[0]!, hash.slice(0, 2), hash);
          const md5 = createHash('md5')
            .update(await readFile(file))
            .digest('hex');
          expect(md5).toBe(beatmap.md5);
        }

        expect(await listing(lazer)).toEqual(before);
      });
    });
  },
);
