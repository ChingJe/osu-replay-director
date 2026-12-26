// Exports of two plays of one difficulty, side by side: every frame of either half is that play's
// own video, and the sound is the sum of the two plays' (`two-plays-rig.ts`), for a synthetic map
// and replays made here. The song sounds once and goes on when the first play stops, and what is
// changed of one play changes nothing of the other. Real replays: `export-two-plays-real.e2e.ts`.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { BUILTIN_THEMES, REFERENCE_FRAMES, failTime, parseOsr } from '@ord/core';
import type { ExportJob } from '@ord/core';
import { arrangeTwoPlays, playOf } from '@ord/core/edit';
import type { VideoClip } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  framesFromInputs,
  generateAutoInputs,
  parseBeatmap,
  processBeatmap,
} from '../packages/core/src/index.ts';
import { makeZip } from '../test-support/archives.ts';
import { arrangedJob } from '../test-support/arranged-plays.ts';
import { LAZER_VERSION, osrFile } from '../test-support/osr.ts';
import { playReplay } from '../test-support/replay-verification.ts';
import { syntheticFacts } from './edit-timeline.ts';
import { difficultyKey, exportFramesDir, watchRenderWindow } from './export-run.ts';
import { answerImportDialog, invoke, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { clickTrackWav, syntheticOsuFile } from './synthetic-map.ts';
import { syntheticBeatmapMd5 } from './synthetic-replay.ts';
import {
  compareMix,
  compareSide,
  expectEachAsAlone,
  expectSameSide,
  exportKept,
  pairJobs,
  pixelDifferences,
  writePicture,
} from './two-plays-rig.ts';
import type { PairedPlay } from './two-plays-rig.ts';

const TIMEOUT = 900_000;
/** The highest HP drain: a replay that stops clicking fails. */
const OSU = syntheticOsuFile('click.wav', 'Drain', 10);
const DIFFICULTY = 'Synthetic Artist - Synthetic Song (Test Mapper) [Drain].osu';
const HARD_ROCK = 16;
const framesDir = exportFramesDir('export-two-plays');

interface MadeReplay {
  player: string;
  /** From this beatmap time on it clicks nothing. */
  until?: number;
  /** How late it clicks, ms. */
  late?: number;
  modsBits?: number;
  lazer?: boolean;
}

/** Auto's play of the map as a replay file, changed as `made` says. */
function replayFile({ player, until = Infinity, late = 0, modsBits = 0, lazer }: MadeReplay) {
  const flips = (modsBits & HARD_ROCK) !== 0;
  const auto = framesFromInputs(
    generateAutoInputs(processBeatmap(parseBeatmap(OSU, 'stable')), { cursor: { style: 'lazer' } }),
  );
  let at = { x: 256, y: 192 };
  const frames = auto.map(({ time, position, keys }) => {
    at = position ?? at;
    const pressed = time >= 0 && time < until ? keys.length : 0;
    const buttons = [0, 5, 15][Math.min(2, pressed)]!;
    return { time: Math.round(time + late), x: at.x, y: flips ? 384 - at.y : at.y, buttons };
  });
  return osrFile({
    beatmapMd5: syntheticBeatmapMd5(OSU),
    playerName: player,
    counts: { n300: 5, n100: 0, n50: 0, geki: 0, katu: 0, miss: 0 },
    maxCombo: 7,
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
type Name = keyof typeof REPLAYS;

let launched: LaunchedApp;
let page: Page;
let render: { errors: string[] };
let videos: string;
let plays: Record<Name, PairedPlay>;

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  render = watchRenderWindow(launched);
  videos = path.join(launched.tempDir, 'out');
  const picked = path.join(launched.tempDir, 'picked');
  await mkdir(picked, { recursive: true });
  await mkdir(framesDir, { recursive: true });
  const archive = path.join(picked, 'Synthetic Artist - Synthetic Song.osz');
  await writeFile(
    archive,
    makeZip([
      { name: DIFFICULTY, data: OSU },
      { name: 'click.wav', data: clickTrackWav(8000), deflate: true },
    ]),
  );
  const files: string[] = [];
  const made = new Map<Name, Uint8Array>();
  for (const [name, replay] of Object.entries(REPLAYS) as [Name, MadeReplay][]) {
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
  const entries = [...made].map(([name, bytes]): [Name, PairedPlay] => {
    const header = parseOsr(bytes);
    const found = listed.find(
      (replay) => replay.playerName === header.playerName && replay.timestamp === header.timestamp,
    );
    if (found === undefined) throw new Error(`The replay ${name} was not imported`);
    const { events } = playReplay(header, OSU);
    return [
      name,
      {
        replayId: found.id,
        beatmap,
        facts: syntheticFacts({ failTime: failTime(events) }),
        rivals: [`Rival of ${name}`, 'Fake Rival'],
      },
    ];
  });
  plays = Object.fromEntries(entries) as Record<Name, PairedPlay>;
}, 300_000);

afterAll(async () => {
  await launched?.close();
});

describe('a video of two plays', () => {
  it('has one that fails and four that do not to be made from', () => {
    const failing = Object.entries(plays).filter(([, { facts }]) => facts.play.failTime !== null);
    expect(failing.map(([name]) => name)).toEqual(['fails']);
  });

  it.each<[string, Name, Partial<PairedPlay>, Name, Partial<PairedPlay>]>([
    ['stable beside lazer, in one skin', 'stable', {}, 'lazer', {}],
    ['HR beside none, in two skins', 'hardRock', {}, 'stable', { skinId: 'builtin:flat' }],
    ['one that fails first', 'fails', {}, 'stable', {}],
    ['one that fails second', 'stable', { skinId: 'builtin:flat' }, 'fails', {}],
    ['two plays of one player', 'stable', {}, 'late', {}],
  ])(
    'shows and sounds each play as its own video does: %s',
    async (name, first, ofFirst, second, ofSecond) => {
      const jobs = pairJobs(
        videos,
        name.replaceAll(/[^\w]+/g, '-'),
        { ...plays[first], ...ofFirst },
        { ...plays[second], ...ofSecond },
      );
      const { both } = await expectEachAsAlone(page, jobs, { folder: framesDir, frame: 96 });
      expect(both.warnings).toEqual([]);
      expect(render.errors).toEqual([]);
    },
    TIMEOUT,
  );
});

describe('two plays as the application arranges them', () => {
  it.each(['horizontal', 'vertical'] as const)(
    'are drawn with nothing left out: %s',
    async (shape) => {
      const { both } = pairJobs(videos, `arranged-${shape}`, plays.stable, plays.fails);
      const { width, height } = REFERENCE_FRAMES[shape];
      both.video = { ...both.video, width, height };
      if (shape === 'vertical') both.timeline.shape = shape;
      // The hardest background to read the letters and bars on.
      for (const clip of both.timeline.video.flatMap((track): VideoClip[] => track.clips)) {
        if (clip.kind === 'background') clip.colour = '#ffffff';
      }
      const [usual, turned] = ([1, 2] as const).map((left) => {
        const job = arrangedJob(both, arrangeTwoPlays(shape, left), BUILTIN_THEMES.arc);
        job.output.fileNameTemplate = `arranged-${shape}-${left}`;
        return job;
      });
      const [first, second] = [
        await exportKept(page, usual!, [96]),
        await exportKept(page, turned!, [96]),
      ];
      for (const item of [first, second]) {
        expect(item.warnings).toEqual([]);
        await writePicture(page, item, { folder: framesDir, frame: 96 });
      }
      // The song is the first play's either way; every other text and bar has changed sides.
      const { elements } = arrangeTwoPlays(shape);
      for (const { type, rect } of elements) {
        const area = {
          x: rect.x / width,
          y: rect.y / height,
          width: rect.width / width,
          height: rect.height / height,
        };
        const [found] = await pixelDifferences(page, first, second, area, [96]);
        expect(found!.where === null, type).toBe(type === 'mapInfo');
      }
      expect(render.errors).toEqual([]);
    },
    TIMEOUT,
  );
});

const soundsOf = (job: ExportJob, play: 1 | 2) =>
  job.timeline.audio.flatMap((track) =>
    track.clips.flatMap((clip) =>
      clip.kind === 'gameplayAudio' && playOf(clip) === play ? [clip] : [],
    ),
  );

describe('the song under two plays', () => {
  it(
    'sounds once, and goes on when the first play fails',
    async () => {
      const { both, left } = pairJobs(videos, 'song', plays.fails, plays.stable);
      // The failure sounds over the song that goes on, from a track of its own.
      const { audio } = both.timeline;
      const own = audio.find(({ clips }) => clips.some((clip) => clip === soundsOf(both, 1)[0]))!;
      const failing = soundsOf(both, 1).filter(({ part }) => part === 'fail');
      own.clips = own.clips.filter((clip) => !failing.some((each) => each === clip));
      audio.push({ ...own, id: 'audio-fail', clips: failing });
      const silent = await exportKept(page, both);
      const failAt = plays.fails.facts.play.failTime! - plays.fails.facts.play.start;
      // The sound of the first play reaches to the end of the second one, with its song.
      const heard = structuredClone(both);
      const [clip] = soundsOf(heard, 1).filter(({ part }) => part === 'play');
      if (clip?.part !== 'play') throw new Error('The first play has no sound');
      clip.stems.musicDb = 0;
      clip.outPoint = plays.stable.facts.play.end;
      const song = await exportKept(page, heard);
      const alone = structuredClone(left);
      for (const each of soundsOf(alone, 1)) each.stems.musicDb = 0;
      const first = await exportKept(page, alone);
      // What it adds before the failure is the song as the first play's own video has it …
      const leftSilent = await exportKept(page, left);
      const before = await compareMix(page, song, [silent, first], {
        to: failAt - 100,
        minus: leftSilent,
      });
      expect(before.peak).toBeGreaterThan(0.05);
      expect(before.most).toBeLessThan(2e-6);
      // … and after it the song alone, which is not in the video without it.
      const after = await compareMix(page, song, [silent], { from: failAt + 2000 });
      expect(after.most).toBeGreaterThan(0.05);
    },
    TIMEOUT,
  );
});

describe('what is changed of one play', () => {
  it(
    'changes nothing of the other: its skin, its sound and its leaderboard',
    async () => {
      const { both } = pairJobs(videos, 'independent', plays.stable, plays.lazer);
      const before = await exportKept(page, both);
      for (const play of [1, 2] as const) {
        const changed = structuredClone(both);
        changed.output.fileNameTemplate = `independent-${play}`;
        const online = play === 1 ? changed.online : changed.others![0]!.online;
        for (const board of online.boards) {
          for (const score of board.scores ?? []) score.user.username = 'Fake Changed';
        }
        for (const track of changed.timeline.video) {
          for (const clip of track.clips) {
            if (clip.kind === 'playfield' && playOf(clip) === play) {
              clip.look.skinId = 'builtin:flat';
            }
          }
        }
        for (const clip of soundsOf(changed, play)) clip.gainDb = -60;
        const after = await exportKept(page, changed, [96]);
        await writePicture(page, after, { folder: framesDir, frame: 96 });
        const [own, other] =
          play === 1 ? (['left', 'right'] as const) : (['right', 'left'] as const);
        await expectSameSide(page, before, after, other);
        expect((await compareSide(page, before, after, own)).different.length).toBeGreaterThan(100);
        const alone = structuredClone(both);
        alone.output.fileNameTemplate = `independent-sound-${play}`;
        for (const clip of soundsOf(alone, play)) clip.disabled = true;
        const without = await exportKept(page, alone);
        expect((await compareMix(page, after, [without])).most).toBe(0);
        expect((await compareMix(page, after, [before])).most).toBeGreaterThan(0.01);
      }
      expect(render.errors).toEqual([]);
    },
    TIMEOUT,
  );
});
