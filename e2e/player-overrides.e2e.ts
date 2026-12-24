// End-to-end check of the player values a clip can override, on a synthetic map played by Auto:
// the inspector's Player section of a player-info clip (the name typed, a picture chosen through
// the open dialog with its framing, a reset), that a second clip of the same style keeps its own
// values, the timeline menu's "Select Clips That Show the Player", and that the name and the
// picture reach the frames an export writes (the picture's colour is found in them, and the
// frames differ from those of the same video without the values), and the framing of the pictures
// of several clips selected together (the Mixed fields, the X and Y numbers, one drag or wheel on
// the monitor writing to all of them, one undo for all).
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { mkdir, writeFile } from 'node:fs/promises';
import type { ExportJob } from '@ord/core';
import { elementClipsOf } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FFMPEG, describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import { makePng, solidPng } from '../test-support/images.ts';
import {
  drawnFrameHashes,
  hashDrawnFrames,
  exportFramesDir,
  extractFrame,
  runExport,
} from './export-run.ts';
import { waitForInspector } from './inspector.ts';
import { answerImportDialog, launchApp } from './launch.ts';
import { countOpenDialogs, pressHeld } from './press-hold.ts';
import { untilValue } from './timing.ts';
import type { LaunchedApp } from './launch.ts';
import { savedProjectWhen } from './saved.ts';
import { saveShot } from './shots.ts';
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
  await hashDrawnFrames(page);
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

type Framing = { x: number; y: number; scale: number };

/** The framing of the avatar the saved project has for the clip `id`. */
async function framingOf(id: string): Promise<Framing> {
  return ((await playerOf(id)) as { avatar: { frame: Framing } }).avatar.frame;
}

/** The inspector's input of the framing field `part` (`x`, `y` or `scale`) of the avatar. */
const framingField = (part: 'x' | 'y' | 'scale'): string =>
  `[data-studio="inspector"] [data-field="player-${part}-avatar"]`;

/** Types `text` into the inspector's input `selector` and leaves it. */
async function typeInto(selector: string, text: string): Promise<void> {
  await page.fill(selector, text);
  await page.locator(selector).blur();
}

/** Selects the clips `ids` together: the first is clicked, the others added with Ctrl. */
async function selectClips(ids: readonly string[]): Promise<void> {
  await selectClip(page, ids[0]!);
  for (const id of ids.slice(1)) {
    await page.locator(`.tl-clip[data-clip="${id}"]`).click({ modifiers: ['Control'] });
  }
  await waitForInspector(page, ids);
}

/** The monitor's outline of the avatar's frame of the clip `id`. */
const monitorFrame = (id: string) =>
  page.locator(`[data-studio="monitor-frame-avatar"][data-framing-clip="${id}"]`);

/**
 * The share of magenta among the magenta and green pixels inside the monitor's frame of the clip
 * `id`: the picture is magenta on its left half and green on its right half, so how far it is
 * moved shows in the colours.
 */
