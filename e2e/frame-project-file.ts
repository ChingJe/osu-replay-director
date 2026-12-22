// What the frame baselines need for a case that opens a project file written by another version
// (`FrameCase.projectFile`) and for one that hashes the thumbnail.
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { PROJECT_FORMAT } from '@ord/core';
import type { Page } from 'playwright';
import { openedClipsProblem, projectFilePath } from './frame-baseline.ts';
import type { LaunchedApp } from './launch.ts';
import { newestStoredProject, patchSavedProject, savedProject } from './saved.ts';

interface StoredFile {
  format: string;
  version: number;
  id: string;
  meta: unknown;
  project: unknown;
}

/**
 * The text of a project file: the header on the first line without its closing brace, then the
 * project (the layout the app writes, which lets it list projects by reading one short line).
 */
function fileText(file: StoredFile): string {
  const header = JSON.stringify({
    format: PROJECT_FORMAT,
    version: file.version,
    id: file.id,
    meta: file.meta,
  });
  return `${header.slice(0, -1)},"project":\n${JSON.stringify(file.project)}}\n`;
}

/**
 * Puts the project file `name` (see `projectFilePath`) in place of the file of the play open in
 * the studio, keeping the file's id and the play it belongs to, so that the play opens with the
 * project of the file (the app opens a play with its newest version). Open the play again after.
 * `skinId` replaces the skin the file names for the whole video (a file of an earlier version has
 * one, which the upgrade gives to every clip).
 */
export async function putProjectFile(
  page: Page,
  launched: LaunchedApp,
  name: string,
  skinId?: string,
): Promise<void> {
  // A play nobody changed has no file yet; saving it unchanged makes one.
  if ((await savedProject(page)).id === null) await patchSavedProject(page, () => undefined);
  const current = await newestStoredProject(page);
  if (current?.id == null) throw new Error('The play has no project file to replace');
  const target = path.join(launched.dataDir, 'projects', `${current.id}.json`);
  const onDisk = JSON.parse(await readFile(target, 'utf8')) as StoredFile;
  const given = JSON.parse(await readFile(projectFilePath(name), 'utf8')) as StoredFile;
  if (given.format !== PROJECT_FORMAT) throw new Error(`${name} is not a project file`);
  if (skinId !== undefined) (given.project as { skinId: string }).skinId = skinId;
  await writeFile(target, fileText({ ...given, id: onDisk.id, meta: onDisk.meta }));
}

/** Every clip of a time line as `id:kind`: a clip replaced by another kind of the same id is another clip. */
function clipKeys(timeline: unknown): string[] {
  const { video } = timeline as { video: { clips: { id: string; kind: string }[] }[] };
  return video.flatMap((track) => track.clips.map((clip) => `${clip.id}:${clip.kind}`));
}

/**
 * Throws when the project the studio has opened is not the one of file `name`: in place of one the
 * app cannot use, the studio shows one made from the defaults (it says so in a notice; the file is
 * left as it is until an edit), which would make the case compare a project nobody asked for.
 * Every clip of the file must be there, by id and kind, and no other.
 */
export async function expectProjectOpened(page: Page, name: string): Promise<void> {
  const rebuilt = await page.locator('.toast:has-text("could not be used")').count();
  if (rebuilt > 0) {
    throw new Error(
      `The app could not use the timeline of ${name} and made a new one from the defaults`,
    );
  }
  const given = JSON.parse(await readFile(projectFilePath(name), 'utf8')) as StoredFile;
  const opened = await savedProject(page);
  const problem = openedClipsProblem(
    clipKeys((given.project as { timeline: unknown }).timeline),
    clipKeys(opened.project.timeline),
  );
  if (problem !== null)
    throw new Error(`The play did not open with the project of ${name}: ${problem}`);
}

/** The theme a case expects every clip of the upgraded project to carry. */
export interface ExpectedTheme {
  readonly baseId: string;
  readonly accent: string;
}

