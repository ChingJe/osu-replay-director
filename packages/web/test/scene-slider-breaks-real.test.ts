/**
 * Guards the two call sites of the slider break definition against drift: the scene data and the
 * thumbnail count `sliderBreaksUntilFail`, while the time line marks breaks through its own scan
 * of the events (`timelineMarkers`). On real replays (local data) of both clients the two give
 * the same breaks, at the same moments; which missed part of a slider breaks the combo is the
 * engine's rule of each client. Only replays whose header says the combo broke are played, since
 * the others have nothing to count. The replays and beatmaps are local data; the suite is skipped
 * without them.
 */
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import {
  assistedFrames,
  createGame,
  createRules,
  failTime,
  parseBeatmap,
  parseOsr,
  processBeatmap,
  recordPlay,
  replayFrames,
  replayRulesOptions,
  sliderBreaksUntilFail,
  unsupportedMods,
} from '@ord/core';
import { expect, it } from 'vitest';
import { LOCAL_FILES, describeWithLocalData, localPath } from '../../../test-support/local-data.ts';
import { stableBeatmapIndex } from '../../../test-support/osu-songs.ts';
import { markersBeforeFail, timelineMarkers } from '../src/playback/timeline-markers.ts';

const TIMEOUT = 900_000;
/**
 * How many replays that broke their combo are played for each client at least, and the most: more
 * are played until a client's plays have shown a slider break.
 */
const SAMPLE = { stable: 8, lazer: 8 };
const MOST = 150;

describeWithLocalData(
  'the slider breaks of real plays in the scene data (local data)',
  [LOCAL_FILES.osuPaths, LOCAL_FILES.replaySetR1, LOCAL_FILES.replaySetValidation],
  () => {
    it(
      'counts as many slider breaks as the time line marks, in both clients',
      () => {
        const beatmaps = stableBeatmapIndex(localPath(LOCAL_FILES.osuPaths));
        const files = [LOCAL_FILES.replaySetR1, LOCAL_FILES.replaySetValidation].flatMap((set) => {
          const dir = localPath(set);
          return readdirSync(dir)
            .sort()
            .map((name) => path.join(dir, name));
        });
        const taken = { stable: 0, lazer: 0 };
        const counted = { stable: 0, lazer: 0 };
        const finished = (client: 'stable' | 'lazer'): boolean =>
          taken[client] >= MOST || (taken[client] >= SAMPLE[client] && counted[client] > 0);
        for (const name of files) {
          if (finished('stable') && finished('lazer')) break;
          if (!name.endsWith('.osr')) continue;
          const replay = parseOsr(readFileSync(name));
          if (finished(replay.client)) continue;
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
          const { events } = recordPlay(game, frames);
          const marked = markersBeforeFail(timelineMarkers(events), failTime(events)).filter(
            (marker) => marker.kind === 'sliderBreak',
          );
          const counts = sliderBreaksUntilFail(events);
          expect(counts, `${replay.client} play ${taken[replay.client]}`).toHaveLength(
            marked.length,
          );
          // The same breaks, not only as many: at the same moments.
          expect(counts.map((info) => info.time).sort((a, b) => a - b)).toEqual(
            marked.map((marker) => marker.time).sort((a, b) => a - b),
          );
          counted[replay.client] += counts.length;
        }
        expect(taken.stable).toBeGreaterThanOrEqual(SAMPLE.stable);
        expect(taken.lazer).toBeGreaterThanOrEqual(SAMPLE.lazer);
        // Each client's own rules find slider breaks in these plays.
        expect(counted.stable).toBeGreaterThan(0);
        expect(counted.lazer).toBeGreaterThan(0);
      },
      TIMEOUT,
    );
  },
);