async function magentaShare(id: string): Promise<number> {
  const box = (await monitorFrame(id).boundingBox())!;
  const edge = 4;
  const png = await page.screenshot({
    clip: {
      x: box.x + edge,
      y: box.y + edge,
      width: box.width - 2 * edge,
      height: box.height - 2 * edge,
    },
  });
  return page.evaluate(async (base64) => {
    const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
    const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')!;
    context.drawImage(bitmap, 0, 0);
    const { data } = context.getImageData(0, 0, bitmap.width, bitmap.height);
    let magenta = 0;
    let green = 0;
    for (let at = 0; at < data.length; at += 4) {
      if (data[at]! > 200 && data[at + 1]! < 80 && data[at + 2]! > 200) magenta++;
      else if (data[at]! < 80 && data[at + 1]! > 200 && data[at + 2]! < 80) green++;
    }
    return magenta + green === 0 ? Number.NaN : magenta / (magenta + green);
  }, png.toString('base64'));
}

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
    const borderOf = (selector: string): Promise<string> =>
      page.$eval(selector, (input) => getComputedStyle(input.parentElement!).borderTopColor);
    const plain = await borderOf(NAME);
    await page.fill(field, 'abc');
    await page.press(field, 'Enter');
    await untilValue(
      () => page.getAttribute(field, 'aria-invalid'),
      (invalid) => invalid === 'true',
    );
    expect(await page.inputValue(field)).toBe('');
    await page.mouse.move(0, 0);
    const danger = await page.evaluate(() => {
      const probe = document.body.appendChild(document.createElement('span'));
      probe.style.color = 'var(--color-danger)';
      const colour = getComputedStyle(probe).color;
      probe.remove();
      return colour;
    });
    expect(plain).not.toBe(danger);
    // The border fades to its colour.
    await untilValue(
      () => borderOf(field),
      (colour) => colour === danger,
    );
    // A step of the playhead draws the panel anew, with another input.
    const drawn = (await page.$(field))!;
    await page.keyboard.press('ArrowRight');
    await untilValue(
      () => drawn.evaluate((input) => input.isConnected),
      (connected) => !connected,
    );
    await untilValue(
      () => borderOf(field),
      (colour) => colour === danger,
    );
    await saveShot(page.locator('.studio-insp'), 'refused-field');
    await page.focus(field);
    await saveShot(page.locator('.studio-insp'), 'refused-field-focused');
    await page.locator(field).pressSequentially('a');
    await page.press(field, 'Backspace');
    await page.locator(field).blur();
    await untilValue(
      () => borderOf(field),
      (colour) => colour === plain,
    );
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

  it('open the dialog on the first click of Choose… right after a name was typed', async () => {
    await selectClip(page, first);
    await waitForInspector(page, [first]);
    const asked = await countOpenDialogs(launched.app);
    // The name is typed and the field is not left: pressing the button is what leaves it.
    await page.fill(NAME, 'Typed Again');
    await pressHeld(page, '[data-prop="player:avatar"] [data-asset-pick="avatar"]', () =>
      untilValue(
        () => playerOf(first),
        (player) => (player as { name?: string } | undefined)?.name === 'Typed Again',
      ).then(() => undefined),
    );
    await untilValue(asked, (count) => count === 1);
    await page.fill(NAME, 'Typed Player');
    await page.locator(NAME).blur();
    await untilValue(
      () => playerOf(first),
      (player) => (player as { name?: string } | undefined)?.name === 'Typed Player',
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

  describe('framed with several clips selected', () => {
    let split: string;
    let third: string;

    beforeAll(async () => {
      split = path.join(launched.tempDir, 'pictures', 'Split.png');
      await writeFile(
        split,
        makePng(96, 96, (x) => (x < 48 ? [255, 0, 255, 255] : [0, 255, 0, 255])),
      );
    });

    it('show the picture itself in the Picture row and who has one next to Reset framing', async () => {
      // The first clip has a picture of its own, the second none.
      await selectClips([first, second]);
      await page.waitForSelector('[data-studio="player-frame-avatar"]');
      expect(await page.textContent('[data-prop="player:avatar"] .player-pic__thumb')).toBe('—');
      expect(await page.textContent('.player-framing__of')).toBe('1 of 2');
      // The same file in both: the row shows it, and nobody is left out.
      await answerImportDialog(launched.app, [split]);
      await page.click('[data-prop="player:avatar"] [data-asset-pick="avatar"]');
      for (const id of [first, second]) {
        await untilValue(
          () => playerOf(id) as Promise<{ avatar?: { asset: { name: string } } } | undefined>,
          (player) => player?.avatar?.asset.name === 'Split.png',
          { timeoutMs: 30_000 },
        );
      }
      await waitForInspector(page, [first, second]);
      expect(await page.locator('.player-framing__of').textContent()).toBe('');
      expect(await page.locator('[data-prop="player:avatar"] .player-pic__thumb img').count()).toBe(
        1,
      );
    });

    it('are zoomed and moved by typed numbers: one value into every clip, the other fields kept', async () => {
      await typeInto(framingField('scale'), '200');
      for (const id of [first, second]) {
        await untilValue(
          () => framingOf(id),
          (frame) => frame.scale === 2,
        );
      }
      // Only the second one moves down; the first keeps its own.
      await selectClip(page, second);
      await waitForInspector(page, [second]);
      await typeInto(framingField('y'), '30');
      await untilValue(
        () => framingOf(second),
        (frame) => frame.y === 0.3,
      );
      expect(await framingOf(first)).toEqual({ x: 0, y: 0, scale: 2 });
      // Together: X and Scale are shared, Y differs.
      await selectClips([first, second]);
      await page.waitForSelector(framingField('y'));
      expect(await page.inputValue(framingField('x'))).toBe('0');
      expect(await page.inputValue(framingField('scale'))).toBe('200');
      expect(await page.inputValue(framingField('y'))).toBe('');
      expect(await page.getAttribute(framingField('y'), 'placeholder')).toBe('Mixed');
      await typeInto(framingField('x'), '50');
      for (const id of [first, second]) {
        await untilValue(
          () => framingOf(id),
          (frame) => frame.x === 0.5,
        );
      }
      expect(await framingOf(first)).toEqual({ x: 0.5, y: 0, scale: 2 });
      expect(await framingOf(second)).toEqual({ x: 0.5, y: 0.3, scale: 2 });
      // One undo takes both back.
      await page.keyboard.press('Control+KeyZ');
      for (const id of [first, second]) {
        await untilValue(
          () => framingOf(id),
          (frame) => frame.x === 0,
        );
      }
      await page.keyboard.press('Control+KeyY');
      for (const id of [first, second]) {
        await untilValue(
          () => framingOf(id),
          (frame) => frame.x === 0.5,
        );
      }
    });

    it('clamp a number out of range, like the other fields', async () => {
      await waitForInspector(page, [first, second]);
      await typeInto(framingField('x'), '250');
      for (const id of [first, second]) {
        await untilValue(
          () => framingOf(id),
          (frame) => frame.x === 1,
        );
      }
      expect(await page.inputValue(framingField('x'))).toBe('100');
      await typeInto(framingField('x'), '50');
      await untilValue(
        () => framingOf(first),
        (frame) => frame.x === 0.5,
      );
    });

    it('draw an outline for each, and one drag on the monitor moves the picture in all of them', async () => {
      await waitForInspector(page, [first, second]);
      await monitorFrame(first).waitFor({ timeout: 30_000 });
      await monitorFrame(second).waitFor({ timeout: 30_000 });
      // At x = 0.5 and a scale of 2 the frame shows the right of the picture: mostly green.
      const before: Record<string, number> = {};
      for (const id of [first, second]) {
        before[id] = await untilValue(
          () => magentaShare(id),
          (value) => value < 0.4,
          { timeoutMs: 30_000 },
        );
      }
      const box = (await monitorFrame(first).boundingBox())!;
      const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      await page.mouse.move(centre.x, centre.y);
      await page.mouse.down();
      // Along the frame only: the picture follows the pointer to the right, so x goes down.
      await page.mouse.move(centre.x + box.width / 4, centre.y, { steps: 6 });
      await saveShot(page, 'player-framing-monitor-drag');
      await page.mouse.up();
      const moved = await untilValue(
        () => framingOf(first),
        (frame) => frame.x < 0.5,
      );
      // The other clip got the same x and keeps its own y; the first keeps its own y too.
      expect(await framingOf(second)).toEqual({ x: moved.x, y: 0.3, scale: 2 });
      expect(moved).toEqual({ x: moved.x, y: 0, scale: 2 });
      // What the monitor draws moved with it: more of the magenta half is in both frames.
      const after: number[] = [];
      for (const id of [first, second]) {
        after.push(
          await untilValue(
            () => magentaShare(id),
            (value) => value > before[id]! + 0.05,
            { timeoutMs: 30_000 },
          ),
        );
      }
      expect(Math.abs(after[0]! - after[1]!)).toBeLessThan(0.05);
      // One undo, both back.
      await page.keyboard.press('Control+KeyZ');
      for (const id of [first, second]) {
        await untilValue(
          () => framingOf(id),
          (frame) => frame.x === 0.5,
        );
      }
    });

    it('are zoomed by the wheel on the monitor in all of them, leaving each place as it is', async () => {
      const box = (await monitorFrame(second).boundingBox())!;
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.wheel(0, -300);
      for (const id of [first, second]) {
        await untilValue(
          () => framingOf(id),
          (frame) => frame.scale > 2.2,
        );
      }
      const scales = [(await framingOf(first)).scale, (await framingOf(second)).scale];
      expect(scales[0]).toBe(scales[1]);
      expect(await framingOf(first)).toMatchObject({ x: 0.5, y: 0 });
      expect(await framingOf(second)).toMatchObject({ x: 0.5, y: 0.3 });
    });

    it('show three clips at once: X shared, Y Mixed, and a picture only some have', async () => {
      third = await addPlayerInfo();
      const moved = await page.evaluate(
        (id) =>
          window.__ordTestEdit!({
            op: 'setProperty',
            clip: id,
            property: 'position',
            at: null,
            value: [0, -400],
          }),
        third,
      );
      if (moved !== null) throw new Error(`The edit was refused: ${moved}`);
      await selectClips([first, second, third]);
      // The third has none: the framing is written to two of the three.
      await page.waitForSelector(framingField('y'));
      expect(await page.textContent('.player-framing__of')).toBe('2 of 3');
      await page.locator('[data-studio="player-frame-avatar"]').hover();
      await saveShot(page, 'player-framing-three-clips');
      expect(await page.getAttribute('[data-studio="player-frame-avatar"]', 'data-tip')).toContain(
        'Set in 2 of the 3 selected clips that show it.',
      );
      // Typing a number does not give the clip without a picture one.
      await typeInto(framingField('y'), '10');
      for (const id of [first, second]) {
        await untilValue(
          () => framingOf(id),
          (frame) => frame.y === 0.1,
        );
      }
      expect(await playerOf(third)).toBeUndefined();
    });
  });
});
