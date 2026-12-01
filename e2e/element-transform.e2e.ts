// End-to-end check of the Transform section and the monitor's Size handle, on a synthetic map
// played by Auto: two Score clips selected together are given one style in one step of the
// history; the Reset of the Transform section puts a moved, scaled and keyframed clip back in its
// default place; and a picture sized with the handle on the monitor is exported at that size. Shots
// of the section (one clip, several of one type, several of different types) and of the handle go
// to `ORD_TRANSFORM_SHOTS_DIR` when it is set.
import { spawnSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { BUILTIN_STYLES } from '@ord/core';
import { elementClipsOf } from '@ord/core/edit';
import type { EditTimeline, ElementClip } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FFMPEG, describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import { solidPng } from '../test-support/images.ts';
import { runExport } from './export-run.ts';
import { launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { stillBox, waitForStableLayout } from './layout.ts';
import { savedProject } from './saved.ts';
import {
  addElement,
  addMediaElement,
  clickClip,
  openAutoStudio,
  placeElement,
  playerJob,
  quickJob,
  savedElementClip,
  savedElementClips,
  selectClip,
  selectClipOnMonitor,
} from './studio-elements.ts';
import { rulerBox, savedWhen, xOfTime } from './timeline-parts.ts';

const SHOTS = process.env.ORD_TRANSFORM_SHOTS_DIR;

let launched: LaunchedApp;
let page: Page;

/** A shot of the studio into `SHOTS` (a folder for screenshots), when it is set. */
async function keepShot(name: string): Promise<void> {
  if (SHOTS === undefined) return;
  await mkdir(SHOTS, { recursive: true });
  await waitForStableLayout(page, ['.playback-stage canvas', '[data-studio="library"]']);
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
}

/** The element clips of `timeline` of `type`, in time order. */
const clipsOfType = (timeline: EditTimeline, type: ElementClip['type']): ElementClip[] =>
  elementClipsOf(timeline)
    .filter((clip) => clip.type === type)
    .sort((a, b) => a.start - b.start);

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await page.setViewportSize({ width: 1600, height: 900 });
  await openAutoStudio(launched);
}, 180_000);

afterAll(async () => {
  await launched?.close();
});

describe('several clips selected together', () => {
  let left: ElementClip;
  let right: ElementClip;
  let original: string;

  it('show the style of one type, with none selected while the styles differ', async () => {
    const [score] = clipsOfType((await savedProject(page)).project.timeline, 'score');
    original = score!.styleId;
    await selectClip(page, score!.id);
    // The playhead into the clip, and the cut at it.
    const ruler = await rulerBox(page);
    await page.mouse.click(
      await xOfTime(page, score!.start + score!.duration / 2),
      ruler.y + ruler.height / 2,
    );
    await page.keyboard.press('Control+KeyK');
    const timeline = await savedWhen(page, (t) => clipsOfType(t, 'score').length === 2);
    [left, right] = clipsOfType(timeline, 'score') as [ElementClip, ElementClip];
    // The right half is given another style, by itself.
    await selectClip(page, right.id);
    await page.click('[data-style="builtin:score.classic"]');
    await savedWhen(page, (t) => clipsOfType(t, 'score')[1]!.styleId === 'builtin:score.classic');
    // Both: the picker has no selected tile.
    await selectClip(page, left.id);
    await page
      .locator(`[data-clip="${right.id}"]`)
      .first()
      .click({ modifiers: ['Control'] });
    await page.waitForFunction(
      () => document.querySelector('.studio-insp__kind')?.textContent === 'Selection',
    );
    await page.waitForSelector('[data-studio="style-picker"] [data-style]');
    expect(await page.locator('[data-studio="style-picker"] [aria-pressed="true"]').count()).toBe(
      0,
    );
    await keepShot('transform-multi-same-type');
  });

  it('are given one style as one step of the history', async () => {
    const third = BUILTIN_STYLES.stylesOf('score')
      .map((style) => style.id)
      .find((id) => id !== original && id !== 'builtin:score.classic')!;
    await page.click(`[data-style="${third}"]`);
    const changed = await savedWhen(page, (t) =>
      clipsOfType(t, 'score').every((clip) => clip.styleId === third),
    );
    expect(clipsOfType(changed, 'score')).toHaveLength(2);
    // One undo puts both back: the left half in its style, the right one in the style it had.
    await page.keyboard.press('Control+KeyZ');
    const undone = await savedWhen(page, (t) => clipsOfType(t, 'score')[0]!.styleId === original);
    expect(clipsOfType(undone, 'score')[1]!.styleId).toBe('builtin:score.classic');
  });

  it('show no Style for clips of different types, and a Reset for all of them', async () => {
    const [combo] = clipsOfType((await savedProject(page)).project.timeline, 'combo');
    await selectClip(page, left.id);
    await clickClip(page, combo!.id);
    await page
      .locator(`[data-clip="${left.id}"]`)
      .first()
      .click({ modifiers: ['Control'] });
    await page.waitForFunction(
      () => document.querySelector('.studio-insp__kind')?.textContent === 'Selection',
    );
    expect(await page.locator('[data-studio="style-picker"]').count()).toBe(0);
    expect(await page.locator('[data-studio="transform-reset"]').count()).toBe(1);
    await keepShot('transform-multi-different-types');
  });
});

