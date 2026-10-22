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
    // them, one every millisecond. Most mismatches left are hits at the edge
    // of the exact hit windows (before 2025-07-10), spinner bonuses, and
    // slider tails decided by when exactly the game updated. Four replays
    // that matched when judged at the frames only no longer do: the engine
    // hits one or two slider tails more (the cursor's straight path between
    // frames passes through the follow circle), or one spinner bonus less.
    it.each([
      // Every supported mod: 88.1 % (398 of 452) match, and the score of
      // 87.6 % (396) does; the thresholds allow no fewer.
      ['r1', LOCAL_FILES.replaySetR1, 0.88, 0.876],
      // 52.8 % (130 of 246) match, 52.4 % (129) with the score; the
      // thresholds leave room for one more mismatch.
      ['validation', LOCAL_FILES.replaySetValidation, 0.524, 0.52],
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
