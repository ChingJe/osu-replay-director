/**
 * Exports of two plays side by side, and of each of them alone at the same place, to be compared:
 * the first play is on the left half of the frame and the second on the right one.
 */
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { BUILTIN_STYLES, jobBoardQueries } from '@ord/core';
import type { ExportJob, ExportOnline } from '@ord/core';
import type { Page } from 'playwright';
import { expect } from 'vitest';
import type { AudioClip, EditTimeline, VideoClip } from '../packages/core/src/edit/index.ts';
import type { PlayFacts } from '../packages/core/src/edit/play-facts.ts';
import { shapeOf } from '../packages/core/src/edit/frame-shape.ts';
import { exportBoardKey, websiteQueries } from '../packages/core/src/export/job-boards.ts';
import { sampleExportJob } from '../test-support/export-job.ts';
import { sampleOnline, sampleScore } from '../test-support/scene-data.ts';
import { TEST_PLAN } from '../test-support/timeline-plan.ts';
import type { KeptPart } from '../test-support/timeline-plan.ts';
import { withSecondPlay } from '../test-support/two-play-job.ts';
import { editTimelineOf } from './edit-timeline.ts';
import { exportedPicture, keepExportFrames, renderWindowOf, runExport } from './export-run.ts';
import type { ExportedItem } from './export-run.ts';
import { setRenderSwitches } from './render-switches.ts';

export type Side = 'left' | 'right';

/** A play of the library, as one side of a pair shows it. */
export interface PairedPlay {
  readonly replayId: string;
  readonly beatmap: { readonly setId: string; readonly md5: string };
  readonly facts: PlayFacts;
  readonly keep?: readonly KeptPart[];
  readonly skinId?: string;
  /** The players of its leaderboard, best first. */
  readonly rivals: readonly string[];
}

const VIDEO = { width: 1280, height: 720, fps: 30 } as const;
/** The song of a clip turned off. */
const SILENT_DB = -60;

const clipsOf = (timeline: EditTimeline): (VideoClip | AudioClip)[] =>
  [...timeline.video, ...timeline.audio].flatMap((track): (VideoClip | AudioClip)[] => track.clips);

/** Puts what `timeline` draws of its play on one half of the frame, in the skin `skinId`. */
function placeOn(side: Side, timeline: EditTimeline, skinId: string): void {
  const x = side === 'left' ? 0 : 960;
  let cell = 0;
  for (const clip of clipsOf(timeline)) {
    if (clip.kind === 'playfield' || clip.kind === 'fail') {
      clip.transform.rect = { x: x + 40, y: 200, width: 880, height: 660 };
      clip.transform.crop.value = side === 'left' ? [0, 0, 0.5, 0] : [0.5, 0, 0, 0];
      if (clip.look !== undefined) clip.look.skinId = skinId;
    } else if (clip.kind === 'element') {
      // Low, one above the other: a skin's health bar and score reach far out of their boxes.
      clip.transform.rect = { x: x + 200, y: 20 + cell * 72, width: 300, height: 40 };
      if (clip.skinId !== undefined) clip.skinId = skinId;
      cell += 1;
    } else if (clip.kind === 'gameplayAudio') {
      clip.skinId = skinId;
    }
  }
  timeline.master.normalize = false;
}

function boardsOf(timeline: EditTimeline, rivals: readonly string[]): ExportOnline {
  const online = sampleOnline();
  return {
    ...online,
    avatars: [],
    pictures: [],
    boards: websiteQueries(jobBoardQueries(timeline, shapeOf(timeline), BUILTIN_STYLES)).map(
      (query) => ({
        ...exportBoardKey(query),
        scores: rivals.map((username, i) =>
          sampleScore(900 - i * 100, { userId: 4_200_000_000 + i, username }),
        ),
        incomplete: false,
        limits: [],
      }),
    ) as ExportOnline['boards'],
  };
}

