/**
 * The slider breaks a style pack counts, on real replays (local data) of both clients: at the
 * end of the play the count is the number of slider break markers of the time line (the same
 * definition, cut at the same fail). Only replays whose header says the combo broke are played,
 * since the others have nothing to count. The replays and beatmaps are local data; the suite is
 * skipped without them.
 */
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import {
  PackBeatmap,
  assistedFrames,
  buildPackPlayData,
  createGame,
  createRules,
  failTime,
  parseBeatmap,
  parseOsr,
  processBeatmap,
  recordPlay,
  replayFrames,
  replayRulesOptions,
  unsupportedMods,
} from '@ord/core';
import type { KeyRecord } from '@ord/core';
import { expect, it } from 'vitest';
import { LOCAL_FILES, describeWithLocalData, localPath } from '../../../test-support/local-data.ts';
import { stableBeatmapIndex } from '../../../test-support/osu-songs.ts';
import { markersBeforeFail, timelineMarkers } from '../src/playback/timeline-markers.ts';

const TIMEOUT = 900_000;
/** How many replays that broke their combo are played for each client. */
const SAMPLE = { stable: 6, lazer: 6 };

describeWithLocalData(
  'the slider breaks of real plays in a style pack (local data)',
  [LOCAL_FILES.osuPaths, LOCAL_FILES.replaySetR1],
  () => {
    it(
      'ends with as many slider breaks as the time line has markers, in both clients',
      () => {
        const beatmaps = stableBeatmapIndex(localPath(LOCAL_FILES.osuPaths));
        const folder = localPath(LOCAL_FILES.replaySetR1);
        const taken = { stable: 0, lazer: 0 };
        let counted = 0;
        const summary: string[] = [];
        for (const name of readdirSync(folder).sort()) {
          if (taken.stable >= SAMPLE.stable && taken.lazer >= SAMPLE.lazer) break;
          if (!name.endsWith('.osr')) continue;
          const replay = parseOsr(readFileSync(path.join(folder, name)));
          if (taken[replay.client] >= SAMPLE[replay.client]) continue;
          if (unsupportedMods(replay.mods, replay.client).length > 0) continue;
          const file = replay.beatmapMd5 ? beatmaps.get(replay.beatmapMd5) : undefined;
          if (file === undefined) continue;
          const rules = createRules(replayRulesOptions(replay));
          const beatmap = processBeatmap(parseBeatmap(readFileSync(file, 'utf8'), rules.client), {
            mods: rules.mods,
          });
          // A play whose longest combo is the full combo broke it nowhere.
          if (replay.maxCombo >= beatmap.maxCombo) continue;
          taken[replay.client]++;
          const frames = assistedFrames(
            replayFrames(replay, beatmap.timeOffset),
            beatmap,
            rules,
            replay.client,
          );
          const first = frames[0]?.position;
          const game = createGame(beatmap, { rules, ...(first ? { cursor: first } : {}) });
          const { events, record } = recordPlay(game, frames);
          const keys: KeyRecord = {
            presses: [[], []],
            other: [[], []],
            labels: ['K1', 'K2'],
            used: [],
          };
          const data = buildPackPlayData({
            record,
            keys,
            beatmap: new PackBeatmap(beatmap),
            events,
          });
          const markers = markersBeforeFail(timelineMarkers(events), failTime(events)).filter(
            (marker) => marker.kind === 'sliderBreak',
          );
          const end = Number.POSITIVE_INFINITY;
          expect(
            data.valueAt('count.sliderBreak', end),
            `${replay.client} ${path.basename(file)}`,
          ).toBe(markers.length);
          counted += markers.length;
          summary.push(`${replay.client} ${path.basename(file)}: ${markers.length} slider breaks`);
        }
        console.log(summary.join('\n'));
        expect(taken).toEqual(SAMPLE);
        expect(counted).toBeGreaterThan(0);
      },
      TIMEOUT,
    );
  },
);
