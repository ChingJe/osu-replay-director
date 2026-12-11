// The one place where the end-to-end tests save screenshots. They go to `test-results/e2e`;
// `ORD_E2E_SHOTS_DIR`, when set, gets a copy of every one (a folder to collect a run's pictures in).
import { appendFile, copyFile, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Locator, Page } from 'playwright';
import { screenshotDir } from './launch.ts';
import { waitForStableLayout } from './layout.ts';

/** A rectangle of the page, in CSS pixels. */
export interface ShotClip {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ShotOptions {
  /** Waits until the boxes of these elements are still (see `waitForStableLayout`) first. */
  stable?: readonly string[];
}

/** The file name of the screenshot `name`: `.png` is added when `name` does not end with it. */
function shotFile(name: string): string {
  return name.endsWith('.png') ? name : `${name}.png`;
}

/**
 * Saves a screenshot of `target` (the page, or one element of it) as `name` (`.png` is added
 * when missing) and answers the picture. Pass `clip` to take a part of the page.
 */
export async function saveShot(
  target: Page | Locator,
  name: string,
  options: ShotOptions & { clip?: ShotClip } = {},
): Promise<Buffer> {
  const { stable, clip } = options;
  if (stable !== undefined) await waitForStableLayout(pageOf(target), stable);
  const png =
    clip === undefined ? await target.screenshot() : await (target as Page).screenshot({ clip });
  await saveShotBytes(png, name);
  return png;
}

/**
 * Saves a picture a test made itself (a canvas read back, a crop of a frame) as `name` (`.png` is
 * added when missing), the way `saveShot` saves a screenshot.
 */
export async function saveShotBytes(png: Uint8Array, name: string): Promise<void> {
  const file = shotFile(name);
  await mkdir(screenshotDir, { recursive: true });
  await writeFile(path.join(screenshotDir, file), png);
  const extra = process.env.ORD_E2E_SHOTS_DIR;
  if (extra) {
    await mkdir(extra, { recursive: true });
    await writeFile(path.join(extra, file), png);
  }
}

/**
 * Adds `line` to the notes file `name` of a run: in `ORD_E2E_SHOTS_DIR` when that is set (where
 * the run's report is made from), else next to the screenshots.
 */
export async function appendShotNote(name: string, line: string): Promise<void> {
  const folder = process.env.ORD_E2E_SHOTS_DIR ?? screenshotDir;
  await mkdir(folder, { recursive: true });
  await appendFile(path.join(folder, name), `${line}\n`);
}

/**
 * Copies a picture that a test made itself (a frame taken out of an export, say) to
 * `ORD_E2E_SHOTS_DIR` as `name`; it does nothing when that is not set.
 */
export async function keepShot(file: string, name: string): Promise<void> {
  const extra = process.env.ORD_E2E_SHOTS_DIR;
  if (!extra) return;
  await mkdir(extra, { recursive: true });
  await copyFile(file, path.join(extra, shotFile(name)));
}

/** The two window sizes the user has, as [width, height]. */
const WINDOW_SIZES = [
  [1920, 1080],
  [1280, 720],
] as const;

/**
 * Saves a screenshot of `page` at each of the `WINDOW_SIZES`, as `<name>-<width>`, and puts the
 * window back to its size.
 */
export async function saveShotsAtSizes(
  page: Page,
  name: string,
  options: ShotOptions = {},
): Promise<void> {
  const before = page.viewportSize()!;
  for (const [width, height] of WINDOW_SIZES) {
    await page.setViewportSize({ width, height });
    await saveShot(page, `${name}-${width}`, options);
  }
  await page.setViewportSize(before);
}

/** The page that holds `target`. */
function pageOf(target: Page | Locator): Page {
  return 'goto' in target ? target : target.page();
}
