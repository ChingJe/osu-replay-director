// A project with two plays in the studio: the preview draws and sounds what an export of it does,
// and what is changed of a clip of one play changes nothing of the other's.
import path from 'node:path';
import { newProjectId, parseLibraryId } from '@ord/core';
import { playOf, timelineEnd } from '@ord/core/edit';
import type { EditTimeline, PlayfieldClip, TimelineEdit } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { watchRenderWindow } from './export-run.ts';
import { invoke, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import {
  comparePreviewWithExport,
  onFrameGrid,
  playedFor,
  previewDrained,
  previewPixels,
  waitForPreview,
} from './preview-rig.ts';
import { savedProject } from './saved.ts';
import type { SavedProject } from './saved.ts';
import { importPlays } from './two-plays-library.ts';
import type { ReplayName } from './two-plays-library.ts';
import { pairJobs } from './two-plays-rig.ts';
import type { PairedPlay, Side } from './two-plays-rig.ts';

const TIMEOUT = 600_000;
/** A moment both plays are drawn at, with objects on the playfields, video ms. */
const DRAWN_AT = 1500;

let launched: LaunchedApp;
let page: Page;
let render: { errors: string[] };
let plays: Record<ReplayName, PairedPlay>;
let base: SavedProject;

const hashOf = ({ replayId }: PairedPlay): string => parseLibraryId(replayId)!.id;

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  render = watchRenderWindow(launched);
  await page.setViewportSize({ width: 1600, height: 900 });
  plays = await importPlays(launched);
  await page.click('#detail [data-replay] [data-action="play-replay"]');
  await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
  base = await savedProject(page);
}, 300_000);

afterAll(async () => {
  await launched?.close();
});

function bothTimeline(first: PairedPlay, second: PairedPlay): EditTimeline {
  return pairJobs(path.join(launched.tempDir, 'out'), 'both', first, second).both.timeline;
}

/** Stores a project of the two plays with `timeline`, and opens it: always in the studio. */
async function openBoth(
  first: PairedPlay,
  second: PairedPlay,
  timeline: EditTimeline,
): Promise<string> {
  const id = newProjectId();
  await invoke(page, 'projects.save', {
    id,
    meta: {
      ...base.meta,
      name: id,
      plays: [first, second].map((play) => ({ kind: 'replay', hash: hashOf(play) })),
      players: ['Fake First', 'Fake Second'],
    },
    project: {
      ...base.project,
      timeline,
      inOut: { in: 0, out: onFrameGrid(timelineEnd(timeline)) },
    },
    create: true,
  });
  if (await page.isVisible('.playback')) await page.click('[data-tip^="Back to the"]');
  await page.click('.tabs [data-tab="projects"]');
  await page.click(`#project-list [data-project="${id}"] [data-action="open-project"]`);
  await page.waitForSelector('.playback[data-studio][data-state="ready"]', { timeout: 60_000 });
  await waitForPreview(page, (now) => now.ready && now.exact, 120_000);
  return id;
}

const edit = async (change: TimelineEdit): Promise<void> => {
  expect(await page.evaluate((applied) => window.__ordTestEdit!(applied), change)).toBeNull();
};

const timelineNow = async (): Promise<EditTimeline> => (await savedProject(page)).project.timeline;

function playfieldOf(timeline: EditTimeline, play: 1 | 2): PlayfieldClip {
  const found = timeline.video
    .flatMap((track) => track.clips as EditTimeline['video'][number]['clips'][number][])
    .find((clip) => clip.kind === 'playfield' && playOf(clip) === play);
  if (found?.kind !== 'playfield') throw new Error(`There is no playfield of play ${play}`);
  return found;
}

const soundOf = (timeline: EditTimeline, play: 1 | 2): string =>
  timeline.audio
    .flatMap((track) => track.clips)
    .find((clip) => clip.kind === 'gameplayAudio' && playOf(clip) === play)!.id;

/** The pixels of either half of the picture at `ms`. */
async function halvesAt(ms: number): Promise<Record<Side, Buffer>> {
  const pixels = await previewPixels(page, ms);
  const { width, height } = await page.evaluate(() => window.__ordTestPreview!.status().size!);
  const half = (from: number): Buffer =>
    Buffer.concat(
      Array.from({ length: height }, (_, y) =>
        pixels.subarray((y * width + from) * 4, (y * width + from + width / 2) * 4),
      ),
    );
  return { left: half(0), right: half(width / 2) };
}

const gameplay = () => page.evaluate(() => window.__ordTestSchedule!()!.gameplay);

/** The loudest sample the preview puts out while the first circles of the map are played. */
async function loudestHeard(): Promise<number> {
  await page.evaluate(() => {
    window.__ordTestPreview!.seekFrame(0);
  });
  await waitForPreview(page, (now) => now.exact && now.frame === 0);
  await page.evaluate(() => {
    window.__ordTestPreview!.tap.start();
    window.__ordTestPreview!.play();
  });
  await playedFor(page, 4000);
  await page.evaluate(() => window.__ordTestPreview!.pause());
  await previewDrained(page);
  const { peak } = await page.evaluate(() => window.__ordTestPreview!.tap.stop());
  return Math.max(...peak);
}

