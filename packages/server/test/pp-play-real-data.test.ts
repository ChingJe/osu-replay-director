/**
 * The pp of an exported play against osu-tools: real replays are played by the engine, their
 * events turned into judgement snapshots (`scoreSnapshots`, what an export's widgets send) and
 * computed by the helper's `pp.play`. The final snapshot must hold the replay's own record (the
 * header's counts, combo and stable score; a lazer replay's every statistic), and the final pp
 * must be the one osu-tools gives the replay: stable replays by `simulate -l` with the header's
 * values, lazer replays by osu-tools' replay flow. A few snapshots in the middle of a play are
 * checked against `simulate` on the beatmap cut after as many objects.
 *
 * The replays, beatmaps and osu-tools' values are local data (`pp/plays.manifest.json`).
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { createRules, parseOsr, replayRulesOptions, scoreSnapshots } from '@ord/core';
import type { Replay, ScoreSnapshot, ScoreStatistics } from '@ord/core';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeRealDataWithHelper, helperExecutable } from '../../../test-support/helper.ts';
import {
  LOCAL_DIR,
  LOCAL_FILES,
  describeWithLocalData,
  localPath,
} from '../../../test-support/local-data.ts';
import { playReplay } from '../../../test-support/replay-verification.ts';
import { HelperClient } from '../src/helper/client.ts';
import { makeTempRoot, removeTempRoot } from './helpers.ts';

interface PartialCase {
  /** Objects judged at the snapshot (the last snapshot with that many). */
  objects: number;
  statistics: ScoreStatistics;
  maxCombo: number;
  legacyTotalScore?: number;
  /** osu-tools' `simulate` on the beatmap cut after `objects` objects. */
  pp: number;
}

interface PlayCase {
  replayFile: string;
  osuPath: string;
  client: 'stable' | 'lazer';
  mods: string;
  pp: number;
  partial: PartialCase[];
}

interface PlaysManifest {
  calculatorVersion: string;
  cases: PlayCase[];
}

/** Playing a few dozen replays and computing their pp over time. */
const TIMEOUT = 600_000;

/**
 * The final pp is computed by the same calculator from the same values, so it must agree to
 * rounding: what is left is the order of floating-point operations.
 */
const FINAL_TOLERANCE = 1e-9;

/**
 * In the middle of a play the helper takes the difficulty of the beatmap so far from the whole
 * beatmap's timed attributes, while osu-tools computes the cut beatmap on its own; the two may
 * differ slightly (by 0.05 % at most when this was written).
 */
const PARTIAL_TOLERANCE = 0.002;

/** Lazer's names of the statistics `ScoreStatistics` keeps. */
const LAZER_NAMES: Record<keyof ScoreStatistics, string> = {
  great: 'great',
  ok: 'ok',
  meh: 'meh',
  miss: 'miss',
  largeTickHit: 'large_tick_hit',
  largeTickMiss: 'large_tick_miss',
  smallTickHit: 'small_tick_hit',
  smallTickMiss: 'small_tick_miss',
  sliderTailHit: 'slider_tail_hit',
};

/** The replay's own record of what the final snapshot holds. */
function recorded(replay: Replay): Partial<ScoreSnapshot> {
  if (replay.client === 'stable') {
    const { n300, n100, n50, miss } = replay.counts;
    return {
      maxCombo: replay.maxCombo,
      statistics: expect.objectContaining({ great: n300, ok: n100, meh: n50, miss }),
      legacyTotalScore: replay.score,
    };
  }
  const statistics = {} as Record<string, number>;
  for (const [key, name] of Object.entries(LAZER_NAMES)) {
    statistics[key] = replay.lazer?.statistics[name as never] ?? 0;
  }
  return { maxCombo: replay.maxCombo, statistics: statistics as unknown as ScoreStatistics };
}

describeWithLocalData(
  'pp of exported real plays against osu-tools',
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
        const file = localPath(LOCAL_FILES.ppPlaysManifest);
        manifest = JSON.parse(await readFile(file, 'utf8')) as PlaysManifest;
        songs = path.join(localPath(LOCAL_FILES.stableInstall), 'Songs');
      });

      afterAll(async () => {
        await client.close();
        await removeTempRoot(root);
      });

      it(
        'counts what the replay records and computes the pp osu-tools does',
        async () => {
          const { calculatorVersion } = await client.ppInfo();
          // Another calculator may compute other values: the manifest must be made again.
          expect(calculatorVersion).toBe(manifest.calculatorVersion);
          expect(manifest.cases.length).toBeGreaterThan(20);
          let finalDifference = 0;
          let partialDifference = 0;
          for (const entry of manifest.cases) {
            const label = `${entry.client} ${entry.mods} ${entry.replayFile}`;
            const replay = parseOsr(await readFile(path.join(LOCAL_DIR, entry.replayFile)));
            const beatmapFile = path.join(songs, ...entry.osuPath.split('/'));
            const played = playReplay(replay, await readFile(beatmapFile, 'utf8'));
            // The mods an export hands over: the rules' (see `loadExportPlay`).
            const { mods } = createRules(replayRulesOptions(replay));
            const snapshots = scoreSnapshots(played.events, played.beatmap, replay.client, mods);

            // One snapshot per judged object, at the time it was judged.
            expect(
              snapshots.map((snapshot) => snapshot.time),
              label,
            ).toEqual(
              played.events
                .filter((event) => event.type === 'judgement')
                .map((event) => event.time),
            );
            const last = snapshots.at(-1);
            expect(last?.objects, label).toBe(played.beatmap.hitObjects.length);
            expect(last, label).toMatchObject(recorded(replay));
            if (replay.client === 'lazer') expect(last?.legacyTotalScore, label).toBeUndefined();

            const performance = await client.ppPlay({
              path: beatmapFile,
              mods: [...mods],
              snapshots,
            });
            expect(performance.points.length, label).toBe(snapshots.length);
            const relative = Math.abs(performance.finalPp - entry.pp) / entry.pp;
            finalDifference = Math.max(finalDifference, relative);
            expect(relative, `${label}: ${performance.finalPp} vs ${entry.pp}`).toBeLessThan(
              FINAL_TOLERANCE,
            );

            for (const partial of entry.partial) {
              const index = snapshots.findLastIndex(
                (snapshot) => snapshot.objects === partial.objects,
              );
              const snapshot = snapshots[index];
              const { statistics, maxCombo, legacyTotalScore } = partial;
              expect(snapshot, `${label} at ${partial.objects}`).toEqual({
                time: snapshot?.time,
                objects: partial.objects,
                statistics,
                maxCombo,
                ...(legacyTotalScore === undefined ? {} : { legacyTotalScore }),
              });
              const pp = performance.points[index]!.pp;
              partialDifference = Math.max(
                partialDifference,
                Math.abs(pp - partial.pp) / partial.pp,
              );
              expect(
                Math.abs(pp - partial.pp) / partial.pp,
                `${label} at ${partial.objects}: ${pp} vs ${partial.pp}`,
              ).toBeLessThan(PARTIAL_TOLERANCE);
            }
          }
          console.info(
            `${manifest.cases.length} plays: final pp within ${finalDifference.toExponential(2)}, ` +
              `mid-play within ${partialDifference.toExponential(2)} (relative)`,
          );
        },
        TIMEOUT,
      );
    });
  },
);
