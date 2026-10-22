/**
 * Regression test for how well the rules reproduce real replays (see
 * replay-verification-stable-real.test.ts): lazer's rules on lazer
 * replays, compared on every statistic as well as the max combo and score.
 * The replays and beatmaps are local data; the suite is skipped without
 * them.
 */
import { expect, it } from 'vitest';
import { LOCAL_FILES, describeWithLocalData, localPath } from '../../../test-support/local-data.ts';
import { stableBeatmapIndex } from '../../../test-support/osu-songs.ts';
import { verifyReplays } from '../../../test-support/replay-verification.ts';

/** Playing a few hundred replays takes a while. */
const TIMEOUT = 600_000;

describeWithLocalData(
  'lazer rules on real lazer replays (local data)',
  [LOCAL_FILES.osuPaths, LOCAL_FILES.replaySetR1, LOCAL_FILES.replaySetValidation],
  () => {
    const beatmaps = () => stableBeatmapIndex(localPath(LOCAL_FILES.osuPaths));

    // Judged at the recorded frames and at lazer's display updates between
    // them, one every millisecond; from release 2025.530.0, which records a
    // frame at every judgement, slider points and deadlines are judged at
    // the recorded frames only. Most mismatches left are hits at the edge
    // of the exact hit windows (before 2025-07-10), spinner bonuses, and
    // slider tails decided by when exactly the game updated (the cursor's
    // straight path between frames is not the one the game saw).
    it.each([
      // Every supported mod: 88.5 % (400 of 452) match, with the score
      // too; the thresholds allow no fewer.
      ['r1', LOCAL_FILES.replaySetR1, 0.884, 0.884],
      // 57.7 % (142 of 246) match, with the score too; the thresholds
      // leave room for one more mismatch.
      ['validation', LOCAL_FILES.replaySetValidation, 0.573, 0.573],
    ])(
      'matches the statistics, combo and score of the %s set at least as often as before',
      (_name, folder, rate, scoreRate) => {
        const report = verifyReplays({
          replayDir: localPath(folder),
          beatmaps: beatmaps(),
          client: 'lazer',
          mods: null,
        });
        expect(report.errors).toEqual([]);
        expect(report.played).toBeGreaterThan(200);
        expect(report.overall.both / report.overall.replays).toBeGreaterThanOrEqual(rate);
        expect(report.overall.score / report.overall.replays).toBeGreaterThanOrEqual(scoreRate);
      },
      TIMEOUT,
    );
  },
);
