// The cards of a video of two plays in the studio: the preview of both is what an export draws, the
// results write what the plays ended with, and what is changed of one card is changed of it alone.
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { cardClipsOf, clipEnd, elementClipsOf, playfieldClipsOf } from '@ord/core/edit';
import type { EditTimeline, SceneClip, TimelineEdit } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { stylePackZip } from '../test-support/style-packs.ts';
import type { Manifest } from '../test-support/style-packs.ts';
import { watchRenderWindow } from './export-run.ts';
import { answerImportDialog, invoke, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import {
  FRAME_MS,
  comparePreviewWithExport,
  onFrameGrid,
  previewPixels,
  waitForPreview,
} from './preview-rig.ts';
import { savedProject } from './saved.ts';
import type { SavedProject } from './saved.ts';
import { importPlays } from './two-plays-library.ts';
import type { ReplayName } from './two-plays-library.ts';
import { SHORT_CARDS, lastOnGrid, newVideoOfTwo, openProjectOfTwo } from './two-plays-project.ts';
import type { PairedPlay } from './two-plays-rig.ts';

const TIMEOUT = 600_000;
const PLAYERS = ['Fake First', 'Fake Second'] as const;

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

const edit = async (change: TimelineEdit): Promise<void> => {
  expect(await page.evaluate((applied) => window.__ordTestEdit!(applied), change)).toBeNull();
  await waitForPreview(page, (now) => now.ready);
};

const resultsOf = (timeline: EditTimeline): SceneClip[] =>
  cardClipsOf(timeline)
    .filter(({ scene }) => scene === 'results')
    .sort((a, b) => a.start - b.start);

const resultsNow = async (): Promise<SceneClip[]> =>
  resultsOf((await savedProject(page)).project.timeline);

describe('the preview of the cards of two plays', () => {
  it.each([
    ['horizontal', 'stable', 'lazer'],
    ['horizontal', 'stable', 'fails'],
    ['vertical', 'hardRock', 'stable'],
  ] as const)(
    'is the export, bit for bit: %s, %s beside %s',
    async (shape, first, second) => {
      const pair = [plays[first], plays[second]] as const;
      const timeline = newVideoOfTwo(pair, PLAYERS, { shape });
      await openProjectOfTwo(page, base, pair, timeline, PLAYERS);
      const [results] = resultsOf(timeline);
      const moments = {
        'the opening card coming in': 300,
        'the opening card': SHORT_CARDS.opening * 0.5,
        'the plays fading in': SHORT_CARDS.opening + 200,
        'the plays': SHORT_CARDS.opening + 1500,
        'the results coming in': results!.start + 300,
        'the results': results!.start + SHORT_CARDS.results * 0.6,
        'the results going out': results!.start + SHORT_CARDS.results - 300,
      };
      const { unequal, identical } = await comparePreviewWithExport(page, 0, {
        span: lastOnGrid(timeline),
        scenarios: Object.entries(moments).map(([name, at]) => ({ name, at: onFrameGrid(at) })),
      });
      expect(unequal).toEqual([]);
      expect(identical).toBe(Object.keys(moments).length);
      expect(render.errors).toEqual([]);
    },
    TIMEOUT,
  );
});

const SIDE_TEXT = (side: 'left' | 'right'): string =>
  `{fixed(${side}.pp, 4)} {fixed(${side}.score, 0)}`;

/** The pp and the score of both plays in the top left corner, as the comparison or as the results. */
const written = (type: 'comparison' | 'results'): Manifest => ({
  format: 'osu-replay-director/style',
  formatVersion: 6,
  id: `example:${type}.written`,
  type,
  name: 'Written',
  version: '1.0.0',
  author: 'tester',
  license: 'CC0-1.0',
  box: { width: 1920, height: 1080, resize: 'scale' },
  place: { x: 0, y: 0 },
  ...(type === 'results' ? { plays: 2, scene: { natural: 2000 } } : {}),
  root: (['left', 'right'] as const).map((side, row) => ({
    type: 'text',
    id: side,
    x: 20,
    y: 20 + row * 60,
    text: SIDE_TEXT(side),
    size: 40,
  })),
});

async function install(manifest: Manifest): Promise<void> {
  const file = path.join(launched.tempDir, `${manifest.id.replace(':', '-')}.ordstyle`);
  await writeFile(file, stylePackZip(manifest));
  await answerImportDialog(launched.app, [file]);
  const token = (await invoke(page, 'stylePacks.pickFile', {}))!;
  const preview = await invoke(page, 'stylePacks.previewInstall', { token });
  if (!preview.ok) throw new Error(preview.errors.join('; '));
  await invoke(page, 'stylePacks.install', { token, sha256: preview.sha256, replace: false });
}

describe('the results of two plays', () => {
  it(
    'write what the comparison wrote last',
    async () => {
      for (const type of ['comparison', 'results'] as const) await install(written(type));
      const pair = [plays.hardRock, plays.stable] as const;
      const timeline = newVideoOfTwo(pair, PLAYERS);
      const whole = { x: 0, y: 0, width: 1920, height: 1080 };
      const [card] = resultsOf(timeline);
      card!.styleId = written('results').id;
      card!.options = { 'left-play': 'first' };
      for (const track of timeline.video) {
        for (const clip of track.clips) {
          // Nothing but the two texts is in the corner that is compared.
          if (clip.kind === 'background') Object.assign(clip, { colour: '#000000', dim: 0 });
          if (clip.kind === 'playfield' || clip.kind === 'fail')
            clip.transform.rect = { x: 1400, y: 700, width: 400, height: 300 };
          if (clip.kind === 'element') clip.disabled = true;
        }
      }
      const comparison = elementClipsOf(timeline).find(({ type }) => type === 'comparison')!;
      comparison.disabled = false;
      comparison.styleId = written('comparison').id;
      comparison.options = { 'left-play': 'first' };
      comparison.transform.rect = whole;
      for (const track of timeline.video) track.transitions = [];
      await openProjectOfTwo(page, base, pair, timeline, PLAYERS);

      const { width } = await page.evaluate(() => window.__ordTestPreview!.status().size!);
      const corner = async (ms: number): Promise<Buffer> => {
        const pixels = await previewPixels(page, onFrameGrid(ms));
        return pixels.subarray(0, width * 4 * Math.round((width * 150) / 1920));
      };
      const fields = playfieldClipsOf(timeline);
      const over = Math.max(...fields.map((clip) => clipEnd(clip, timeline.clockRate)));
      const last = await corner(over - 2 * FRAME_MS);
      expect(new Set(last).size).toBeGreaterThan(50);
      expect((await corner(card!.start + 1500)).equals(last)).toBe(true);
      expect((await corner(SHORT_CARDS.opening + 800)).equals(last)).toBe(false);
    },
    TIMEOUT,
  );

  it(
    'are changed on one card and stay on the other',
    async () => {
      const pair = [plays.stable, plays.lazer] as const;
      const made = newVideoOfTwo(pair, PLAYERS);
      await openProjectOfTwo(page, base, pair, made, PLAYERS);
      const [whole] = resultsOf(made);
      const cut = onFrameGrid(whole!.start + SHORT_CARDS.results / 2);
      await edit({ op: 'split', clips: [whole!.id], at: cut, alone: false });
      const cards = await resultsNow();
      expect(cards).toHaveLength(2);
      const times = [cut - 200, cut + 200].map(onFrameGrid);
      const pictures = async () => [
        await previewPixels(page, times[0]!),
        await previewPixels(page, times[1]!),
      ];
      let drawn = await pictures();
      const changes = [
        [1, { key: 'compare', value: 'score' }],
        [1, { key: 'left-play', value: 'second' }],
        [0, { key: 'compare', value: 'score' }],
      ] as const;
      for (const [index, option] of changes) {
        const before = await resultsNow();
        await edit({ op: 'setLook', clips: [cards[index]!.id], option });
        const now = await pictures();
        const what = `card ${index + 1}, ${option.key}`;
        expect(now[index]!.equals(drawn[index]!), `${what}: its own`).toBe(false);
        expect(now[1 - index]!.equals(drawn[1 - index]!), `${what}: the other`).toBe(true);
        expect((await resultsNow())[1 - index]).toEqual(before[1 - index]);
        drawn = now;
      }
    },
    TIMEOUT,
  );
});