function aloneOn(side: Side, play: PairedPlay, folder: string, name: string): ExportJob {
  const job = sampleExportJob();
  job.source = {
    kind: 'replay',
    replayId: play.replayId,
    beatmap: { ...play.beatmap },
    utcOffset: null,
    skipIntro: true,
  };
  job.video = { ...job.video, ...VIDEO };
  const off = { enabled: false, duration: 2000 };
  job.timeline = editTimelineOf(
    {
      ...TEST_PLAN,
      intro: { playerCard: off, beatmapCard: off, music: 'none' },
      outro: { results: off, music: 'none' },
      keep: [...(play.keep ?? [])],
    },
    job,
    play.facts,
  );
  placeOn(side, job.timeline, play.skinId ?? 'builtin:clean');
  job.online = boardsOf(job.timeline, play.rivals);
  job.output = { folder, fileNameTemplate: name, range: null };
  return job;
}

function setSong(timeline: EditTimeline, musicDb: number): void {
  for (const clip of clipsOf(timeline)) {
    if (clip.kind === 'gameplayAudio') clip.stems.musicDb = musicDb;
  }
}

export interface PairJobs {
  readonly both: ExportJob;
  readonly left: ExportJob;
  readonly right: ExportJob;
}

/**
 * The jobs of `first` and `second` together and each alone, all without the song, but for the
 * second play's clips in `both`: those have it on, and must not play it. The videos go to `folder`.
 */
export function pairJobs(
  folder: string,
  name: string,
  first: PairedPlay,
  second: PairedPlay,
): PairJobs {
  const left = aloneOn('left', first, folder, `${name}-left`);
  const right = aloneOn('right', second, folder, `${name}-right`);
  setSong(left.timeline, SILENT_DB);
  const both = withSecondPlay(
    structuredClone(left),
    {
      replayId: second.replayId,
      playExtent: { start: second.facts.play.start, end: second.facts.play.end },
      online: right.online,
    },
    right.timeline,
  );
  setSong(right.timeline, SILENT_DB);
  both.output.fileNameTemplate = `${name}-both`;
  // The background lasts as long as either play has one alone.
  const lengthOf = (timeline: EditTimeline): number =>
    Math.max(
      ...clipsOf(timeline).map((clip) =>
        clip.kind === 'background' ? clip.start + clip.duration : 0,
      ),
    );
  for (const clip of clipsOf(both.timeline)) {
    if (clip.kind === 'background') {
      clip.duration = Math.max(lengthOf(left.timeline), lengthOf(right.timeline)) - clip.start;
    }
  }
  return { both, left, right };
}

/**
 * Runs `job` with a hash of each half of every frame and the samples of its sound, and the pictures
 * of the frames `pictures` alone: the window that makes the videos does not hold whole ones.
 */
export async function exportKept(
  page: Page,
  job: ExportJob,
  pictures: readonly number[] = [],
): Promise<ExportedItem> {
  await setRenderSwitches(page, { ordTestHashHalves: 'all', ordTestKeepAudio: '1' });
  await keepExportFrames(page, pictures);
  const item = await runExport(page, job);
  expect(item.error).toBeNull();
  return item;
}

/** Where a frame is looked at: written to `folder`, by the name of its video. */
export interface Shown {
  readonly folder: string;
  readonly frame: number;
}

export async function writePicture(
  page: Page,
  item: ExportedItem,
  { folder, frame }: Shown,
): Promise<void> {
  const name = `${path.parse(item.fileName).name}.png`;
  await writeFile(path.join(folder, name), await exportedPicture(page, item, frame));
}

export interface SideComparison {
  readonly frames: number;
  /** The frames in which some pixel of the side differs. */
  readonly different: readonly number[];
  /** How many frames show more than one colour in the side. */
  readonly drawn: number;
}

