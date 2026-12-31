// Exports of two plays of one difficulty, side by side: every frame of either half is that play's
// own video, and the sound is the sum of the two plays' (`two-plays-rig.ts`), for a synthetic map
// and replays made here. The song sounds once and goes on when the first play stops, and what is
// changed of one play changes nothing of the other. Real replays: `export-two-plays-real.e2e.ts`.
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { BUILTIN_THEMES, REFERENCE_FRAMES } from '@ord/core';
import type { ExportJob } from '@ord/core';
import { arrangeTwoPlays, playOf } from '@ord/core/edit';
import type { AudioClip, VideoClip } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { arrangedJob } from '../test-support/arranged-plays.ts';
import { canNameAPlay } from '../packages/core/src/edit/plays.ts';
import { exportFramesDir, watchRenderWindow } from './export-run.ts';
import { launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { SYNTHETIC_TIMES } from './synthetic-map.ts';
import { importPlays } from './two-plays-library.ts';
import type { ReplayName } from './two-plays-library.ts';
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
const framesDir = exportFramesDir('export-two-plays');

let launched: LaunchedApp;
let page: Page;
let render: { errors: string[] };
let videos: string;
let plays: Record<ReplayName | 'failsDark', PairedPlay>;

const FLASHLIGHT = 1024;
/** How long after the failure the pictures are taken, ms: in its effect, and after it. */
const AFTER_FAIL_MS = [200, 1000, 2600] as const;

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  render = watchRenderWindow(launched);
  videos = path.join(launched.tempDir, 'out');
  await mkdir(framesDir, { recursive: true });
  plays = await importPlays(launched, {
    failsDark: { player: 'Fake Dark', until: 1200, modsBits: FLASHLIGHT },
  });
}, 300_000);

afterAll(async () => {
  await launched?.close();
});

