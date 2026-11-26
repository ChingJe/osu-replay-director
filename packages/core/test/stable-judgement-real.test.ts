/**
 * Stable replays whose result depends on when stable judges the end of a slider: one that ends
 * between two replay frames still locks the object after it for the click of the frame that
 * judges it, so a head clicked there is shaken and missed; a missed head expires after a scoring
 * point due that millisecond; a frame that comes back in time is played at its own time stamp;
 * a slider whose end is a hair above a whole millisecond ends the millisecond before it.
 * Each replay's counts, max combo and score must match its header, and the object the manifest
 * names must end with the recorded result. The replays, beatmaps and manifest are local data
 * (`stable-judgement/manifest.json`).
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';
import { parseOsr } from '../src/index.ts';
import { LOCAL_FILES, describeWithLocalData, localPath } from '../../../test-support/local-data.ts';
import { stableBeatmapIndex } from '../../../test-support/osu-songs.ts';
import { playReplay } from '../../../test-support/replay-verification.ts';

interface Entry {
  /** `stable:<path>`, relative to the stable folder. */
  readonly replayFile: string;
  /** Index of an object whose result is checked. */
  readonly object?: number;
  /** Its final result: 300, 100, 50 or 0. */
  readonly result?: number;
  /** For a slider, whether its head is hit. */
  readonly headHit?: boolean;
}

describeWithLocalData(
  'stable slider ends and notelock on real replays (local data)',
  [LOCAL_FILES.stableJudgementManifest, LOCAL_FILES.osuPaths, LOCAL_FILES.stableInstall],
  () => {
    // One test per replay: each replays a whole beatmap, which is too slow to do for all of
    // them in one test. The suite body also runs (to collect skipped tests) when data is missing.
    const manifestPath = LOCAL_FILES.stableJudgementManifest.path;
    const entries: Entry[] =
      manifestPath === null
        ? []
        : (JSON.parse(readFileSync(manifestPath, 'utf8')) as { replays: Entry[] }).replays;

    it('has several replays', () => {
      expect(entries.length).toBeGreaterThan(2);
    });

    // Tests name the entry by its index: file names hold player names.
    it.each(entries.map((entry, index) => ({ entry, name: `replay ${index}` })))(
      '$name matches the header, with the recorded result for the object',
      ({ entry, name }) => {
        const beatmaps = stableBeatmapIndex(localPath(LOCAL_FILES.osuPaths));
        const stable = localPath(LOCAL_FILES.stableInstall);
        const problems: string[] = [];
        const file = /^stable:(.*)$/.exec(entry.replayFile)![1]!;
        const replay = parseOsr(readFileSync(path.join(stable, ...file.split('/'))));
        const played = playReplay(replay, readFileSync(beatmaps.get(replay.beatmapMd5!)!, 'utf8'));
        const { n300, n100, n50, miss } = replay.counts;
        const header = { n300, n100, n50, miss, maxCombo: replay.maxCombo, score: replay.score };
        if (JSON.stringify(played.got) !== JSON.stringify(header)) {
          problems.push(`${name}: ${JSON.stringify(played.got)} against ${JSON.stringify(header)}`);
        }
        if (entry.object !== undefined) {
          const events = played.events.filter(
            (event) => 'objectIndex' in event && event.objectIndex === entry.object,
          );
          const final = events.find((event) => event.type === 'judgement');
          if (final?.type !== 'judgement' || final.result !== entry.result) {
            problems.push(`${name}: object ${entry.object} ends with ${JSON.stringify(final)}`);
          }
          const head = events.find(
            (event) => event.type === 'sliderPoint' && event.kind === 'head',
          );
          if (
            entry.headHit !== undefined &&
            (head?.type !== 'sliderPoint' || head.hit !== entry.headHit)
          ) {
            problems.push(`${name}: the head of object ${entry.object} is not ${entry.headHit}`);
          }
        }
        expect(problems).toEqual([]);
      },
      120_000,
    );
  },
);
