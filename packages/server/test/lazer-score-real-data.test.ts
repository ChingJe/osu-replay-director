import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { expect, it } from 'vitest';
import { parseOsr } from '@ord/core';
import { LOCAL_FILES, describeWithLocalData, localPath } from '../../../test-support/local-data.ts';
import { describeReplay } from '../src/library/replays.ts';

/** What the replay set's manifest says of a score, as the osu! API reported it. */
interface ManifestEntry {
  client: 'stable' | 'lazer';
  rank: string;
  /** Rounded to 6 decimals by the API. */
  accuracy: number;
  replayFile: string;
}

describeWithLocalData(
  'the grade and accuracy of lazer replays, against the osu! API',
  [LOCAL_FILES.replaySetManifest],
  () => {
    it('match what the osu! website says of each score', async () => {
      const manifestPath = localPath(LOCAL_FILES.replaySetManifest);
      const manifest = JSON.parse(await readFile(manifestPath, 'utf8')) as {
        replays: ManifestEntry[];
      };
      const lazer = manifest.replays.filter((entry) => entry.client === 'lazer');
      expect(lazer.length).toBeGreaterThan(0);
      let withRank = 0;
      for (const entry of lazer) {
        const file = path.join(path.dirname(manifestPath), entry.replayFile);
        const stored = describeReplay(parseOsr(await readFile(file)), path.basename(file));
        const context = `replay ${entry.replayFile}`;
        expect(stored.accuracy, context).toBeCloseTo(entry.accuracy, 5);
        // Files of older lazer versions carry no grade.
        if (stored.rank !== undefined) {
          withRank++;
          expect(stored.rank, context).toBe(entry.rank);
        }
      }
      console.info(
        `lazer replays: the accuracy of ${lazer.length} and the grade of ${withRank} as the ` +
          'osu! API gives them',
      );
      expect(withRank).toBeGreaterThan(0);
    });
  },
);
