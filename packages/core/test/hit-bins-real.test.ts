/**
 * The distribution of the hit errors of real replays (local data): its bins count the hits the
 * unstable rate counts, at every time; they agree with the bins worked out again from the
 * engine's own events; their total is within what the replay's header records; and their middles
 * are in the unit of the unstable rate, which differs between the clients under a rate mod. The
 * replays and beatmaps are local data; the suite is skipped without them.
 */
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';
import { LOCAL_FILES, describeWithLocalData, localPath } from '../../../test-support/local-data.ts';
import { stableBeatmapIndex } from '../../../test-support/osu-songs.ts';
import { assistedFrames } from '../src/assist/assist.ts';
import { parseBeatmap } from '../src/beatmap/parser.ts';
import { createGame } from '../src/game/game.ts';
import { HIT_ERROR_BINS, hitBinsAt } from '../src/hud/hit-bins.ts';
import { recentHits } from '../src/hud/hud-values.ts';
import { recordPlay } from '../src/hud/play-record.ts';
import { clockRate } from '../src/mods.ts';
import { processBeatmap } from '../src/objects/process.ts';
import { replayFrames } from '../src/replay/frames.ts';
import { parseOsr } from '../src/replay/osr.ts';
import { replayRulesOptions } from '../src/replay/rules-options.ts';
import type { Replay } from '../src/replay/types.ts';
import { createRules, unsupportedMods } from '../src/rules/create.ts';

/** Playing a few dozen replays takes a while. */
const TIMEOUT = 600_000;

/** How many replays of each kind are played. */
const SAMPLE = { stable: 3, stableSpeed: 2, lazer: 3, lazerSpeed: 2 } as const;

type Kind = keyof typeof SAMPLE;

function kindOf(replay: Replay): Kind {
  const speed = clockRate(replay.mods) !== 1;
  if (replay.client === 'lazer') return speed ? 'lazerSpeed' : 'lazer';
  return speed ? 'stableSpeed' : 'stable';
}

/** The 300s, 100s and 50s the replay records, added up. */
function recordedHits(replay: Replay): number {
  if (replay.lazer) {
    const { great = 0, ok = 0, meh = 0 } = replay.lazer.statistics;
    return great + ok + meh;
  }
  return replay.counts.n300 + replay.counts.n100 + replay.counts.n50;
}

describeWithLocalData(
  'the distribution of the hit errors of real replays (local data)',
  [LOCAL_FILES.osuPaths, LOCAL_FILES.replaySetR1],
  () => {
    it(
      'counts the hits of the unstable rate at every time, in the bins the engine’s offsets fall in, in the unit of the client',
      () => {
        const beatmaps = stableBeatmapIndex(localPath(LOCAL_FILES.osuPaths));
        const folder = localPath(LOCAL_FILES.replaySetR1);
        const taken: Record<Kind, number> = { stable: 0, stableSpeed: 0, lazer: 0, lazerSpeed: 0 };
        const summary: string[] = [];

        for (const name of readdirSync(folder).sort()) {
          if (Object.entries(SAMPLE).every(([kind, max]) => taken[kind as Kind] >= max)) break;
          if (!name.endsWith('.osr')) continue;
          const replay = parseOsr(readFileSync(path.join(folder, name)));
          const kind = kindOf(replay);
          if (taken[kind] >= SAMPLE[kind]) continue;
          if (unsupportedMods(replay.mods, replay.client).length > 0) continue;
          const beatmapPath = replay.beatmapMd5 ? beatmaps.get(replay.beatmapMd5) : undefined;
          if (!beatmapPath) continue;
          taken[kind]++;

          const rules = createRules(replayRulesOptions(replay));
          const beatmap = processBeatmap(parseBeatmap(readFileSync(beatmapPath, 'utf8')), {
            mods: rules.mods,
          });
          const frames = assistedFrames(
            replayFrames(replay, beatmap.timeOffset),
            beatmap,
            rules,
            replay.client,
          );
          const first = frames[0]?.position;
          const game = createGame(beatmap, { rules, ...(first ? { cursor: first } : {}) });
          const { events, record } = recordPlay(game, frames);

          // The hits again, from the engine's events: the offsets, and when each was judged.
          const offsets = events.flatMap((event) =>
            (event.type === 'judgement' || event.type === 'sliderPoint') &&
            event.hitOffset !== undefined
              ? [{ time: event.time, offset: event.hitOffset }]
              : [],
          );
          const total = (time: number): number =>
            hitBinsAt(record, time).reduce((sum, bin) => sum + bin.count, 0);
          const marks = (time: number): number =>
            recentHits(record, time, Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY).length;
          const times = [
            0,
            ...record.hits.filter((_, index) => index % 37 === 0).map((hit) => hit.time),
            ...record.hits.filter((_, index) => index % 41 === 0).map((hit) => hit.time + 1),
            Number.POSITIVE_INFINITY,
          ];
          for (const time of times) {
            const sofar = offsets.filter((hit) => hit.time <= time).length;
            expect(total(time), `${name} at ${time}`).toBe(sofar);
            expect(marks(time), `${name} marks at ${time}`).toBe(sofar);
          }

          // The same bins worked out from the offsets alone, in beatmap ms as the windows are.
          const reach = game.hitWindows.hit50;
          const width = (2 * reach) / HIT_ERROR_BINS;
          const expected = new Array<number>(HIT_ERROR_BINS).fill(0);
          for (const { offset } of offsets) {
            const bin = Math.min(
              HIT_ERROR_BINS - 1,
              Math.max(0, Math.floor((offset + reach) / width)),
            );
            expected[bin]!++;
          }
          const end = hitBinsAt(record, Number.POSITIVE_INFINITY);
          expect(
            end.map((bin) => bin.count),
            name,
          ).toEqual(expected);
          expect(Math.max(...end.map((bin) => bin.height)), name).toBe(
            Math.max(...expected) >= 4 ? 1 : Math.max(...expected) / 4,
          );

          // The middles are in the unit of the unstable rate: divided by the clock rate for
          // lazer only.
          const rate = replay.client === 'lazer' ? game.clockRate : 1;
          end.forEach((bin, index) => {
            const middle = -reach + (index + 0.5) * width;
            expect(bin.offset, `${name} bin ${index}`).toBeCloseTo(middle / rate, 8);
          });

          // At most the header's hits; the rest are the objects that have no hit to measure (a
          // spinner, a slider whose head was not hit), so no more than the beatmap has of them.
          const bins = end.reduce((sum, bin) => sum + bin.count, 0);
          const recorded = recordedHits(replay);
          const circles = beatmap.hitObjects.filter((object) => object.kind === 'circle').length;
          const others = beatmap.hitObjects.length - circles;
          expect(bins, name).toBeLessThanOrEqual(recorded);
          const sliders = beatmap.hitObjects.filter((object) => object.kind === 'slider').length;
          expect(bins, name).toBeLessThanOrEqual(circles + sliders);
          if (replay.client === 'stable') {
            const left = recorded - bins;
            expect(left, name).toBeGreaterThanOrEqual(0);
            expect(left, name).toBeLessThanOrEqual(others);
          }
          summary.push(
            `${kind} x${game.clockRate}: ${bins} of ${recorded} recorded, ${others} sliders and spinners`,
          );
        }
        console.log(summary.join('\n'));
        expect(taken).toEqual(SAMPLE);
      },
      TIMEOUT,
    );
  },
);
