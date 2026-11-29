// End-to-end check of a leaderboard pack that follows the play: with the osu! API answered by
// made-up data (see fake-online.ts), whose six scores (a few thousand points each) the play passes
// one after another by its score, a test
// pack that declares `follow` is placed on the play. The preview draws the window at the places the
// time gives, also in the middle of a swap; a frame is the same however the playhead got there; and
// an export draws exactly what the preview does, frame by frame, for the two positions of the
// player's row the pack offers and a long and a short scroll time. Screenshots of the window are
// kept in `test-results/e2e`.
import { createHash } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { isLeaderboardFilterKey } from '@ord/core';
import { elementClipsOf } from '@ord/core/edit';
import type { ElementClip } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import { exampleManifest, stylePackZip } from '../test-support/style-packs.ts';
import { fakeOnlineAnswers } from './fake-online.ts';
import { answerImportDialog, invoke } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import {
  comparePreviewWithExport,
  onFrameGrid,
  playStart,
  previewPixels,
  waitForPreview,
} from './preview-rig.ts';
import { launchWithLongMap, openStudioWith } from './preview-setup.ts';
import { savedProject } from './saved.ts';
import type { SavedProjectData } from './saved.ts';
import { saveShot } from './shots.ts';

let launched: LaunchedApp;
let page: Page;
let render: { log: string[]; errors: string[] };

const FOLLOW = exampleManifest('follow-board');

/** The six scores of the made-up leaderboard: the play's score passes them one after another. */
const TOTALS = [20_000, 11_000, 4_900, 2_600, 1_300, 700];

/** The leaderboard clips of `project` in the style of the pack, with these values of its options. */
function follow(project: SavedProjectData, options: Record<string, unknown>): void {
  const manifest = FOLLOW as unknown as { box: { width: number; height: number } };
  const place = FOLLOW.place as { x: number; y: number };
  for (const clip of elementClipsOf(project.timeline) as ElementClip[]) {
    if (clip.type !== 'leaderboard') continue;
    clip.styleId = FOLLOW.id;
    clip.disabled = false;
    // Every leaderboard also has the options of its mods filter, whatever its style: they stay.
    const filter = Object.entries(clip.options).filter(([key]) => isLeaderboardFilterKey(key));
    clip.options = {
      ...Object.fromEntries(filter),
      rows: 8,
      anchor: 'bottom',
      scrollTime: 300,
      ...options,
    } as never;
    clip.transform.rect = { x: place.x, y: place.y, ...manifest.box };
  }
}

/** Installs the pack from an archive, as a user does: the file is chosen, previewed and confirmed. */
async function install(): Promise<void> {
  const file = path.join(launched.tempDir, 'follow.ordstyle');
  await writeFile(file, stylePackZip(FOLLOW));
  await answerImportDialog(launched.app, [file]);
  const token = await invoke(page, 'stylePacks.pickFile', {});
  const preview = await invoke(page, 'stylePacks.previewInstall', { token: token! });
  if (!preview.ok) throw new Error(`The pack was refused: ${preview.errors.join('; ')}`);
  await invoke(page, 'stylePacks.install', {
    token: token!,
    sha256: preview.sha256,
    replace: false,
  });
}

/** Opens the studio with the pack set to `options`, the marks In at `from` and Out after `span`. */
async function openWith(options: Record<string, unknown>, from?: number, span = 0): Promise<void> {
  await openStudioWith(
    page,
    false,
    () => undefined,
    (project) => {
      follow(project, options);
      if (from !== undefined) project.inOut = { in: from, out: from + span };
    },
  );
  await waitForPreview(page, (now) => now.ready && now.exact, 120_000);
}

/** A moment of the play on the frame grid, `after` ms from the start of its clip. */
async function moment(after: number): Promise<number> {
  return onFrameGrid(playStart((await savedProject(page)).project.timeline) + after);
}

/** A screenshot of the window's box on the preview's canvas, written to `name`. */
async function windowShot(name: string): Promise<void> {
  const place = FOLLOW.place as { x: number; y: number };
  const box = FOLLOW.box as { width: number; height: number };
  const canvas = page.locator('canvas.game-canvas:visible');
  const found = await canvas.boundingBox();
  if (!found) throw new Error('The preview canvas is not visible.');
  const scale = found.width / 1920;
  await saveShot(page, name, {
    clip: {
      x: found.x + place.x * scale,
      y: found.y + place.y * scale,
      width: box.width * scale,
      height: box.height * scale,
    },
  });
}

/** How many pixels of a 1920×1080 frame have the colour of the player's own row (#2e6a9a), within a few levels. */
function ownRowPixels(pixels: Buffer): number {
  let count = 0;
  for (let at = 0; at < pixels.length; at += 4) {
    const near =
      Math.abs(pixels[at]! - 0x2e) < 6 &&
      Math.abs(pixels[at + 1]! - 0x6a) < 6 &&
      Math.abs(pixels[at + 2]! - 0x9a) < 6;
    if (near) count++;
  }
  return count;
}