/**
 * Throws unless every element, card and failure clip, every look of a card for new clips and the
 * thumbnail of the project the studio has opened carry the theme `expected` (its base and accent),
 * and the project has no theme of its own any more. Each kind of clip must be there: a project
 * with none would pass an empty check. A project of the version that kept one theme for all
 * (it still has `theme`) is left alone, so that the same case can run on both versions.
 */
export async function expectThemes(page: Page, expected: ExpectedTheme): Promise<void> {
  const { project } = await savedProject(page);
  if (Object.hasOwn(project, 'theme')) return;
  const found = new Map<string, unknown[]>();
  const add = (kind: string, theme: unknown): void => {
    found.set(kind, [...(found.get(kind) ?? []), theme]);
  };
  const { video } = project.timeline as { video: { clips: { kind: string; theme?: unknown }[] }[] };
  for (const track of video) {
    for (const clip of track.clips) {
      if (['element', 'scene', 'fail'].includes(clip.kind)) add(`${clip.kind} clips`, clip.theme);
    }
  }
  const { scenes, thumbnail } = project as unknown as {
    scenes: Record<string, { theme?: unknown }[]>;
    thumbnail: { theme?: unknown };
  };
  for (const looks of Object.values(scenes))
    for (const look of looks) add('card looks', look.theme);
  add('thumbnail', thumbnail.theme);
  for (const kind of ['element clips', 'scene clips', 'card looks', 'thumbnail']) {
    if ((found.get(kind) ?? []).length === 0) throw new Error(`The project has no ${kind}`);
  }
  for (const [kind, themes] of found) {
    for (const theme of themes) {
      const { baseId, accent } = (theme ?? {}) as { baseId?: string; accent?: string };
      if (baseId !== expected.baseId || accent !== expected.accent) {
        throw new Error(
          `A ${kind} theme is ${baseId}/${accent}, not ${expected.baseId}/${expected.accent}`,
        );
      }
    }
  }
}

/** Where the made-up online data of the frame cases lives: the boards by mods. */
export const FRAME_BOARDS = {
  DT: [
    ['Fake DT A', 380],
    ['Fake DT B', 270],
    ['Fake DT C', 150],
    ['Fake DT D', 88],
  ],
  HD: [
    ['Fake HD A', 300],
    ['Fake HD B', 200],
    ['Fake HD C', 120],
  ],
  HDDT: [
    ['Fake HDDT A', 410],
    ['Fake HDDT B', 260],
  ],
} as const;

/**
 * Exports the thumbnail the studio's thumbnail workspace shows and returns the hash of the
 * picture's bytes (the same design gives the same bytes). The studio is left in that workspace.
 */
export async function exportedThumbnailHash(
  launched: LaunchedApp,
  keepIn?: string,
): Promise<string> {
  const { page } = launched;
  await page.click('[data-segmented="studio-workspace"] [data-value="thumbnail"]');
  await page.waitForSelector('.playback[data-workspace="thumbnail"] [data-thumb="canvas"]');
  // The strip of the data the thumbnail shows (the title, the player…) is filled once they are known.
  await page.waitForFunction(
    () => (document.querySelector('[data-thumb="data-strip"]')?.textContent ?? '').length > 0,
  );
  const folder = path.join(launched.tempDir, 'frame-thumbnail');
  await mkdir(folder, { recursive: true });
  const file = path.join(folder, 'thumbnail.png');
  await launched.app.evaluate(({ dialog }, target) => {
    dialog.showSaveDialog = (async () => ({
      canceled: false,
      filePath: target,
    })) as unknown as typeof dialog.showSaveDialog;
  }, file);
  await page.click('[data-thumb="export"]');
  // The toast can be on the page without being shown (a hidden stack): its text is what tells.
  await page.waitForSelector('.toast >> text=/Saved thumbnail\\.png/', { state: 'attached' });
  const bytes = await readFile(file);
  // Kept for looking at when the hashes of two versions differ.
  if (keepIn !== undefined) {
    await mkdir(keepIn, { recursive: true });
    await writeFile(path.join(keepIn, 'thumbnail.png'), bytes);
  }
  return createHash('sha256').update(bytes).digest('hex');
}
