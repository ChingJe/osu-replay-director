/** A library with one short difficulty and replays of it made here, for tests of two plays. */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { beatmapEndTime, createRules, failTime, parseOsr, replayRulesOptions } from '@ord/core';
import {
  framesFromInputs,
  generateAutoInputs,
  parseBeatmap,
  processBeatmap,
} from '../packages/core/src/index.ts';
import { playExtent } from '../packages/web/src/playback/start-time.ts';
import { makeZip } from '../test-support/archives.ts';
import { LAZER_VERSION, osrFile } from '../test-support/osr.ts';
import { playReplay } from '../test-support/replay-verification.ts';
import { syntheticFacts } from './edit-timeline.ts';
import { difficultyKey } from './export-run.ts';
import { answerImportDialog, invoke } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { clickTrackWav, syntheticOsuFile } from './synthetic-map.ts';
import { syntheticBeatmapMd5 } from './synthetic-replay.ts';
import type { PairedPlay } from './two-plays-rig.ts';

/** The highest HP drain: a replay that stops clicking fails. */
const OSU = syntheticOsuFile('click.wav', 'Drain', 10);
/** The same difficulty by its name, with other contents. */
const OTHER_VERSION = syntheticOsuFile('click.wav', 'Drain', 9);
const DIFFICULTY = 'Synthetic Artist - Synthetic Song (Test Mapper) [Drain].osu';
const HARD_ROCK = 16;
const DOUBLE_TIME = 64;

export interface MadeReplay {
  player: string;
  /** From this beatmap time on it clicks nothing. */
  until?: number;
  /** How late it clicks, ms. */
  late?: number;
  modsBits?: number;
  lazer?: boolean;
}

/** Auto's play of the map as a replay file, changed as `made` says. */
function replayFile(
  { player, until = Infinity, late = 0, modsBits = 0, lazer }: MadeReplay,
  osu = OSU,
) {
  const flips = (modsBits & HARD_ROCK) !== 0;
  const auto = framesFromInputs(
    generateAutoInputs(processBeatmap(parseBeatmap(osu, 'stable')), { cursor: { style: 'lazer' } }),
  );
  let at = { x: 256, y: 192 };
  const frames = auto.map(({ time, position, keys }) => {
    at = position ?? at;
    const pressed = time >= 0 && time < until ? keys.length : 0;
    const buttons = [0, 5, 15][Math.min(2, pressed)]!;
    return { time: Math.round(time + late), x: at.x, y: flips ? 384 - at.y : at.y, buttons };
  });
  return osrFile({
    beatmapMd5: syntheticBeatmapMd5(osu),
    playerName: player,
    counts: { n300: until < Infinity ? 1 : 5, n100: 0, n50: 0, geki: 0, katu: 0, miss: 0 },
    maxCombo: until < Infinity ? 1 : 7,
    score: 1000 + late,
    timestamp: Date.UTC(2026, 0, 1) + late,
    modsBits,
    frames,
    ...(lazer === true
      ? {
          version: LAZER_VERSION,
          lazer: {
            onlineId: null,
            mods: [],
            statistics: { great: 5 },
            maximumStatistics: {},
            clientVersion: '',
            rank: null,
            userId: null,
            totalScoreWithoutMods: null,
            pauses: [],
          },
        }
      : { stableStartFrames: true }),
  });
}

const REPLAYS = {
  stable: { player: 'Fake Stable' },
  late: { player: 'Fake Stable', late: 30 },
  lazer: { player: 'Fake Lazer', late: 12, lazer: true },
  hardRock: { player: 'Fake Rock', late: 5, modsBits: HARD_ROCK },
  /** Hits the first circle alone. */
  fails: { player: 'Fake Faller', until: 1200 },
} satisfies Record<string, MadeReplay>;
export type ReplayName = keyof typeof REPLAYS;

async function writeSet(file: string, osu: string): Promise<void> {
  await writeFile(
    file,
    makeZip([
      { name: DIFFICULTY, data: osu },
      { name: 'click.wav', data: clickTrackWav(8000), deflate: true },
    ]),
  );
}