/** In which frames of both exports the `side` half differs. */
export async function compareSide(
  page: Page,
  a: ExportedItem,
  b: ExportedItem,
  side: Side,
): Promise<SideComparison> {
  return renderWindowOf(page).evaluate(
    ([idA, idB, half]) => {
      const halvesOf = (id: string) =>
        Object.values(window.__ordTestExports!.exports[id]!.halves!).map((each) => each[half]);
      const [one, two] = [halvesOf(idA), halvesOf(idB)];
      const frames = Math.min(one.length, two.length);
      const different = Array.from({ length: frames }, (_, frame) => frame).filter(
        (frame) => one[frame]!.hash !== two[frame]!.hash,
      );
      return { frames, different, drawn: one.slice(0, frames).filter((of) => of.varied).length };
    },
    [a.id, b.id, side] as const,
  );
}

/** A part of a picture, in shares of its size. */
export interface Area {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

const HALVES: Readonly<Record<Side, Area>> = {
  left: { x: 0, y: 0, width: 0.5, height: 1 },
  right: { x: 0.5, y: 0, width: 0.5, height: 1 },
};

interface PixelDifference {
  readonly frame: number;
  /** The pixels of the area that differ: left, top, right and bottom; null for none. */
  readonly where: readonly [number, number, number, number] | null;
  /** The largest difference of a channel, 0 to 255. */
  readonly most: number;
}

/** How the pixels in `area` differ in the frames `frames` of two exports that kept their pictures. */
export async function pixelDifferences(
  page: Page,
  a: ExportedItem,
  b: ExportedItem,
  area: Area,
  frames: readonly number[],
): Promise<PixelDifference[]> {
  return renderWindowOf(page).evaluate(
    async ([ids, part, asked]) => {
      const pixelsOf = async (url: string): Promise<ImageData> => {
        const bytes = Uint8Array.from(atob(url.split(',')[1]!), (c) => c.charCodeAt(0));
        const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
        const { width, height } = bitmap;
        const context = new OffscreenCanvas(width, height).getContext('2d')!;
        context.drawImage(bitmap, 0, 0);
        bitmap.close();
        const [x0, x1] = [part.x * width, (part.x + part.width) * width].map(Math.round);
        const [y0, y1] = [part.y * height, (part.y + part.height) * height].map(Math.round);
        return context.getImageData(x0!, y0!, x1! - x0!, y1! - y0!);
      };
      const found: PixelDifference[] = [];
      for (const frame of asked) {
        const [one, two] = await Promise.all(
          ids.map((id) => pixelsOf(window.__ordTestExports!.exports[id]!.pictures![frame]!)),
        );
        let [left, top, right, bottom] = [Infinity, Infinity, -1, -1];
        let most = 0;
        for (let i = 0; i < one!.data.length; i++) {
          const difference = Math.abs(one!.data[i]! - two!.data[i]!);
          if (difference === 0) continue;
          const x = (i >> 2) % one!.width;
          const y = Math.floor((i >> 2) / one!.width);
          left = Math.min(left, x);
          top = Math.min(top, y);
          right = Math.max(right, x);
          bottom = Math.max(bottom, y);
          most = Math.max(most, difference);
        }
        found.push({ frame, where: most === 0 ? null : [left, top, right, bottom], most });
      }
      return found;
    },
    [[a.id, b.id], area, frames] as const,
  );
}

/**
 * Expects the `side` half of every frame before `until` of the two exports to be the same to the
 * pixel. Where it is not, both are made again with the pictures of the first frames that differ,
 * to tell how.
 */
export async function expectSameSide(
  page: Page,
  a: ExportedItem,
  b: ExportedItem,
  side: Side,
  until = Infinity,
): Promise<SideComparison> {
  const found = await compareSide(page, a, b, side);
  const different = found.different.filter((frame) => frame < until);
  if (different.length > 0) {
    const frames = different.slice(0, 3);
    const again = [await exportKept(page, a.job, frames), await exportKept(page, b.job, frames)];
    const how = await pixelDifferences(page, again[0]!, again[1]!, HALVES[side], frames);
    expect(
      how,
      `${different.length} frames of the ${side} of ${a.fileName} and ${b.fileName} differ`,
    ).toEqual([]);
  }
  return found;
}

export interface SoundDifference {
  /** The largest difference of a sample. */
  readonly most: number;
  /** The loudest sample of the first mix. */
  readonly peak: number;
}

/**
 * How far the mix of `whole` is from the sum of the mixes of `parts` less that of `minus`, between
 * the video times `from` and `to` (ms; its whole length when absent).
 */
export async function compareMix(
  page: Page,
  whole: ExportedItem,
  parts: readonly ExportedItem[],
  span: { from?: number; to?: number; minus?: ExportedItem } = {},
): Promise<SoundDifference> {
  return renderWindowOf(page).evaluate(
    ([wholeId, partIds, { from, to, minus }]) => {
      const mixOf = (id: string) => {
        const found = window.__ordTestExports!.exports[id]!.audioPcm?.mix;
        if (found === undefined) throw new Error('The export kept no samples of its mix');
        return found;
      };
      const mix = mixOf(wholeId);
      const others = partIds.map((id) => ({ ...mixOf(id), sign: id === minus ? -1 : 1 }));
      let most = 0;
      let peak = 0;
      const at = (ms: number): number => Math.round((ms * mix.sampleRate) / 1000);
      mix.channels.forEach((channel, c) => {
        const end = to === null ? channel.length : Math.min(channel.length, at(to));
        for (let i = at(from); i < end; i++) {
          const sum = others.reduce(
            (total, { channels, sign }) => total + sign * (channels[c]![i] ?? 0),
            0,
          );
          most = Math.max(most, Math.abs(channel[i]! - sum));
          peak = Math.max(peak, Math.abs(channel[i]!));
        }
      });
      return { most, peak };
    },
    [
      whole.id,
      [...parts, ...(span.minus === undefined ? [] : [span.minus])].map((part) => part.id),
      { from: span.from ?? 0, to: span.to ?? null, minus: span.minus?.id ?? null },
    ] as const,
  );
}

/** The samples of a mix are 32-bit floats: a sum of two is off by less than this. */
const MIX_ROUNDING = 1e-6;

/** The first frame in which the failure effect of `job` shows; Infinity without one. */
function failureFrame({ timeline }: ExportJob): number {
  const fail = clipsOf(timeline).find(({ kind }) => kind === 'fail');
  return fail === undefined ? Infinity : Math.floor((fail.start * VIDEO.fps) / 1000) + 1;
}

/**
 * Exports `pair` and expects of either half of the two plays' video, in every frame, the pixels of
 * that play's own video (of a failed play up to its failure, which two plays shade in their own
 * way), and of its sound the sum of the two alone. Frame `shown.frame` of each is
 * written to `shown.folder` to be looked at. Resolves to the three exports.
 */
export async function expectEachAsAlone(
  page: Page,
  { both, left, right }: PairJobs,
  shown: Shown,
): Promise<{ both: ExportedItem; left: ExportedItem; right: ExportedItem }> {
  const items = {
    both: await exportKept(page, both, [shown.frame]),
    left: await exportKept(page, left, [shown.frame]),
    right: await exportKept(page, right, [shown.frame]),
  };
  for (const item of Object.values(items)) {
    await writePicture(page, item, shown);
  }
  for (const side of ['left', 'right'] as const) {
    const until = failureFrame(items[side].job);
    const found = await expectSameSide(page, items.both, items[side], side, until);
    if (until !== Infinity) expect(found.different.length, `${side} shaded`).toBeGreaterThan(0);
    expect(found.frames).toBe(items[side].progress!.frames);
    expect(found.drawn, `${side} drawn`).toBeGreaterThan(found.frames / 2);
  }
  const sound = await compareMix(page, items.both, [items.left, items.right]);
  expect(sound.most).toBeLessThan(MIX_ROUNDING);
  for (const alone of [items.left, items.right]) {
    expect((await compareMix(page, items.both, [alone])).most).toBeGreaterThan(0.01);
  }
  return items;
}
