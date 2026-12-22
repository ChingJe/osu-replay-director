/**
 * Auto under stable's and lazer's rules on real beatmaps: every object a
 * 300 (under lazer's rules a slider's head, as its body is not scored) and
 * the beatmap's max combo as the osu! API reports it (counted independently
 * of the engine). The beatmaps and the API's records are local data; the suite
 * is skipped without them.
 */
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';
import { LOCAL_FILES, describeWithLocalData, localPath } from '../../../test-support/local-data.ts';
import { stableBeatmapIndex } from '../../../test-support/osu-songs.ts';
import type { AutoCursorOptions } from '../src/auto/auto-cursor.ts';
import { generateAutoInputs } from '../src/auto/auto.ts';
import { parseBeatmap } from '../src/beatmap/parser.ts';
import { framesFromInputs } from '../src/game/frames.ts';
import { createGame } from '../src/game/game.ts';
import { playFrames } from '../src/game/playback.ts';
import { processBeatmap } from '../src/objects/process.ts';
import { createRules } from '../src/rules/create.ts';
import { applied, dt } from './mods.ts';

/**
 * Every this many beatmaps of the records one is played (all of them take
 * minutes); `ORD_AUTO_REAL_STRIDE=1` plays them all.
 */
const STRIDE = Number(process.env.ORD_AUTO_REAL_STRIDE) || 25;
const TIMEOUT = 3_600_000;

const CURSORS: AutoCursorOptions[] = [
  { style: 'lazer' },
  { style: 'dancer' },
  { style: 'natural' },
  { style: 'natural', keys: 'single', seed: 2 },
  { style: 'natural', keys: 'alternate', seed: 3 },
];

interface BeatmapRecord {
  readonly id: number;
  readonly mode?: string;
  readonly checksum: string;
  readonly max_combo: number;
}

describeWithLocalData(
  'Auto on real beatmaps (local data)',
  [LOCAL_FILES.osuPaths, LOCAL_FILES.beatmapRecordsR1],
  () => {
    it(
      'gets every object a 300 and the max combo by both rules, in every cursor and key style, with DT (1.5 and 2.0), HT, HR, EZ, EZDT or none',
      () => {
        const beatmaps = stableBeatmapIndex(localPath(LOCAL_FILES.osuPaths));
        const dir = localPath(LOCAL_FILES.beatmapRecordsR1);
        const records = readdirSync(dir)
          .sort()
          .filter((_file, index) => index % STRIDE === 0)
          .map((file) => JSON.parse(readFileSync(path.join(dir, file), 'utf8')) as BeatmapRecord);
        let played = 0;
        for (const record of records) {
          const file = beatmaps.get(record.checksum);
          if ((record.mode ?? 'osu') !== 'osu' || !file) continue;
          const text = readFileSync(file, 'utf8');
          for (const mods of [
            [],
            applied('DT'),
            [dt(2)],
            applied('HT'),
            applied('HR'),
            applied('EZ'),
            applied('EZ', 'DT'),
          ]) {
            for (const client of ['stable', 'lazer'] as const) {
              const rules = createRules({ client, mods });
              const beatmap = processBeatmap(parseBeatmap(text, client), { mods: rules.mods });
              expect(beatmap.maxCombo, `${record.id}`).toBe(record.max_combo);
              for (const cursor of CURSORS) {
                const game = createGame(beatmap, { rules });
                const inputs = generateAutoInputs(beatmap, { mods, cursor });
                playFrames(game, framesFromInputs(inputs));
                const label = `${record.id} ${client} ${JSON.stringify(cursor)} ${JSON.stringify(mods)}`;
                expect(game.counts.count300, label).toBe(beatmap.hitObjects.length);
                expect(game.maxCombo, label).toBe(record.max_combo);
              }
            }
          }
          played++;
        }
        expect(played).toBeGreaterThan(20);
      },
      TIMEOUT,
    );
  },
);
