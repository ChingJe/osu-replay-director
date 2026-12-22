// The one place where the end-to-end tests save screenshots, for people to look at. They are saved
// only when asked for: to `test-results/e2e` with `ORD_E2E_SHOTS=1`, and to `ORD_E2E_SHOTS_DIR`.
import { appendFile, copyFile, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Locator, Page } from 'playwright';
import { screenshotDir } from './launch.ts';
import { waitForStableLayout } from './layout.ts';

/**
 * Writes `data` to `file`, relative to `test-results/e2e`, and answers its whole path. Everything a
 * test leaves there is written here: a new checkout has no such folder, and a run that saves no
 * screenshots does not make it on the way.
 */
export async function writeResult(file: string, data: string | Uint8Array): Promise<string> {
  const target = path.resolve(screenshotDir, file);
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, data);
  return target;
}

/** Adds `line` to `file`, which is named as `writeResult` names it. */
export async function appendResult(file: string, line: string): Promise<void> {
  const target = path.resolve(screenshotDir, file);
  await mkdir(path.dirname(target), { recursive: true });
  await appendFile(target, `${line}\n`);
}

/** Writes `text` as `file` into `folder` of the results, and into `ORD_LOOK_SHOTS_DIR` when that is set. */
export async function writeLookNumbers(folder: string, file: string, text: string): Promise<void> {
  await writeResult(path.join(folder, file), text);
  const extra = process.env.ORD_LOOK_SHOTS_DIR;
  if (extra) await writeResult(path.resolve(extra, file), text);
}

/** Whether this run saves pictures. */
export const SAVES_SHOTS =
  process.env.ORD_E2E_SHOTS === '1' || Boolean(process.env.ORD_E2E_SHOTS_DIR);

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
 * when missing), when the run saves pictures. Pass `clip` to take a part of the page.
 */
export async function saveShot(
  target: Page | Locator,
  name: string,
  options: ShotOptions & { clip?: ShotClip } = {},
): Promise<void> {
  const { stable, clip } = options;
  if (stable !== undefined) await waitForStableLayout(pageOf(target), stable);
  await saveShotOf(
    () => (clip === undefined ? target.screenshot() : (target as Page).screenshot({ clip })),
    name,
  );
}

/**
 * Saves the picture `make` gives (a canvas read back, a crop of a frame) as `name` (`.png` is added
 * when missing), the way `saveShot` saves a screenshot. It is not made when the run saves none.
 */
export async function saveShotOf(
  make: () => Uint8Array | Promise<Uint8Array>,
  name: string,
): Promise<void> {
  if (!SAVES_SHOTS) return;
  const png = await make();
  const file = shotFile(name);
  await writeResult(file, png);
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
  const extra = process.env.ORD_E2E_SHOTS_DIR;
  await appendResult(extra ? path.resolve(extra, name) : name, line);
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
 * window back to its size, when the run saves pictures.
 */
export async function saveShotsAtSizes(
  page: Page,
  name: string,
  options: ShotOptions = {},
): Promise<void> {
  if (!SAVES_SHOTS) return;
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
