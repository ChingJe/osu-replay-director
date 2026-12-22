import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { AppliedMod } from '@ord/core';
import { parseBeatmap, processBeatmap } from '@ord/core';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeRealDataWithHelper, helperExecutable } from '../../../test-support/helper.ts';
import { LOCAL_FILES, describeWithLocalData, localPath } from '../../../test-support/local-data.ts';
import { HelperClient } from '../src/helper/client.ts';
import { makeTempRoot, removeTempRoot } from './helpers.ts';

/** `pp/official.manifest.json`: values osu-tools gives for beatmaps of the stable Songs folder. */
interface OfficialManifest {
  calculatorVersion: string;
  beatmaps: {
    osuPath: string;
    md5: string;
    formatVersion: number;
    mods: AppliedMod[];
    starRating: number;
    maxCombo: number;
    ssPp: number;
  }[];
  /** Beatmaps with timing lines or objects osu!lazer leaves out, which change the maximum combo. */
  lazerMaxCombos: { osuPath: string; md5: string; maxCombo: number }[];
}

describeWithLocalData(
  'star ratings and pp of real beatmaps against osu-tools',
  [LOCAL_FILES.ppOfficialManifest, LOCAL_FILES.stableInstall],
  () => {
    describeRealDataWithHelper('with the real helper', () => {
      let root: string;
      let client: HelperClient;
      let manifest: OfficialManifest;

      beforeAll(async () => {
        root = await makeTempRoot();
        client = new HelperClient({ executable: helperExecutable(), cacheDir: root });
        const file = localPath(LOCAL_FILES.ppOfficialManifest);
        manifest = JSON.parse(await readFile(file, 'utf8')) as OfficialManifest;
      });

      afterAll(async () => {
        await client.close();
        await removeTempRoot(root);
      });

      it('match bit for bit, with times on the gameplay timeline', async () => {
        const { calculatorVersion } = await client.ppInfo();
        // Another calculator may compute other values: the manifest must be measured again.
        expect(calculatorVersion).toBe(manifest.calculatorVersion);
        expect(manifest.beatmaps.length).toBeGreaterThan(0);
        const songs = path.join(localPath(LOCAL_FILES.stableInstall), 'Songs');
        for (const entry of manifest.beatmaps) {
          const file = path.join(songs, ...entry.osuPath.split('/'));
          const bytes = await readFile(file);
          expect(createHash('md5').update(bytes).digest('hex'), entry.osuPath).toBe(entry.md5);
          const result = await client.ppDifficulty({ path: file, mods: entry.mods });
          expect(result.starRating, entry.osuPath).toBe(entry.starRating);
          expect(result.maxCombo, entry.osuPath).toBe(entry.maxCombo);
          expect(result.ssPp, entry.osuPath).toBe(entry.ssPp);
          const [stars] = (await client.ppStars({ beatmaps: [{ path: file, mods: entry.mods }] }))
            .results;
          expect(stars).toMatchObject({ ok: true, starRating: entry.starRating });
          // The application's own reading of the file puts the objects where gameplay has them
          // (24 ms later for formats before v5); the star ratings over time follow them.
          const processed = processBeatmap(parseBeatmap(bytes.toString('utf8'), 'lazer'));
          expect(processed.formatVersion).toBe(entry.formatVersion);
          expect(result.timedStars.map((point) => point.time)).toEqual(
            processed.hitObjects.map((object) => object.time),
          );
        }
      });

      it('match the maximum combo of beatmaps lazer reads only in part', async () => {
        expect(manifest.lazerMaxCombos.length).toBeGreaterThan(0);
        const songs = path.join(localPath(LOCAL_FILES.stableInstall), 'Songs');
        for (const entry of manifest.lazerMaxCombos) {
          const bytes = await readFile(path.join(songs, ...entry.osuPath.split('/')));
          expect(createHash('md5').update(bytes).digest('hex'), entry.osuPath).toBe(entry.md5);
          const maxComboFor = (client: 'stable' | 'lazer') =>
            processBeatmap(parseBeatmap(bytes.toString('utf8'), client)).maxCombo;
          expect(maxComboFor('lazer'), entry.osuPath).toBe(entry.maxCombo);
          expect(maxComboFor('stable'), entry.osuPath).not.toBe(entry.maxCombo);
        }
      });
    });
  },
);
