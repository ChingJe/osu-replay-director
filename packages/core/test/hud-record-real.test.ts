/**
 * The HUD's record of real replays (local data): the judgement counts it
 * ends with must be the engine's, and those the replay's header records
 * (lazer: its score statistics) whenever the engine reproduces them; the
 * unstable rate must be that of the timing errors of the hits, in beatmap
 * time for stable and real time for lazer. The replays and beatmaps are
 * local data; the suite is skipped without them.
 */
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';
import { LOCAL_FILES, describeWithLocalData, localPath } from '../../../test-support/local-data.ts';
import { stableBeatmapIndex } from '../../../test-support/osu-songs.ts';
import { assistedFrames } from '../src/assist/assist.ts';
import { parseBeatmap } from '../src/beatmap/parser.ts';
import { createGame } from '../src/game/game.ts';
import { countsAt, unstableRate } from '../src/hud/hud-values.ts';
import { recordPlay } from '../src/hud/play-record.ts';
import { processBeatmap } from '../src/objects/process.ts';
import { replayFrames } from '../src/replay/frames.ts';
import { parseOsr } from '../src/replay/osr.ts';
import type { Replay } from '../src/replay/types.ts';
import { createRules, unsupportedMods } from '../src/rules/create.ts';
import { replayRulesOptions } from '../src/replay/rules-options.ts';
import { clockRate } from '../src/mods.ts';
import type { HitCounts } from '../src/rules/results.ts';

/** Playing a few dozen replays takes a while. */
const TIMEOUT = 600_000;

/** How many replays of each kind are played. */
const SAMPLE = { stable: 10, stableSpeed: 6, lazer: 8, lazerSpeed: 4 } as const;

type Kind = keyof typeof SAMPLE;

function kindOf(replay: Replay): Kind {
  const speed = clockRate(replay.mods) !== 1;
  if (replay.client === 'lazer') return speed ? 'lazerSpeed' : 'lazer';
  return speed ? 'stableSpeed' : 'stable';
}

/** The 300s, 100s, 50s and misses the replay records. */
function recordedCounts(replay: Replay): HitCounts {
  if (replay.lazer) {
    const statistics = replay.lazer.statistics;
    return {
      count300: statistics.great ?? 0,
      count100: statistics.ok ?? 0,
      count50: statistics.meh ?? 0,
      countMiss: statistics.miss ?? 0,
    };
  }
  return {
    count300: replay.counts.n300,
    count100: replay.counts.n100,
    count50: replay.counts.n50,
    countMiss: replay.counts.miss,
  };
}

function plainUnstableRate(offsets: readonly number[]): number {
  const mean = offsets.reduce((sum, value) => sum + value, 0) / offsets.length;
  const variance = offsets.reduce((sum, value) => sum + (value - mean) ** 2, 0) / offsets.length;
  return 10 * Math.sqrt(variance);
}

describeWithLocalData(
  "the HUD's record of real replays (local data)",
  [LOCAL_FILES.osuPaths, LOCAL_FILES.replaySetR1],
  () => {
    it(
      'ends with the counts of the engine and the replay, and the unstable rate of its hits',
      () => {
        const beatmaps = stableBeatmapIndex(localPath(LOCAL_FILES.osuPaths));
        const folder = localPath(LOCAL_FILES.replaySetR1);
        const taken: Record<Kind, number> = { stable: 0, stableSpeed: 0, lazer: 0, lazerSpeed: 0 };
        let headerMatches = 0;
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
          const { events, record } = recordPlay(game, frames);

          const counts = countsAt(record, Number.POSITIVE_INFINITY);
          expect(counts).toEqual(game.counts);
          const recorded = recordedCounts(replay);
          // Stable's rules reproduce the counts of every stable replay of
          // this set; lazer's those of most lazer replays.
          if (replay.client === 'stable') expect(counts).toEqual(recorded);
          if (JSON.stringify(counts) === JSON.stringify(recorded)) headerMatches++;

          const offsets = events.flatMap((event) =>
            (event.type === 'judgement' || event.type === 'sliderPoint') &&
            event.hitOffset !== undefined
              ? [event.hitOffset]
              : [],
          );
          expect(record.hits).toHaveLength(offsets.length);
          const rate = replay.client === 'lazer' ? game.clockRate : 1;
          const ur = unstableRate(record, Number.POSITIVE_INFINITY);
          expect(ur).toBeCloseTo(plainUnstableRate(offsets.map((offset) => offset / rate)), 6);
          summary.push(
            `${kind} x${game.clockRate}: ${offsets.length} hits, UR ${ur?.toFixed(2)}, counts ${Object.values(counts).join('/')}`,
          );
        }
        console.log(summary.join('\n'));
        expect(taken).toEqual(SAMPLE);
        expect(headerMatches).toBeGreaterThanOrEqual(SAMPLE.stable + SAMPLE.stableSpeed + 5);
      },
      TIMEOUT,
    );
  },
);
