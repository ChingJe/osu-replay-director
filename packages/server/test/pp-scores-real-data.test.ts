/**
 * The pp of the library's list against osu-tools: for every finished play of the plays manifest
 * the test builds the input the list builds for that replay (`scoreInput`: a stable replay's
 * header counts with tick and tail fields 0, plus its total score when Classic is on and ScoreV2
 * is not; a lazer replay's full statistics) and computes it with the helper's `pp.scores`. The
 * pp must be the one osu-tools gives the same play: stable replays by `simulate -l` with the
 * header's values, lazer replays by osu-tools' replay flow.
 *
 * Failed plays are left out: the list gives them no pp (osu! gives none), and what the manifest
 * holds for them is the pp of the beatmap cut where they ended, which the player computes.
 *
 * The replays, beatmaps and osu-tools' values are local data (`pp/plays.manifest.json`).
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { parseBeatmap, parseOsr } from '@ord/core';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeRealDataWithHelper, helperExecutable } from '../../../test-support/helper.ts';
import { LOCAL_FILES, describeWithLocalData } from '../../../test-support/local-data.ts';
import {
  playReplayPath,
  readPlaysManifest,
  stableSongsFolder,
} from '../../../test-support/plays-manifest.ts';
import type { PlayCase, PlaysManifest } from '../../../test-support/plays-manifest.ts';
import { HelperClient } from '../src/helper/client.ts';
import type { PpScore } from '../src/helper/protocol.ts';
import { describeReplay } from '../src/model/replays.ts';
import { isUnfinishedPlay, scoreInput } from '../src/performance/inputs.ts';
import { makeTempRoot, removeTempRoot } from './helpers.ts';

const TIMEOUT = 600_000;

/**
 * The list's pp is computed by the same calculator from the same values osu-tools is given, so
 * it must agree to rounding: what is left is the order of floating-point operations (the same
 * tolerance as the final pp of the player's test).
 */
const TOLERANCE = 1e-9;

describeWithLocalData(
  'pp of the list against osu-tools',
  [LOCAL_FILES.ppPlaysManifest, LOCAL_FILES.stableInstall],
  () => {
    describeRealDataWithHelper('with the real helper', () => {
      let root: string;
      let client: HelperClient;
      let manifest: PlaysManifest;
      let songs: string;

      beforeAll(async () => {
        root = await makeTempRoot();
        client = new HelperClient({ executable: helperExecutable(), cacheDir: root });
        manifest = await readPlaysManifest();
        songs = stableSongsFolder();
      });

      afterAll(async () => {
        await client.close();
        await removeTempRoot(root);
      });

      it(
        'computes the pp osu-tools gives the same finished plays',
        async () => {
          const { calculatorVersion } = await client.ppInfo();
          expect(calculatorVersion).toBe(manifest.calculatorVersion);
          // The manifest's `failed` flag and the list's own rule (which gives a play no pp) must
          // agree on every play, so the plays compared are exactly those the list gives a pp.
          const finished: PlayCase[] = [];
          const labels: string[] = [];
          const inputs: PpScore[] = [];
          for (const entry of manifest.cases) {
            const replay = parseOsr(await readFile(playReplayPath(entry.replayFile)));
            const info = describeReplay(replay, path.basename(entry.replayFile));
            expect(info.client, entry.replayFile).toBe(entry.client);
            const beatmapFile = path.join(songs, ...entry.osuPath.split('/'));
            const objectCount = parseBeatmap(await readFile(beatmapFile, 'utf8'), 'stable')
              .hitObjects.length;
            expect(isUnfinishedPlay(info, objectCount), entry.replayFile).toBe(
              entry.failed === true,
            );
            if (entry.failed === true) continue;
            finished.push(entry);
            labels.push(`${entry.client} ${entry.mods}`);
            inputs.push(scoreInput(info, beatmapFile, replay.lazer));
          }
          expect(manifest.cases.length - finished.length).toBeGreaterThan(0);
          // Both clients and a good number of plays must take part.
          expect(finished.length).toBeGreaterThan(10);
          for (const client of ['stable', 'lazer']) {
            expect(
              finished.some((entry) => entry.client === client),
              client,
            ).toBe(true);
          }

          const { results } = await client.ppScores({ scores: inputs });
          expect(results.length).toBe(inputs.length);
          let worst = 0;
          results.forEach((result, index) => {
            const entry = finished[index]!;
            const label = `${labels[index]!} ${entry.replayFile}`;
            if (!result.ok) throw new Error(`${label}: ${result.error.message}`);
            const relative = Math.abs(result.pp - entry.pp) / entry.pp;
            worst = Math.max(worst, relative);
            expect(relative, `${label}: ${result.pp} vs ${entry.pp}`).toBeLessThan(TOLERANCE);
          });
          console.info(
            `${results.length} finished plays: list pp within ${worst.toExponential(2)}`,
          );
        },
        TIMEOUT,
      );
    });
  },
);