describe('a video of two plays', () => {
  it('has two that fail and four that do not to be made from', () => {
    const failing = Object.entries(plays).filter(([, { facts }]) => facts.play.failTime !== null);
    expect(failing.map(([name]) => name)).toEqual(['fails', 'failsDark']);
  });

  it.each<
    [string, keyof typeof plays, Partial<PairedPlay>, keyof typeof plays, Partial<PairedPlay>]
  >([
    ['stable beside lazer, in one skin', 'stable', {}, 'lazer', {}],
    ['HR beside none, in two skins', 'hardRock', {}, 'stable', { skinId: 'builtin:flat' }],
    ['one that fails first', 'fails', {}, 'stable', {}],
    ['one that fails second', 'stable', { skinId: 'builtin:flat' }, 'fails', {}],
    ['one that fails in the dark', 'stable', {}, 'failsDark', {}],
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

describe('a failure under two plays as the application arranges them', () => {
  it.each(['horizontal', 'vertical'] as const)(
    'changes nothing of the half that plays on: %s',
    async (shape) => {
      const { width, height } = REFERENCE_FRAMES[shape];
      const { playfields, elements } = arrangeTwoPlays(shape);
      // The comparison and the card of the song stand on both halves.
      const arrangement = {
        playfields,
        elements: elements.filter(({ type }) => type !== 'comparison' && type !== 'mapInfo'),
      };
      const { start, failTime } = plays.failsDark.facts.play;
      const made = async (second: PairedPlay, name: string, frames: number[]) => {
        const { both } = pairJobs(videos, `${name}-${shape}`, plays.stable, second);
        both.video = { ...both.video, width, height };
        if (shape === 'vertical') both.timeline.shape = shape;
        const job = arrangedJob(both, arrangement, BUILTIN_THEMES.arc);
        const item = await exportKept(page, job, frames);
        await writePicture(page, item, { folder: framesDir, frame: frames.at(-1)! });
        return item;
      };
      const frames = AFTER_FAIL_MS.map((after) =>
        Math.round(((failTime! - start + after) * 30) / 1000),
      );
      const failed = await made(plays.failsDark, 'failed', frames);
      const passed = await made(plays.late, 'passed', frames);
      const [x, y, right, bottom] = playfields[0]!.crop;
      const goingOn = [
        { x, y, width: 1 - x - right, height: 1 - y - bottom },
        ...arrangement.elements
          .filter((element) => element.play === 1)
          .map(({ rect }) => ({
            x: rect.x / width,
            y: rect.y / height,
            width: rect.width / width,
            height: rect.height / height,
          })),
      ];
      for (const area of goingOn) {
        const found = await pixelDifferences(page, failed, passed, area, frames);
        expect(found.map(({ where }) => where)).toEqual(frames.map(() => null));
      }
      const [left, top, far, low] = playfields[1]!.crop;
      const other = { x: left, y: top, width: 1 - left - far, height: 1 - top - low };
      const found = await pixelDifferences(page, failed, passed, other, frames);
      expect(found.every(({ where }) => where !== null)).toBe(true);
      // Long after its effect the half of the failed play is still tinted where the other is black.
      const blank = {
        x: other.x + other.width * 0.05,
        y: other.y + other.height * 0.5,
        width: other.width * 0.02,
        height: other.height * 0.02,
      };
      const [held] = await pixelDifferences(page, failed, passed, blank, frames.slice(-1));
      expect(held!.most).toBeGreaterThan(10);
      expect(render.errors).toEqual([]);
    },
    TIMEOUT,
  );
});

describe('a spinner under two plays as the application arranges them', () => {
  it.each(['horizontal', 'vertical'] as const)(
    'is drawn as each play’s own video has it, but for its spins a minute where a half is short: %s',
    async (shape) => {
      const jobs = pairJobs(videos, `spinner-${shape}`, plays.stable, plays.late);
      const { playfields } = arrangeTwoPlays(shape);
      const { width, height } = REFERENCE_FRAMES[shape];
      const { start } = plays.stable.facts.play;
      const [slider, spinner] = [SYNTHETIC_TIMES.sliderMiddle, SYNTHETIC_TIMES.spinnerMiddle].map(
        (time) => Math.round(((time - start) * jobs.both.video.fps) / 1000),
      );
      const made = async (job: ExportJob, fields: typeof playfields) => {
        job.video = { ...job.video, width, height };
        if (shape === 'vertical') job.timeline.shape = shape;
        const arranged = arrangedJob(job, { playfields: fields, elements: [] }, BUILTIN_THEMES.arc);
        const item = await exportKept(page, arranged, [slider!, spinner!]);
        await writePicture(page, item, { folder: framesDir, frame: spinner! });
        return item;
      };
      const both = await made(jobs.both, playfields);
      for (const [half, job] of [jobs.left, jobs.right].entries()) {
        const { rect, crop } = playfields[half]!;
        const alone = await made(job, [{ ...playfields[half]!, play: 1 }]);
        const area = {
          x: crop[0],
          y: crop[1],
          width: 1 - crop[0] - crop[2],
          height: 1 - crop[1] - crop[3],
        };
        const found = await pixelDifferences(page, both, alone, area, [slider!, spinner!]);
        expect(found[0]!.where).toBeNull();
        if (shape === 'horizontal') {
          expect(found[1]!.where).toBeNull();
          continue;
        }
        // The spins a minute are below the playfield, and nothing else is gone.
        const [left, top, right, bottom] = found[1]!.where!;
        const below = rect.y + rect.height - height * area.y;
        expect(top).toBeGreaterThan(below);
        expect(bottom).toBeLessThan(below + 65);
        expect(left).toBeGreaterThan(width / 2 - 150);
        expect(right).toBeLessThan(width / 2 + 150);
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

describe('the song under two plays that begin apart', () => {
  it(
    'sounds from the first picture on, which is the second play’s, without the first play’s hits',
    async () => {
      const LATER_MS = 4000;
      const { both, left } = pairJobs(videos, 'apart', plays.stable, plays.late);
      const { timeline } = both;
      const { start } = timeline.playExtent;
      timeline.playExtent.start = start + LATER_MS;
      for (const track of [...timeline.video, ...timeline.audio]) {
        for (const clip of track.clips as (VideoClip | AudioClip)[]) {
          if (!canNameAPlay(clip.kind) || playOf(clip) !== 1) continue;
          clip.start += LATER_MS;
          if ('inPoint' in clip) clip.inPoint += LATER_MS;
          if (clip.kind !== 'element') continue;
          clip.duration -= LATER_MS;
          if (clip.replay !== null) clip.replay.inPoint += LATER_MS;
        }
      }
      const silent = await exportKept(page, both);
      const heard = structuredClone(both);
      const [clip] = soundsOf(heard, 1);
      if (clip?.part !== 'play') throw new Error('The first play has no sound');
      Object.assign(clip, { start: 0, inPoint: start });
      clip.stems.musicDb = 0;
      const song = await exportKept(page, heard);
      const alone = structuredClone(left);
      for (const each of soundsOf(alone, 1)) each.stems.musicDb = 0;
      const [first, leftSilent] = [await exportKept(page, alone), await exportKept(page, left)];
      const before = await compareMix(page, song, [silent, first], {
        to: LATER_MS - 100,
        minus: leftSilent,
      });
      expect(before.most).toBeLessThan(2e-6);
      const added = await compareMix(page, song, [silent], { to: LATER_MS - 100 });
      expect(added.most).toBeGreaterThan(0.05);
      const hits = await compareMix(page, leftSilent, [], { to: LATER_MS - 100 });
      expect(hits.peak).toBeGreaterThan(0.01);
      expect(render.errors).toEqual([]);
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