export interface MorePlays {
  /** One more that can be compared with the others. */
  readonly extra: string;
  /** Of a player at 1.5×. */
  readonly fast: string;
  /** The difficulty with other contents, and a replay of it. */
  readonly otherVersion: readonly [string, string];
  /** `count` plays of as many players. */
  many(count: number): Promise<string[]>;
}

/** Writes files that {@link importPlays} left out, to be imported by the test. */
export async function writeMorePlays(launched: LaunchedApp): Promise<MorePlays> {
  const folder = path.join(launched.tempDir, 'more');
  await mkdir(folder, { recursive: true });
  const write = async (name: string, made: MadeReplay, osu?: string): Promise<string> => {
    const file = path.join(folder, `${name}.osr`);
    await writeFile(file, replayFile(made, osu));
    return file;
  };
  const set = path.join(folder, 'Synthetic Artist - Synthetic Song (other).osz');
  await writeSet(set, OTHER_VERSION);
  return {
    extra: await write('extra', { player: 'Fake Extra', late: 8 }),
    fast: await write('fast', { player: 'Fake Fast', late: 9, modsBits: DOUBLE_TIME }),
    otherVersion: [set, await write('other', { player: 'Fake Other', late: 10 }, OTHER_VERSION)],
    many: (count) =>
      Promise.all(
        Array.from({ length: count }, (_, n) =>
          write(`many-${n}`, { player: `Fake Player ${n}`, late: 40 + n }),
        ),
      ),
  };
}

/** Puts the difficulty and the replays in the library of a freshly launched app. */
export async function importPlays<More extends string = never>(
  launched: LaunchedApp,
  more?: Readonly<Record<More, MadeReplay>>,
): Promise<Record<ReplayName | More, PairedPlay>> {
  const { page } = launched;
  const picked = path.join(launched.tempDir, 'picked');
  await mkdir(picked, { recursive: true });
  const archive = path.join(picked, 'Synthetic Artist - Synthetic Song.osz');
  await writeSet(archive, OSU);
  const files: string[] = [];
  const made = new Map<ReplayName | More, Uint8Array>();
  const asked = { ...REPLAYS, ...more } as Record<ReplayName | More, MadeReplay>;
  for (const [name, replay] of Object.entries(asked) as [ReplayName | More, MadeReplay][]) {
    const file = path.join(picked, `${name}.osr`);
    made.set(name, replayFile(replay));
    await writeFile(file, made.get(name)!);
    files.push(file);
  }
  await answerImportDialog(launched.app, [archive, ...files]);
  await page.waitForSelector('#beatmap-sets[data-state="ready"]');
  await page.click('#import-button');
  await page.click('[data-item="import-files"]');
  await page.waitForSelector('#beatmap-sets[data-count="1"]');
  const beatmap = await difficultyKey(page, DIFFICULTY);
  const listed = await invoke(page, 'library.listReplays', { beatmapMd5: beatmap.md5 });
  const entries = [...made].map(([name, bytes]): [ReplayName | More, PairedPlay] => {
    const header = parseOsr(bytes);
    const found = listed.find(
      (replay) => replay.playerName === header.playerName && replay.timestamp === header.timestamp,
    );
    if (found === undefined) throw new Error(`The replay ${name} was not imported`);
    const { beatmap: played, events } = playReplay(header, OSU);
    const facts = syntheticFacts({ failTime: failTime(events) });
    // The mods of a play change how long after its last object a hit still counts.
    const last = beatmapEndTime(played, createRules(replayRulesOptions(header)));
    const { start, failTime: failed, clockRate } = facts.play;
    return [
      name,
      {
        replayId: found.id,
        beatmap,
        facts: { ...facts, play: playExtent(start, last, failed, clockRate) },
        rivals: [`Rival of ${name}`, 'Fake Rival'],
      },
    ];
  });
  return Object.fromEntries(entries) as Record<ReplayName | More, PairedPlay>;
}
