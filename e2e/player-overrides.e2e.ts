// End-to-end check of the player values a clip can override, on a synthetic map played by Auto:
// the inspector's Player section of a player-info clip (the name typed, a picture chosen through
// the open dialog with its framing, a reset), that a second clip of the same style keeps its own
// values, the timeline menu's "Select Clips That Show the Player", and that the name and the
// picture reach the frames an export writes (the picture's colour is found in them, and the
// frames differ from those of the same video without the values).
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { mkdir, writeFile } from 'node:fs/promises';
import type { ExportJob } from '@ord/core';
import { elementClipsOf } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { FFMPEG, describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import { solidPng } from '../test-support/images.ts';
import { drawnFrameHashes, exportFramesDir, extractFrame, runExport } from './export-run.ts';
import { waitForInspector } from './inspector.ts';
import { answerImportDialog, launchApp } from './launch.ts';
import { untilValue } from './timing.ts';
import type { LaunchedApp } from './launch.ts';
import { savedProjectWhen } from './saved.ts';
import {
  frameRange,
  openAutoStudio,
  playerJob,
  quickJob,
  savedElementClips,
  selectClip,
} from './studio-elements.ts';

let launched: LaunchedApp;
let page: Page;
let picture: string;
let first: string;
let second: string;

/** The magenta of the picture: nothing else in the video is this colour. */
const MAGENTA = [255, 0, 255] as const;

/** Adds a player-info element at the start of the play through the studio's edit; resolves to its id. */
async function addPlayerInfo(): Promise<string> {
  const known = new Set((await savedElementClips(page)).map((clip) => clip.id));
  const refused = await page.evaluate(async () => {
    const live = window.__ordTestProject!()!;
    const timeline = (
      live.project as { timeline: { video: { clips: { kind: string; start: number }[] }[] } }
    ).timeline;
    const play = timeline.video
      .flatMap((track) => track.clips)
      .find((c) => c.kind === 'playfield')!;
    return window.__ordTestEdit!({ op: 'addElement', type: 'playerInfo', at: play.start });
  });
  if (refused !== null) throw new Error(`addElement was refused: ${refused}`);
  const found = await untilValue(
    async () => (await savedElementClips(page)).filter((clip) => !known.has(clip.id)),
    (clips) => clips.length > 0,
    { timeoutMs: 30_000 },
  );
  return found[0]!.id;
}

/** The player values the saved project has for the clip `id`. */
async function playerOf(id: string): Promise<unknown> {
  return (await savedElementClips(page)).find((clip) => clip.id === id)?.player;
}

/** The frame at `seconds` of `file` as RGB bytes. */
function rgbFrame(file: string, seconds: number): Buffer {
  const result = spawnSync(
    FFMPEG,
    [
      '-v',
      'error',
      '-ss',
      String(seconds),
      '-i',
      file,
      '-frames:v',
      '1',
      '-f',
      'rawvideo',
      '-pix_fmt',
      'rgb24',
      '-',
    ],
    { maxBuffer: 64 * 1024 * 1024, windowsHide: true },
  );
  if (result.status !== 0) throw new Error(`ffmpeg failed: ${result.stderr.toString()}`);
  return result.stdout;
}

/** How many pixels of `frame` are the picture's magenta (within what the encoding changes). */
function magentaPixels(frame: Buffer): number {
  let count = 0;
  for (let at = 0; at + 2 < frame.length; at += 3) {
    if (
      Math.abs(frame[at]! - MAGENTA[0]) < 40 &&
      frame[at + 1]! < 60 &&
      Math.abs(frame[at + 2]! - MAGENTA[2]) < 40
    ) {
      count++;
    }
  }
  return count;
}

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  const folder = path.join(launched.tempDir, 'pictures');
  await mkdir(folder, { recursive: true });
  picture = path.join(folder, 'Me.png');
  await writeFile(picture, solidPng(96, 96, [255, 0, 255, 255]));
  await openAutoStudio(launched);
  first = await addPlayerInfo();
  second = await addPlayerInfo();
  // Beside the first, not over it: both are drawn, and neither hides the other.
  const moved = await page.evaluate(
    (id) =>
      window.__ordTestEdit!({
        op: 'setProperty',
        clip: id,
        property: 'position',
        at: null,
        value: [0, 400],
      }),
    second,
  );
  if (moved !== null) throw new Error(`The edit was refused: ${moved}`);
}, 240_000);

afterAll(async () => {
  await launched?.close();
});

const NAME = '[data-studio="inspector"] [data-prop="player:name"] [data-field="player-name"]';

