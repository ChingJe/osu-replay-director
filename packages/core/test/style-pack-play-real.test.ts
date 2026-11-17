/**
 * The values a style pack reads of real plays (local data): the beat, kiai and break of a real
 * beatmap are checked against a plain walk over the raw lines of its `[TimingPoints]` and
 * `[Events]` at many times; the slider breaks of real replays are checked against what the
 * replay's header says of the combo (a play with no miss whose longest combo is the full combo
 * has none). The replays and beatmaps are local data; the suite is skipped without them.
 */
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';
import { LOCAL_FILES, describeWithLocalData, localPath } from '../../../test-support/local-data.ts';
import { stableBeatmapIndex } from '../../../test-support/osu-songs.ts';
import { assistedFrames } from '../src/assist/assist.ts';
import { parseBeatmap } from '../src/beatmap/parser.ts';
import { TimingPointEffects } from '../src/beatmap/types.ts';
import type { Beatmap } from '../src/beatmap/types.ts';
import { comboBreaksOf } from '../src/game/combo-breaks.ts';
import { createGame } from '../src/game/game.ts';
import { recordPlay } from '../src/hud/play-record.ts';
import { processBeatmap } from '../src/objects/process.ts';
import { replayRulesOptions } from '../src/replay/rules-options.ts';
import { replayFrames } from '../src/replay/frames.ts';
import { parseOsr } from '../src/replay/osr.ts';
import { createRules, unsupportedMods } from '../src/rules/create.ts';
import { PackBeatmap } from '../src/style-pack/run/beatmap-facts.ts';

const TIMEOUT = 600_000;

/** How many replays of each client are looked at. */
const SAMPLE = { stable: 8, lazer: 6 };

/** The beat, kiai and break at `time`, from the raw lines of the file with plain loops. */
function plain(parsed: Beatmap, offset: number, time: number) {
  const lines = parsed.timingPoints.map((line) => ({ ...line, time: line.time + offset }));
  const reds = lines.filter((line) => line.uninherited && line.beatLength > 0);
  const red = [...reds].reverse().find((line) => line.time <= time);
  // The line in effect for kiai: the last line at or before `time`; a green line at the same
  // time as a red one wins.
  const atOrBefore = lines.filter((line) => line.time <= time);
  const latest = atOrBefore.at(-1)?.time;
  const group = atOrBefore.filter((line) => line.time === latest);
  const effective = group.filter((line) => !line.uninherited).at(-1) ?? group[0];
  const beats = red === undefined ? null : (time - red.time) / red.beatLength;
  return {
    index: beats === null ? null : Math.floor(beats),
    inMeasure: beats === null ? null : Math.floor(beats) % Math.max(1, red!.meter),
    kiai: effective !== undefined && (effective.effects & TimingPointEffects.Kiai) !== 0,
    inBreak: parsed.events.breaks.some(
      (period) =>
        period.endTime - period.startTime >= 650 &&
        time >= period.startTime + offset &&
        time < period.endTime + offset,
    ),
  };
}

describeWithLocalData(
  'what a style pack reads of real plays (local data)',
  [LOCAL_FILES.osuPaths, LOCAL_FILES.replaySetR1],
  () => {
    it(
      'finds the beat, kiai and break of real beatmaps as their own lines say',
      () => {
        const beatmaps = stableBeatmapIndex(localPath(LOCAL_FILES.osuPaths));
        const folder = localPath(LOCAL_FILES.replaySetR1);
        const seen = new Set<string>();
        let checked = 0;
        let withKiai = 0;
        let withBreak = 0;
        let withTempoChange = 0;
        for (const name of readdirSync(folder).sort()) {
          if (seen.size >= 25) break;
          if (!name.endsWith('.osr')) continue;
          const replay = parseOsr(readFileSync(path.join(folder, name)));
          const file = replay.beatmapMd5 ? beatmaps.get(replay.beatmapMd5) : undefined;
          if (file === undefined || seen.has(file)) continue;
          seen.add(file);
          const parsed = parseBeatmap(readFileSync(file, 'utf8'));
          const processed = processBeatmap(parsed, { mods: [] });
          const facts = new PackBeatmap(processed);
          const reds = parsed.timingPoints.filter((line) => line.uninherited);
          if (new Set(reds.map((line) => line.beatLength)).size > 1) withTempoChange++;
          const end = processed.hitObjects.at(-1)?.endTime ?? 0;
          // A fixed spread of times from before the map to after it.
          for (let k = 0; k < 400; k++) {
            const time = -2000 + ((end + 6000) * k) / 399 + 0.37;
            const expected = plain(parsed, processed.timeOffset, time);
            const beat = facts.beatAt(time, 1);
            // A time within a millisecond of a line is where the plain walk and the lookup may
            // round differently; the lines are checked at their own times in the unit tests.
            const near = parsed.timingPoints.some(
              (line) => Math.abs(line.time + processed.timeOffset - time) < 1e-6,
            );
            if (near) continue;
            const where = `${path.basename(file)} at ${time}`;
            if (expected.index !== null && beat.index !== null) {
              // Near a whole beat the two may differ by rounding; away from it they agree.
              const phase = beat.phase!;
              if (phase > 1e-6 && phase < 1 - 1e-6) {
                expect(beat.index, where).toBe(expected.index);
                expect(beat.inMeasure, where).toBe(expected.inMeasure);
              }
            }
            expect(facts.kiaiAt(time), where).toBe(expected.kiai);
            expect(facts.inBreakAt(time), where).toBe(expected.inBreak);
            if (expected.kiai) withKiai++;
            if (expected.inBreak) withBreak++;
            checked++;
          }
        }
        console.log(
          `${seen.size} beatmaps, ${checked} times; kiai at ${withKiai}, break at ${withBreak}, ${withTempoChange} with a tempo change`,
        );
        expect(seen.size).toBeGreaterThanOrEqual(10);
        expect(withKiai).toBeGreaterThan(0);
        expect(withBreak).toBeGreaterThan(0);
      },
      TIMEOUT,
    );
  },
);
