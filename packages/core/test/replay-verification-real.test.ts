/**
 * Regression test for how well stable's rules reproduce real stable
 * replays: the share of replays whose judgement counts and max combo match
 * their header, and the share whose score matches too, for the mods that
 * leave the beatmap unchanged and, separately, for HR and EZ. The
 * replays and beatmaps are local data; the suite is skipped without them.
 */
import { expect, it } from 'vitest';
import { LOCAL_FILES, describeWithLocalData, localPath } from '../../../test-support/local-data.ts';
import { stableBeatmapIndex } from '../../../test-support/osu-songs.ts';
import {
  BEATMAP_CHANGING_MODS,
  UNCHANGED_BEATMAP_MODS,
  verifyReplays,
} from '../../../test-support/replay-verification.ts';

/** Playing a few hundred replays takes a while. */
const TIMEOUT = 600_000;

describeWithLocalData(
  'stable rules on real stable replays (local data)',
  [LOCAL_FILES.osuPaths, LOCAL_FILES.replaySetR1, LOCAL_FILES.replaySetValidation],
  () => {
    const beatmaps = () => stableBeatmapIndex(localPath(LOCAL_FILES.osuPaths));

    it.each([
      // The set the rules were fitted to: every replay matches; the score of
      // 91.1 % (276 of 303) does, and the threshold allows no fewer.
      ['r1', LOCAL_FILES.replaySetR1, 1, 0.91],
      // Held out, with HT, TD, SO, NF and FL: 95.8 % (69 of 72) match; the
      // threshold leaves room for one more mismatch, not for a regression.
      // The score matches for 73.6 % (53 of 72), and the threshold allows no fewer.
      ['validation', LOCAL_FILES.replaySetValidation, 0.94, 0.73],
    ])(
      'matches counts, combo and score of the %s set at least as often as before',
      (_name, folder, rate, scoreRate) => {
        const report = verifyReplays({ replayDir: localPath(folder), beatmaps: beatmaps() });
        expect(report.errors).toEqual([]);
        expect(report.played).toBeGreaterThan(50);
        expect(report.overall.both / report.overall.replays).toBeGreaterThanOrEqual(rate);
        expect(report.overall.score / report.overall.replays).toBeGreaterThanOrEqual(scoreRate);
      },
      TIMEOUT,
    );

    it.each([
      // HR (349 replays, none with EZ): 99.7 % (348) match, and the score of
      // 90.0 % (314) does; the thresholds allow no fewer.
      ['r1', LOCAL_FILES.replaySetR1, 0.997, 0.899],
      // HR (23) and EZ (21): 95.5 % (42 of 44) match, 77.3 % (34) with the
      // score; the thresholds leave room for one more mismatch.
      ['validation', LOCAL_FILES.replaySetValidation, 0.93, 0.75],
    ])(
      'matches counts and combo of the HR and EZ replays of the %s set at least as often as before',
      (_name, folder, rate, scoreRate) => {
        const report = verifyReplays({
          replayDir: localPath(folder),
          beatmaps: beatmaps(),
          mods: [...UNCHANGED_BEATMAP_MODS, ...BEATMAP_CHANGING_MODS],
          requireAny: BEATMAP_CHANGING_MODS,
        });
        expect(report.errors).toEqual([]);
        expect(report.played).toBeGreaterThan(40);
        expect(report.overall.both / report.overall.replays).toBeGreaterThanOrEqual(rate);
        expect(report.overall.score / report.overall.replays).toBeGreaterThanOrEqual(scoreRate);
      },
      TIMEOUT,
    );
  },
);
