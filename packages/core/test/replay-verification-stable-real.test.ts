/**
 * Regression test for how well the rules reproduce real replays: the share
 * of replays whose judgement counts and max combo match the replay's
 * record, and the share whose score matches too. This file: stable's rules
 * on stable replays, for the mods that leave the beatmap unchanged; HR and
 * EZ, and lazer, have files of their own so that Vitest plays them in
 * parallel. The replays and beatmaps are local data; the suite is skipped
 * without them.
 */
import { expect, it } from 'vitest';
import { LOCAL_FILES, describeWithLocalData, localPath } from '../../../test-support/local-data.ts';
import { stableBeatmapIndex } from '../../../test-support/osu-songs.ts';
import { verifyReplays } from '../../../test-support/replay-verification.ts';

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
      // Held out, with HT, TD, SO, NF and FL: 97.2 % (70 of 72) match; the
      // threshold leaves room for one more mismatch, not for a regression.
      // The score matches for 76.4 % (55 of 72), and the threshold allows no fewer.
      ['validation', LOCAL_FILES.replaySetValidation, 0.95, 0.76],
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
  },
);
