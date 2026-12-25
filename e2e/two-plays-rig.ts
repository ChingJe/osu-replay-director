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
import { exportBoardKey, websiteQueries } from '../packages/core/src/export/job-boards.ts';
import { sampleExportJob } from '../test-support/export-job.ts';
import { sampleOnline, sampleScore } from '../test-support/scene-data.ts';
import { TEST_PLAN } from '../test-support/timeline-plan.ts';
import type { KeptPart } from '../test-support/timeline-plan.ts';
import { withSecondPlay } from '../test-support/two-play-job.ts';
import { editTimelineOf } from './edit-timeline.ts';
import { exportedPicture, renderWindowOf, runExport } from './export-run.ts';
import type { ExportedItem } from './export-run.ts';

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
    boards: websiteQueries(jobBoardQueries(timeline, BUILTIN_STYLES)).map((query) => ({
      ...exportBoardKey(query),
      scores: rivals.map((username, i) =>
        sampleScore(900 - i * 100, { userId: 4_200_000_000 + i, username }),
      ),
      incomplete: false,
      limits: [],
    })) as ExportOnline['boards'],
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

/** Runs `job` with every frame kept, and its samples. */
export async function exportKept(page: Page, job: ExportJob): Promise<ExportedItem> {
  await page.evaluate(() => {
    localStorage.setItem('ordTestKeepFrames', 'all');
    localStorage.setItem('ordTestKeepAudio', '1');
  });
  const item = await runExport(page, job);
  expect(item.error).toBeNull();
  return item;
}

export interface FrameDifferences {
  readonly frames: number;
  /** How many frames have some pixel of the side that differs. */
  readonly different: number;
  /** The pixels of the side in which some frame differs: left, top, right and bottom; null for none. */
  readonly where: readonly [number, number, number, number] | null;
  /** The largest difference of a channel, 0 to 255. */
  readonly most: number;
  /** The frames in which the side shows more than one colour. */
  readonly drawn: number;
}

export async function writePicture(
  page: Page,
  item: ExportedItem,
  { folder, frame }: { readonly folder: string; readonly frame: number },
): Promise<void> {
  const name = `${path.parse(item.fileName).name}.png`;
  await writeFile(path.join(folder, name), await exportedPicture(page, item, frame));
}

/** How the `side` half of each frame both exports drew differs. */
export async function compareSide(
  page: Page,
  a: ExportedItem,
  b: ExportedItem,
  side: Side,
): Promise<FrameDifferences> {
  return renderWindowOf(page).evaluate(
    async ([idA, idB, half]) => {
      const kept = [idA, idB].map((id) => window.__ordTestExports!.exports[id!]!.pictures!);
      const frames = Math.min(...kept.map((pictures) => Object.keys(pictures).length));
      const pixelsOf = async (url: string): Promise<ImageData> => {
        const bytes = Uint8Array.from(atob(url.split(',')[1]!), (c) => c.charCodeAt(0));
        const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
        const { width, height } = bitmap;
        const context = new OffscreenCanvas(width, height).getContext('2d', {
          willReadFrequently: true,
        })!;
        context.drawImage(bitmap, 0, 0);
        bitmap.close();
        return context.getImageData(half === 'left' ? 0 : width / 2, 0, width / 2, height);
      };
      let different = 0;
      let where: [number, number, number, number] | null = null;
      let most = 0;
      let drawn = 0;
      for (let frame = 0; frame < frames; frame++) {
        const [one, two] = await Promise.all(kept.map((pictures) => pixelsOf(pictures[frame]!)));
        let largest = 0;
        let varied = false;
        for (let i = 0; i < one!.data.length; i++) {
          const difference = Math.abs(one!.data[i]! - two!.data[i]!);
          if (difference > 0) {
            const x = (i >> 2) % one!.width;
            const y = Math.floor((i >> 2) / one!.width);
            where =
              where === null
                ? [x, y, x, y]
                : [
                    Math.min(where[0], x),
                    Math.min(where[1], y),
                    Math.max(where[2], x),
                    Math.max(where[3], y),
                  ];
          }
          largest = Math.max(largest, difference);
          if (one!.data[i] !== one!.data[i % 4]) varied = true;
        }
        if (largest > 0) different++;
        if (varied) drawn++;
        most = Math.max(most, largest);
      }
      return { frames, different, where, most, drawn };
    },
    [a.id, b.id, side] as const,
  );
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

/**
 * Exports `pair` and expects of either half of the two plays' video, in every frame, the pixels of
 * that play's own video, and of its sound the sum of the two alone. Frame `shown.frame` of each is
 * written to `shown.folder` to be looked at. Resolves to the three exports.
 */
export async function expectEachAsAlone(
  page: Page,
  { both, left, right }: PairJobs,
  shown: { readonly folder: string; readonly frame: number },
): Promise<{ both: ExportedItem; left: ExportedItem; right: ExportedItem }> {
  const items = {
    both: await exportKept(page, both),
    left: await exportKept(page, left),
    right: await exportKept(page, right),
  };
  for (const item of Object.values(items)) {
    await writePicture(page, item, shown);
  }
  for (const side of ['left', 'right'] as const) {
    const found = await compareSide(page, items.both, items[side], side);
    expect(found, side).toMatchObject({ where: null, different: 0, most: 0 });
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