describeWithFfmpeg('the player values of a clip', () => {
  it('are typed in the Player section, belong to that clip, and are given back by a reset', async () => {
    await selectClip(page, first);
    await waitForInspector(page, [first]);
    for (const prop of ['player:name', 'player:avatar', 'player:country', 'player:globalRank']) {
      expect(
        await page.locator(`[data-studio="inspector"] [data-prop="${prop}"]`).count(),
        prop,
      ).toBe(1);
    }
    await page.fill(NAME, 'Typed Player');
    await page.locator(NAME).blur();
    await savedProjectWhen(page, (saved) => JSON.stringify(saved.project).includes('Typed Player'));
    expect(await playerOf(first)).toEqual({ name: 'Typed Player' });
    // The other clip of the same style follows the data.
    expect(await playerOf(second)).toBeUndefined();

    await page.click('[data-studio="player-reset-name"]');
    await untilValue(
      () => playerOf(first),
      (player) => player === undefined,
    );
    await page.fill(NAME, 'Typed Player');
    await page.locator(NAME).blur();
    await untilValue(
      () => playerOf(first),
      (player) => player !== undefined,
    );
  });

  it('put back a number that is not one, and change nothing when the field is left again', async () => {
    const field =
      '[data-studio="inspector"] [data-prop="player:globalRank"] [data-field="player-globalRank"]';
    const before = await playerOf(first);
    // The previous test's edit is still being drawn into the inspector (a redraw replaces the field
    // and with it the mark of an entry that was refused): type once the panel shows the clip.
    await waitForInspector(page, [first]);
    await page.fill(field, 'abc');
    await page.press(field, 'Enter');
    await untilValue(
      () => page.getAttribute(field, 'aria-invalid'),
      (invalid) => invalid === 'true',
    );
    expect(await page.inputValue(field)).toBe('');
    expect(await playerOf(first)).toEqual(before);
    // A rank typed as none is a value of its own: no rank.
    await page.fill(field, 'none');
    await page.press(field, 'Enter');
    await untilValue(
      async () => (await playerOf(first)) as { globalRank?: number | null },
      (player) => player.globalRank === null,
    );
    await page.click('[data-studio="player-reset-globalRank"]');
    await untilValue(
      async () => (await playerOf(first)) as { globalRank?: number | null },
      (player) => !('globalRank' in player),
    );
  });

  it('take a picture through the open dialog, framed as the Scale and Reset framing say', async () => {
    await answerImportDialog(launched.app, [picture]);
    await page.click('[data-prop="player:avatar"] [data-asset-pick="avatar"]');
    await untilValue(
      async () => (await playerOf(first)) as { avatar?: { frame: { scale: number } } } | undefined,
      (player) => player?.avatar !== undefined,
      { timeoutMs: 30_000 },
    );
    expect(await playerOf(first)).toMatchObject({
      name: 'Typed Player',
      avatar: { asset: { type: 'png', name: 'Me.png' }, frame: { x: 0, y: 0, scale: 1 } },
    });
    await page.waitForSelector('[data-studio="player-frame-avatar"]');
    await page.fill('[data-field="player-scale-avatar"]', '200');
    await page.locator('[data-field="player-scale-avatar"]').blur();
    await untilValue(
      async () => (await playerOf(first)) as { avatar: { frame: { scale: number } } },
      (player) => player.avatar.frame.scale === 2,
    );
    await page.click('[data-studio="player-reframe-avatar"]');
    await untilValue(
      async () => (await playerOf(first)) as { avatar: { frame: { scale: number } } },
      (player) => player.avatar.frame.scale === 1,
    );
    // The other clip is untouched by all of it.
    expect(await playerOf(second)).toBeUndefined();
  });

  it('are framed on the monitor: the wheel zooms the picture and a drag moves it under its frame', async () => {
    await selectClip(page, first);
    await waitForInspector(page, [first]);
    const frame = page.locator('[data-studio="monitor-frame-avatar"]');
    await frame.waitFor({ timeout: 30_000 });
    const frameOf = async () =>
      ((await playerOf(first)) as { avatar: { frame: { x: number; y: number; scale: number } } })
        .avatar.frame;
    const at = async () => {
      const box = (await frame.boundingBox())!;
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    };
    // A square picture fills a square frame: it can only be moved once it is zoomed.
    const centre = await at();
    await page.mouse.move(centre.x, centre.y);
    await page.mouse.wheel(0, -400);
    await untilValue(frameOf, (framing) => framing.scale > 1.2);
    const zoomed = await frameOf();
    expect(zoomed.x).toBe(0);
    await page.mouse.move(centre.x, centre.y);
    await page.mouse.down();
    await page.mouse.move(centre.x + 15, centre.y + 10, { steps: 5 });
    await page.mouse.up();
    // The picture follows the pointer: right and down is towards the left and top edges.
    const moved = await untilValue(frameOf, (framing) => framing.x < 0 && framing.y < 0);
    expect(moved.scale).toBe(zoomed.scale);
    // The other clip is untouched, and the clip itself did not move.
    expect(await playerOf(second)).toBeUndefined();
    expect(await frame.count()).toBe(1);
    await page.click('[data-studio="player-reframe-avatar"]');
    await untilValue(frameOf, (framing) => framing.scale === 1 && framing.x === 0);
  });

  it('are found by "Select Clips That Show the Player" in the clip menu', async () => {
    await page.click(`.tl-clip[data-clip="${first}"]`, { button: 'right' });
    await page.waitForSelector('[role="menu"] [data-item="select-player"]');
    await page.click('[role="menu"] [data-item="select-player"]');
    await untilValue(
      () =>
        page.evaluate(() =>
          [...document.querySelectorAll('.tl-clip[aria-selected="true"]')].map((node) =>
            node.getAttribute('data-clip'),
          ),
        ),
      (selected) => selected.includes(first) && selected.includes(second),
    );
    // With both selected the section shows what they share: the clips differ in their names.
    await waitForInspector(page);
    expect(await page.locator(`${NAME}`).getAttribute('placeholder')).toBe('Mixed');
  });

  it('reach the frames an export writes: the name and the picture', async () => {
    const job = await playerJob(page);
    const clip = elementClipsOf(job.timeline).find((entry) => entry.id === first)!;
    expect(job.look.assets.map((asset) => asset.name)).toContain('Me.png');
    const range = frameRange(clip.start, clip.start + 1500);
    const out = path.join(launched.tempDir, 'out');

    const withValues = await runExport(page, quickJob(job, out, 'with', range));
    expect(withValues.error).toBeNull();
    const plain = structuredClone(job) as ExportJob;
    delete (
      elementClipsOf(plain.timeline).find((entry) => entry.id === first) as { player?: unknown }
    ).player;
    // A file no clip shows is not one of the job's files.
    plain.look.assets = [];
    const without = await runExport(page, quickJob(plain, out, 'without', range));
    expect(without.error).toBeNull();
    // Only the picture removed: the name still differs from the data's.
    const nameOnly = structuredClone(job) as ExportJob;
    delete (
      elementClipsOf(nameOnly.timeline).find((entry) => entry.id === first) as {
        player: { avatar?: unknown };
      }
    ).player.avatar;
    nameOnly.look.assets = [];
    const named = await runExport(page, quickJob(nameOnly, out, 'named', range));
    expect(named.error).toBeNull();

    const hashes = {
      with: await drawnFrameHashes(page, withValues),
      without: await drawnFrameHashes(page, without),
      named: await drawnFrameHashes(page, named),
    };
    expect(hashes.with.length).toBeGreaterThan(10);
    // The values change what is drawn, and the picture changes it again beyond the name.
    expect(hashes.with.filter((hash, at) => hash !== hashes.without[at]).length).toBeGreaterThan(
      hashes.with.length / 2,
    );
    expect(hashes.with.filter((hash, at) => hash !== hashes.named[at]).length).toBeGreaterThan(
      hashes.with.length / 2,
    );
    expect(hashes.named.filter((hash, at) => hash !== hashes.without[at]).length).toBeGreaterThan(
      hashes.with.length / 2,
    );
    const middle = (withValues.progress?.frames ?? 0) / 30 / 2;
    const at = (name: string, item: { fileName: string }) => path.join(out, item.fileName ?? name);
    // The frames, for the eye.
    await mkdir(exportFramesDir('player-overrides'), { recursive: true });
    for (const [name, item] of [
      ['with', withValues],
      ['without', without],
      ['named', named],
    ] as const) {
      extractFrame(
        at(name, item),
        middle,
        path.join(exportFramesDir('player-overrides'), `${name}.png`),
      );
    }
    expect(magentaPixels(rgbFrame(at('with', withValues), middle))).toBeGreaterThan(200);
    expect(magentaPixels(rgbFrame(at('without', without), middle))).toBe(0);
    expect(magentaPixels(rgbFrame(at('named', named), middle))).toBe(0);
    expect(launched.consoleErrors).toEqual([]);
  });
});
