/**
 * Failed stable plays: the replays stable keeps of failed plays (its Replays folder), played by
 * stable's rules. Their header holds what stable judged up to the fail and through its fail
 * animation, and is the truth here. Every replay must fail where stable stopped recording (its
 * last frame, as the life bar graph tells), and the replays the engine reproduced when the
 * manifest was made must still match the header's counts and max combo (and score, where it
 * did). The replays, beatmaps and manifest are local data (`failed-replays/manifest.json`).
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';
import {
  createRules,
  parseBeatmap,
  parseOsr,
  processBeatmap,
  replayFrames,
  replayRulesOptions,
} from '../src/index.ts';
import { LOCAL_FILES, describeWithLocalData, localPath } from '../../../test-support/local-data.ts';
import { stableBeatmapIndex } from '../../../test-support/osu-songs.ts';
import { playReplay } from '../../../test-support/replay-verification.ts';

interface FailedReplay {
  /** `stable:<path>`, relative to the stable folder. */
  readonly replayFile: string;
  readonly reproduced: boolean;
  readonly scoreReproduced: boolean;
}

/** Playing some fifty replays takes a while. */
const TIMEOUT = 300_000;

describeWithLocalData(
  'failed stable replays (local data)',
  [LOCAL_FILES.failedReplaysManifest, LOCAL_FILES.osuPaths, LOCAL_FILES.stableInstall],
  () => {
    it(
      'fail at their last frame and match the header where they did before',
      () => {
        const manifest = JSON.parse(
          readFileSync(localPath(LOCAL_FILES.failedReplaysManifest), 'utf8'),
        ) as { replays: FailedReplay[] };
        const beatmaps = stableBeatmapIndex(localPath(LOCAL_FILES.osuPaths));
        const stable = localPath(LOCAL_FILES.stableInstall);
        expect(manifest.replays.length).toBeGreaterThan(30);
        const problems: string[] = [];
        let reproduced = 0;
        for (const [index, entry] of manifest.replays.entries()) {
          const file = /^stable:(.*)$/.exec(entry.replayFile)![1]!;
          const replay = parseOsr(readFileSync(path.join(stable, ...file.split('/'))));
          const text = readFileSync(beatmaps.get(replay.beatmapMd5!)!, 'utf8');
          const played = playReplay(replay, text);
          // Problems name the entry by its index: file names hold player names.
          const name = `replay ${index}`;
          const rules = createRules(replayRulesOptions(replay));
          expect(rules.recordedFail, name).toBe(true);
          const beatmap = processBeatmap(parseBeatmap(text, rules.client), { mods: rules.mods });
          const lastFrame = replayFrames(replay, beatmap.timeOffset).at(-1)!.time;
          const failed = played.events.find((event) => event.type === 'failed');
          if (failed?.time !== lastFrame) problems.push(`${name}: fails at ${failed?.time}`);
          const { n300, n100, n50, miss } = replay.counts;
          const header = { n300, n100, n50, miss, maxCombo: replay.maxCombo };
          const { score, ...got } = played.got;
          const matches = JSON.stringify(got) === JSON.stringify(header);
          if (matches) reproduced++;
          if (entry.reproduced && !matches) {
            problems.push(`${name}: ${JSON.stringify(got)} against ${JSON.stringify(header)}`);
          }
          if (entry.scoreReproduced && score !== replay.score) {
            problems.push(`${name}: score ${score} against ${replay.score}`);
          }
        }
        expect(problems).toEqual([]);
        // 33 of 48 when the manifest was made (the rest one miss off, or judged differently
        // before the fail); no fewer.
        expect(reproduced).toBeGreaterThanOrEqual(
          manifest.replays.filter((entry) => entry.reproduced).length,
        );
      },
      TIMEOUT,
    );
  },
);
