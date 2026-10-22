/**
 * Regression test for how well the rules reproduce real replays (see
 * replay-verification-stable-real.test.ts): stable's rules on the stable
 * replays with HR or EZ. The replays and beatmaps are local data; the
 * suite is skipped without them.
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
  'stable rules on real stable HR and EZ replays (local data)',
  [LOCAL_FILES.osuPaths, LOCAL_FILES.replaySetR1, LOCAL_FILES.replaySetValidation],
  () => {
    const beatmaps = () => stableBeatmapIndex(localPath(LOCAL_FILES.osuPaths));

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
