/**
 * The player's timeline markers on real replays (local data): played the way the player plays
 * them (`playback-setup.ts`, `session.ts`), the misses the timeline marks are the engine's,
 * and the misses the replay's header records whenever the engine reproduces the header's
 * counts; every slider break the timeline marks is a missed part of a slider that breaks the
 * combo, on a slider stable judges below a 300. The replays and
 * beatmaps are local data; the suite is skipped without them.
 */
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import {
  assistedFrames,
  createGame,
  createRules,
  framesWithUpdates,
  parseBeatmap,
  parseOsr,
  processBeatmap,
  recordPlay,
  replayFrames,
  replayRulesOptions,
  unsupportedMods,
} from '@ord/core';
import { failTime } from '@ord/core';
import type { GameEvent, JudgementEvent, Replay } from '@ord/core';
import { expect, it } from 'vitest';
import { LOCAL_FILES, describeWithLocalData, localPath } from '../../../test-support/local-data.ts';
import { stableBeatmapIndex } from '../../../test-support/osu-songs.ts';
import {
  markerCounts,
  markersBeforeFail,
  timelineMarkers,
} from '../src/playback/timeline-markers.ts';

/** Playing every replay of both sets takes a while. */
const TIMEOUT = 900_000;

/** The header's counts as the engine counts them. */
function headerCounts(replay: Replay): readonly number[] {
  const { n300, n100, n50, miss } = replay.counts;
  return [n300, n100, n50, miss];
}

/** What is wrong with the slider breaks of one play, if anything. */
function sliderBreakProblems(
  events: readonly GameEvent[],
  breaks: readonly { time: number; objectIndex: number }[],
  stable: boolean,
): string[] {
  const problems: string[] = [];
  const results = new Map<number, JudgementEvent>();
  for (const event of events) if (event.type === 'judgement') results.set(event.objectIndex, event);
  for (const mark of breaks) {
    const judgement = results.get(mark.objectIndex);
    if (judgement?.objectKind !== 'slider') {
      problems.push(
        `slider break at ${mark.time} on a ${judgement?.objectKind ?? 'unknown'} object`,
      );
      continue;
    }
    const missedPoint = events.some(
      (event) =>
        event.type === 'sliderPoint' &&
        event.objectIndex === mark.objectIndex &&
        event.time === mark.time &&
        !event.hit &&
        // A missed tail keeps the combo in both clients (lazer's Strict mod, which breaks it,
        // aside); a lazer play that does break on a tail is allowed here.
        (!stable || event.kind !== 'tail'),
    );
    if (!missedPoint)
      problems.push(`slider break at ${mark.time} without a missed part that breaks the combo`);
    // Stable gives a slider with a missed part less than a 300.
    if (stable && judgement.result === 300) {
      problems.push(`slider break at ${mark.time} on a slider judged 300`);
    }
  }
  return problems;
}

describeWithLocalData(
  "the player's timeline markers on real replays (local data)",
  [LOCAL_FILES.osuPaths, LOCAL_FILES.replaySetR1, LOCAL_FILES.replaySetValidation],
  () => {
    const beatmaps = () => stableBeatmapIndex(localPath(LOCAL_FILES.osuPaths));

    it.each([
      // The engine reproduces the header's counts of 96.9 % of r1 (1,070 of 1,104 played) and
      // 79.0 % of the validation set (286 of 362; lazer's legacy header counts differ from its
      // statistics more often); the thresholds leave room for a few more mismatches.
      ['r1', LOCAL_FILES.replaySetR1, 0.95],
      ['validation', LOCAL_FILES.replaySetValidation, 0.75],
    ])(
      'marks the misses of the header and only real slider breaks in the %s set',
      (name, folder, sameShare) => {
        const index = beatmaps();
        const dir = localPath(folder);
        let played = 0;
        let sameCounts = 0;
        let sliderBreaks = 0;
        let sameMisses = 0;
        const problems: string[] = [];
        for (const file of readdirSync(dir).sort()) {
          if (!file.endsWith('.osr')) continue;
          const replay = parseOsr(readFileSync(path.join(dir, file)));
          if (unsupportedMods(replay.mods, replay.client).length > 0) continue;
          const beatmapPath = replay.beatmapMd5 ? index.get(replay.beatmapMd5) : undefined;
          if (!beatmapPath) continue;
          played++;

          const rules = createRules(replayRulesOptions(replay));
          const beatmap = processBeatmap(
            parseBeatmap(readFileSync(beatmapPath, 'utf8'), rules.client),
            {
              mods: rules.mods,
            },
          );
          const frames = assistedFrames(
            replayFrames(replay, beatmap.timeOffset),
            beatmap,
            rules,
            replay.client,
          );
          const first = frames[0]?.position;
          const game = createGame(beatmap, { rules, ...(first ? { cursor: first } : {}) });
          const { events } = recordPlay(game, framesWithUpdates(frames, game.rules.updates));
          const fail = failTime(events);
          const markers = markersBeforeFail(timelineMarkers(events), fail);
          const counts = markerCounts(markers);
          sliderBreaks += counts.sliderBreak;
          const label = `${name}/${file}`;

          // The timeline leaves out what the engine misses after a fail, nothing else.
          if (fail === null && counts.miss !== game.counts.countMiss) {
            problems.push(
              `${label}: ${counts.miss} miss markers, the engine ${game.counts.countMiss}`,
            );
          }
          if (counts.miss === replay.counts.miss) sameMisses++;
          const engine = game.counts;
          const engineCounts = [engine.count300, engine.count100, engine.count50, engine.countMiss];
          if (fail === null && engineCounts.join() === headerCounts(replay).join()) {
            sameCounts++;
            if (counts.miss !== replay.counts.miss) {
              problems.push(
                `${label}: ${counts.miss} miss markers, the header ${replay.counts.miss}`,
              );
            }
          }
          const breaks = markers.filter((marker) => marker.kind === 'sliderBreak');
          for (const problem of sliderBreakProblems(events, breaks, replay.client === 'stable')) {
            problems.push(`${label}: ${problem}`);
          }
        }
        console.log(
          `${name}: ${played} replays played, ${sameCounts} with the header's counts, ${sameMisses} with its misses, ${sliderBreaks} slider breaks`,
        );
        expect(problems).toEqual([]);
        expect(played).toBeGreaterThan(50);
        expect(sameCounts / played).toBeGreaterThanOrEqual(sameShare);
        expect(sliderBreaks).toBeGreaterThan(0);
      },
      TIMEOUT,
    );
  },
);