describe('the preview of two plays', () => {
  it.each<[string, ReplayName, Partial<PairedPlay>, ReplayName, Partial<PairedPlay>]>([
    ['stable beside lazer, in one skin', 'stable', {}, 'lazer', {}],
    ['HR beside none, in two skins', 'hardRock', {}, 'stable', { skinId: 'builtin:flat' }],
    ['one that fails first', 'fails', {}, 'stable', {}],
    ['one that fails second', 'stable', { skinId: 'builtin:flat' }, 'fails', {}],
  ])(
    'is the export, bit for bit: %s',
    async (_name, first, ofFirst, second, ofSecond) => {
      const pair = [
        { ...plays[first], ...ofFirst },
        { ...plays[second], ...ofSecond },
      ] as const;
      const timeline = bothTimeline(...pair);
      await openBoth(...pair, timeline);
      const span = onFrameGrid(timelineEnd(timeline));
      const { unequal, identical } = await comparePreviewWithExport(page, 0, {
        span,
        scenarios: [0.15, 0.3, 0.5, 0.75, 0.95].map((share) => ({
          name: `${first} ${second} ${share}`,
          at: onFrameGrid(span * share),
        })),
      });
      expect(unequal).toEqual([]);
      expect(identical).toBe(5);
      expect(render.errors).toEqual([]);
    },
    TIMEOUT,
  );
});

describe('what is changed of a clip of one play', () => {
  beforeAll(async () => {
    const pair = [plays.stable, plays.lazer] as const;
    await openBoth(...pair, bothTimeline(...pair));
  }, TIMEOUT);

  it.each([1, 2] as const)(
    'changes nothing of the other in the picture: play %i',
    async (play) => {
      const [own, other] = play === 1 ? (['left', 'right'] as const) : (['right', 'left'] as const);
      const clip = playfieldOf(await timelineNow(), play);
      const changes: TimelineEdit[] = [
        { op: 'setPlayfieldLook', clips: [clip.id], patch: { skinId: 'builtin:flat' } },
        { op: 'setProperty', clip: clip.id, property: 'scale', at: null, value: 0.6 },
      ];
      let before = await halvesAt(DRAWN_AT);
      for (const change of changes) {
        await edit(change);
        await waitForPreview(page, (now) => now.ready);
        const after = await halvesAt(DRAWN_AT);
        expect(after[other].equals(before[other]), `${change.op}: the other`).toBe(true);
        expect(after[own].equals(before[own]), `${change.op}: its own`).toBe(false);
        before = after;
      }
    },
    TIMEOUT,
  );

  it(
    'changes nothing of the other in the sound',
    async () => {
      const timeline = await timelineNow();
      const before = await gameplay();
      await edit({
        op: 'setClip',
        clip: soundOf(timeline, 2),
        patch: { gainDb: -12 },
        alone: true,
      });
      const after = await gameplay();
      const of = (items: typeof before, play: 1 | 2) =>
        items.filter((item) => playOf(item) === play);
      expect(of(after, 1)).toEqual(of(before, 1));
      expect(of(after, 2)).not.toEqual(of(before, 2));
      const off = (play: 1 | 2): TimelineEdit => ({
        op: 'setEnabled',
        clips: [soundOf(timeline, play)],
        enabled: false,
        alone: true,
      });
      await edit(off(1));
      expect(await loudestHeard()).toBeGreaterThan(0.01);
      await edit(off(2));
      expect(await loudestHeard()).toBe(0);
    },
    TIMEOUT,
  );

  it(
    'leaves both to be drawn as before once the graphics context is lost and back',
    async () => {
      const before = await halvesAt(DRAWN_AT);
      await page.evaluate(() => window.__ordTestPreview!.loseContext());
      await page.locator('.toast', { hasText: 'lost the graphics driver' }).waitFor();
      await waitForPreview(page, (now) => now.ready && now.exact);
      const after = await halvesAt(DRAWN_AT);
      expect(after.left.equals(before.left)).toBe(true);
      expect(after.right.equals(before.right)).toBe(true);
    },
    TIMEOUT,
  );
});

it(
  'goes back to the list of projects when its studio is closed',
  async () => {
    const pair = [plays.stable, plays.lazer] as const;
    const id = await openBoth(...pair, bothTimeline(...pair));
    const leave = page.locator('.studio-toggle');
    expect(await leave.textContent()).toBe('Library');
    await leave.click();
    await page.waitForSelector('.playback', { state: 'detached' });
    await page.waitForSelector(`#project-list [data-project="${id}"]`);
  },
  TIMEOUT,
);
