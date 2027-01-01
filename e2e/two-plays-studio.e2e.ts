// A project with two plays in the studio: the preview draws and sounds what an export of it does,
// and what is changed of a clip of one play changes nothing of the other's.
import path from 'node:path';
import { BUILTIN_THEMES, REFERENCE_FRAMES } from '@ord/core';
import { arrangeTwoPlays, playOf } from '@ord/core/edit';
import type { EditTimeline, PlayfieldClip, TimelineEdit } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { arrangedJob } from '../test-support/arranged-plays.ts';
import { watchRenderWindow } from './export-run.ts';
import { launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import {
  comparePreviewWithExport,
  onFrameGrid,
  playedFor,
  previewDrained,
  waitForPreview,
} from './preview-rig.ts';
import { savedProject } from './saved.ts';
import type { SavedProject } from './saved.ts';
import { importPlays } from './two-plays-library.ts';
import type { ReplayName } from './two-plays-library.ts';
import { lastOnGrid, openProjectOfTwo, previewHalves } from './two-plays-project.ts';
import { pairJobs } from './two-plays-rig.ts';
import type { PairedPlay } from './two-plays-rig.ts';

const TIMEOUT = 600_000;
/** A moment both plays are drawn at, with objects on the playfields, video ms. */
const DRAWN_AT = 1500;

let launched: LaunchedApp;
let page: Page;
let render: { errors: string[] };
let plays: Record<ReplayName, PairedPlay>;
let base: SavedProject;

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

const openBoth = (first: PairedPlay, second: PairedPlay, timeline: EditTimeline) =>
  openProjectOfTwo(page, base, [first, second], timeline);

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

/** The ids of the comparison clips, by where they start. */
const comparisonsOf = (timeline: EditTimeline): string[] =>
  timeline.video
    .flatMap((track) => track.clips as EditTimeline['video'][number]['clips'][number][])
    .filter((clip) => clip.kind === 'element' && clip.type === 'comparison')
    .sort((a, b) => a.start - b.start)
    .map((clip) => clip.id);

const soundOf = (timeline: EditTimeline, play: 1 | 2): string =>
  timeline.audio
    .flatMap((track) => track.clips)
    .find((clip) => clip.kind === 'gameplayAudio' && playOf(clip) === play)!.id;

const halvesAt = (ms: number) => previewHalves(page, ms);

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
      const span = lastOnGrid(timeline);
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

  it.each(['horizontal', 'vertical'] as const)(
    'is the export of one that failed, in the styles for two plays: %s',
    async (shape) => {
      const { both } = pairJobs(
        path.join(launched.tempDir, 'out'),
        `told-${shape}`,
        plays.stable,
        plays.fails,
      );
      const { width, height } = REFERENCE_FRAMES[shape];
      both.video = { ...both.video, width, height };
      if (shape === 'vertical') both.timeline.shape = shape;
      const { timeline } = arrangedJob(both, arrangeTwoPlays(shape), BUILTIN_THEMES.arc);
      // One shape compares the scores, which the preview and the export count each on its own.
      if (shape === 'vertical') {
        for (const clip of timeline.video.flatMap((track) => [...track.clips])) {
          if (clip.kind === 'element' && clip.type === 'comparison') {
            clip.options = { ...clip.options, compare: 'score' };
          }
        }
      }
      await openBoth(plays.stable, plays.fails, timeline);
      const { start, failTime } = plays.fails.facts.play;
      const span = lastOnGrid(timeline);
      const { unequal, identical } = await comparePreviewWithExport(page, 0, {
        span,
        scenarios: [200, 1000, 2600].map((after) => ({
          name: `${shape} ${after}`,
          at: onFrameGrid(failTime! - start + after),
        })),
      });
      expect(unequal).toEqual([]);
      expect(identical).toBe(3);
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

  it(
    'changes nothing of another comparison by what one compares',
    async () => {
      const { both } = pairJobs(
        path.join(launched.tempDir, 'out'),
        'compared',
        plays.stable,
        plays.lazer,
      );
      const arranged = arrangedJob(both, arrangeTwoPlays('horizontal'), BUILTIN_THEMES.arc);
      await openBoth(plays.stable, plays.lazer, arranged.timeline);
      const before = await timelineNow();
      const [whole] = comparisonsOf(before);
      const span = lastOnGrid(before);
      await edit({ op: 'split', clips: [whole!], at: onFrameGrid(span / 2), alone: true });
      const [first, second] = comparisonsOf(await timelineNow());
      expect(second).toBeDefined();
      const times = [onFrameGrid(span / 4), onFrameGrid((span * 3) / 4)] as const;
      const pictures = async () => [await halvesAt(times[0]), await halvesAt(times[1])] as const;
      const same = (a: Awaited<ReturnType<typeof halvesAt>>, b: typeof a): boolean =>
        a.left.equals(b.left) && a.right.equals(b.right);
      let drawn = await pictures();
      for (const [clip, at] of [
        [second!, 1],
        [first!, 0],
      ] as const) {
        await edit({ op: 'setLook', clips: [clip], option: { key: 'compare', value: 'score' } });
        await waitForPreview(page, (now) => now.ready);
        const now = await pictures();
        expect(same(now[at], drawn[at]), `${clip}: its own`).toBe(false);
        expect(same(now[1 - at]!, drawn[1 - at]!), `${clip}: the other`).toBe(true);
        drawn = now;
      }
    },
    TIMEOUT,
  );
});

it(
  'has no playback view, and goes back to the list of projects',
  async () => {
    const pair = [plays.stable, plays.lazer] as const;
    const id = await openBoth(...pair, bothTimeline(...pair));
    const view = page.locator('.studio-toggle');
    expect(await view.textContent()).toBe('Playback view');
    expect(await view.getAttribute('aria-disabled')).toBe('true');
    expect(await view.getAttribute('data-tip')).toBe('Not for two replays yet');
    await view.click({ force: true });
    await page.keyboard.press('e');
    expect(await page.locator('.playback[data-studio]').count()).toBe(1);
    await page.click('[data-tip^="Back to the"]');
    await page.waitForSelector('.playback', { state: 'detached' });
    await page.waitForSelector(`#project-list [data-project="${id}"]`);
  },
  TIMEOUT,
);