/** The window's own pixels of a 1920×1080 frame (the rest of the frame changes with the play too). */
function windowDigest(pixels: Buffer): string {
  const place = FOLLOW.place as { x: number; y: number };
  const box = FOLLOW.box as { width: number; height: number };
  const hash = createHash('sha1');
  for (let y = place.y; y < place.y + box.height; y++) {
    const start = (y * 1920 + place.x) * 4;
    hash.update(pixels.subarray(start, start + box.width * 4));
  }
  return hash.digest('hex');
}

beforeAll(async () => {
  ({ launched, page, render } = await launchWithLongMap(async (app) => {
    await fakeOnlineAnswers(app, { totals: TOTALS });
  }));
  await install();
  await openStudioWith(
    page,
    true,
    () => undefined,
    (project) => follow(project, { rows: 4 }),
  );
  await waitForPreview(page, (now) => now.ready && now.exact, 120_000);
}, 300_000);

afterAll(async () => {
  await launched?.close();
});

describe('the window of a leaderboard that follows the play', () => {
  it('is drawn in the style of the pack', async () => {
    const clips = elementClipsOf((await savedProject(page)).project.timeline);
    const board = clips.find((clip) => clip.type === 'leaderboard')!;
    expect(board.styleId).toBe(FOLLOW.id);
    // The player's own row (its colour is the pack's) is on the picture at a moment of the play.
    expect(ownRowPixels(await previewPixels(page, await moment(3000)))).toBeGreaterThan(2000);
  }, 900_000);

  it('changes as the play passes the scores, and stays the same at a time however it was reached', async () => {
    // The play starts below all six scores and passes them in the first seconds.
    const times = [500, 1500, 2500, 3500, 4500, 6000].map((after) => moment(after));
    const frames = new Map<number, string>();
    for (const at of await Promise.all(times)) {
      frames.set(at, windowDigest(await previewPixels(page, at)));
    }
    await windowShot('follow-window');
    expect(new Set(frames.values()).size).toBeGreaterThanOrEqual(4);
    // Back and forth over the same times: the same picture each time.
    for (const at of [...frames.keys()].reverse()) {
      expect(windowDigest(await previewPixels(page, at)), `at ${at} ms`).toBe(frames.get(at));
    }
    for (const at of [...frames.keys()]) {
      expect(windowDigest(await previewPixels(page, at)), `at ${at} ms`).toBe(frames.get(at));
    }
  }, 900_000);
});

describeWithFfmpeg('an export of a project with a leaderboard that follows the play', () => {
  /** The frames in the middle of the swaps: every 130 ms over `span`, which falls on every phase of one. */
  const scenarios = (span: number) =>
    Array.from({ length: Math.floor(span / 130) }, (_, k) => ({
      name: `${k * 130} ms`,
      at: k * 130,
    }));

  it.each([
    ['the player at the bottom, a scroll time of 300 ms', { rows: 4, anchor: 'bottom' }],
    [
      'the player in the middle, a scroll time of 900 ms',
      { rows: 5, anchor: 'middle', scrollTime: 900 },
    ],
  ])(
    'draws what the preview draws, frame by frame: %s',
    async (_, options) => {
      const from = await moment(1000);
      const span = 3900;
      await openWith(options, from, span);
      const { unequal, identical } = await comparePreviewWithExport(page, from, {
        span,
        scenarios: scenarios(span),
      });
      expect(unequal).toEqual([]);
      expect(identical).toBe(scenarios(span).length);
      expect(render.errors).toEqual([]);
    },
    900_000,
  );

  it('draws the same in an export that starts in the middle of a swap', async () => {
    await openWith({ rows: 4, anchor: 'bottom', scrollTime: 600 });
    // The window moves from one frame to the next while a swap goes on: find a frame in the middle
    // of one (it differs from the frame before it and from the one after it).
    const first = await moment(0);
    const samples: { at: number; digest: string }[] = [];
    for (let at = first; at < first + 5000; at += 100) {
      samples.push({
        at: onFrameGrid(at),
        digest: windowDigest(await previewPixels(page, onFrameGrid(at))),
      });
    }
    const middle = samples.findIndex(
      (sample, i) =>
        i > 0 &&
        i < samples.length - 1 &&
        sample.digest !== samples[i - 1]!.digest &&
        sample.digest !== samples[i + 1]!.digest,
    );
    expect(middle, 'a frame in the middle of a swap').toBeGreaterThan(0);
    const from = samples[middle]!.at;
    await openWith({ rows: 4, anchor: 'bottom', scrollTime: 600 }, from, 1500);
    const { unequal } = await comparePreviewWithExport(page, from, {
      span: 1500,
      scenarios: scenarios(1500),
    });
    expect(unequal).toEqual([]);
    expect(render.errors).toEqual([]);
  }, 900_000);
});