describe('the Reset of the Transform section', () => {
  it('puts a moved, scaled, keyframed clip back in the default place of its type', async () => {
    const id = await addElement(page, 'text');
    await placeElement(page, id, 30, 40);
    await page.fill('[data-field="prop-scale"]', '150');
    await page.keyboard.press('Enter');
    await page.click('[data-prop="rotation"] [data-act="prop-key-toggle"]');
    await page.fill('[data-prop="opacity"] [data-field="prop-opacity"]', '50');
    await page.keyboard.press('Enter');
    const set = await savedWhen(page, (t) => {
      const clip = elementClipsOf(t).find((entry) => entry.id === id)!;
      return clip.transform.opacity.value === 0.5 && clip.transform.rotation.keys.length === 1;
    });
    const moved = elementClipsOf(set).find((entry) => entry.id === id)!;
    expect(moved.transform.position.value).toEqual([30, 40]);
    expect(moved.transform.scale.value).toBe(1.5);
    await keepShot('transform-single');
    const tip = await page.getAttribute('[data-studio="transform-reset"]', 'data-tip');
    expect(tip).toContain('default place of Text');
    await page.click('[data-studio="transform-reset"]');
    const reset = await savedWhen(page, (t) => {
      const clip = elementClipsOf(t).find((entry) => entry.id === id)!;
      return clip.transform.scale.value === 1 && clip.transform.rotation.keys.length === 0;
    });
    const clip = elementClipsOf(reset).find((entry) => entry.id === id)!;
    expect(clip.transform).toEqual({
      rect: null,
      position: { value: [0, 0], keys: [] },
      scale: { value: 1, keys: [] },
      rotation: { value: 0, keys: [] },
      opacity: { value: 1, keys: [] },
      crop: { value: [0, 0, 0, 0], keys: [] },
    });
    expect(clip.anchor).toBe('auto');
    // One undo brings the whole transform back.
    await page.keyboard.press('Control+KeyZ');
    const back = await savedWhen(page, (t) => {
      const kept = elementClipsOf(t).find((entry) => entry.id === id)!;
      return kept.transform.scale.value === 1.5;
    });
    const kept = elementClipsOf(back).find((entry) => entry.id === id)!;
    expect(kept.transform.position.value).toEqual([30, 40]);
    expect(kept.transform.rotation.keys).toHaveLength(1);
  });
});

/** The bounding box of the magenta pixels of the frame at `seconds` of `file` (pixels of the frame), and how many there are. */
function magentaBox(
  file: string,
  seconds: number,
  width: number,
  height: number,
): { x: number; y: number; width: number; height: number; count: number } {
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
  const pixels = result.stdout;
  let left = width;
  let top = height;
  let right = -1;
  let bottom = -1;
  let count = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const at = (y * width + x) * 3;
      if (pixels[at]! > 180 && pixels[at + 2]! > 180 && pixels[at + 1]! < 90) {
        left = Math.min(left, x);
        right = Math.max(right, x);
        top = Math.min(top, y);
        bottom = Math.max(bottom, y);
        count++;
      }
    }
  }
  return { x: left, y: top, width: right - left + 1, height: bottom - top + 1, count };
}

describeWithFfmpeg('the Size handle of the monitor', () => {
  it('sizes a picture’s box, with no keyframe, and the export draws it at that size', async () => {
    const pictures = path.join(launched.tempDir, 'size-pictures');
    await mkdir(pictures, { recursive: true });
    await writeFile(path.join(pictures, 'Magenta.png'), solidPng(64, 36, [255, 0, 255, 255]));
    const id = await addMediaElement(launched, path.join(pictures, 'Magenta.png'));
    await selectClipOnMonitor(page, id);
    const before = (await savedElementClip(page, id)).transform;
    expect(before.rect).not.toBeNull();
    const handle = page.locator('[data-studio="selection"] [data-handle="size"]');
    const box = await stillBox(page.locator('[data-studio="selection"]'));
    const handleBox = await stillBox(handle);
    const from = { x: handleBox.x + handleBox.width / 2, y: handleBox.y + handleBox.height / 2 };
    await keepShot('transform-monitor-size-handle');
    // Along the box's diagonal by its own size: it comes to about twice the size (Alt: no snapping).
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.keyboard.down('Alt');
    await page.mouse.move(from.x + box.width, from.y + box.height, { steps: 8 });
    await page.mouse.up();
    await page.keyboard.up('Alt');
    const after = (
      await savedWhen(page, (t) => {
        const rect = elementClipsOf(t).find((entry) => entry.id === id)!.transform.rect!;
        return rect.width > before.rect!.width * 1.5;
      })
    ).video
      .flatMap((track) => track.clips)
      .find((clip) => clip.id === id) as ElementClip;
    // A size is no scale, and sets no keyframe.
    expect(after.transform.scale).toEqual(before.scale);
    expect(after.transform.position).toEqual(before.position);
    const rect = after.transform.rect!;
    expect(rect.x).toBeCloseTo(before.rect!.x, 6);
    expect(rect.y).toBeCloseTo(before.rect!.y, 6);
    // The export: the picture is where its box says, at its size (a 1280×720 frame).
    const job = await playerJob(page);
    const out = path.join(launched.tempDir, 'size-out');
    const item = await runExport(page, quickJob(job, out, 'sized'));
    expect(item.error).toBeNull();
    const seconds = (item.progress?.frames ?? 0) / 30 / 2;
    const drawn = magentaBox(path.join(out, item.fileName), seconds, 1280, 720);
    const scale = 720 / 1080;
    expect(drawn.count).toBeGreaterThan(500);
    expect(Math.abs(drawn.width - rect.width * scale)).toBeLessThanOrEqual(4);
    expect(Math.abs(drawn.height - rect.height * scale)).toBeLessThanOrEqual(4);
    expect(Math.abs(drawn.x - rect.x * scale)).toBeLessThanOrEqual(4);
    expect(Math.abs(drawn.y - rect.y * scale)).toBeLessThanOrEqual(4);
    expect(await savedElementClips(page)).toBeDefined();
  }, 300_000);
});
