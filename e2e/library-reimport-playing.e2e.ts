// End-to-end check of importing again the beatmap set that is being played: the same archive
// changes nothing, a changed archive replaces the set's files, and the playback goes on either
// way. On Windows, where a file another program holds open cannot be replaced, importing a set
// with a file held open is refused as in use (whether the archive is the same or changed), the
// set stays as it was and complete, and the same import works once the file is let go.
import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { ImportResult } from '@ord/core';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeZip } from '../test-support/archives.ts';
import { HOLDS_LOCK, NO_LOCK_REASON, holdFileOpen } from '../test-support/file-hold.ts';
import type { FileHold } from '../test-support/file-hold.ts';
import { importFiles, invoke, launchApp } from './launch.ts';
import { untilValue } from './timing.ts';
import type { LaunchedApp } from './launch.ts';
import { waitForPlayback } from './player.ts';
import { openAutoPlay } from './studio-elements.ts';
import { clickTrackWav, syntheticOsuFile } from './synthetic-map.ts';

const SET_NAME = 'Synthetic Artist - Synthetic Song';
const DIFFICULTY = `${SET_NAME} (Test Mapper) [Auto Test].osu`;

let launched: LaunchedApp;
let page: Page;
/** The folder of the imported set that is played, in the library. */
let setFolder = '';

/** The archive of the set with `extra` files besides its own, in a folder of its own (the set's name is the file's). */
async function archiveWith(label: string, extra: Record<string, string>): Promise<string> {
  const file = path.join(launched.tempDir, label, `${SET_NAME}.osz`);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(
    file,
    makeZip([
      { name: DIFFICULTY, data: syntheticOsuFile('click.wav') },
      { name: 'click.wav', data: clickTrackWav(8000), deflate: true },
      ...Object.entries(extra).map(([name, text]) => ({ name, data: Buffer.from(text) })),
    ]),
  );
  return file;
}

/** The files of `folder` with a hash of each one's bytes, by name. */
async function contents(folder: string): Promise<Record<string, string>> {
  const found: Record<string, string> = {};
  for (const name of (await readdir(folder)).sort()) {
    found[name] = createHash('sha256')
      .update(await readFile(path.join(folder, name)))
      .digest('hex');
  }
  return found;
}

/** The files of `folder` with their sizes (a file held open cannot be read, but can be asked about). */
async function listing(folder: string): Promise<Record<string, number>> {
  const found: Record<string, number> = {};
  for (const name of (await readdir(folder)).sort()) {
    found[name] = (await stat(path.join(folder, name))).size;
  }
  return found;
}

/** Imports `archive` and answers what the import said of it. */
async function importArchive(archive: string): Promise<ImportResult> {
  const result = await importFiles(page, [archive]);
  if (!result.ok) throw new Error(`The import failed: ${result.error.message}`);
  return result.value[0]!;
}

/** The code and message of a refused import as one text, so that a failure shows what the app said. */
function refusal(result: ImportResult): string {
  return result.ok
    ? `imported (${result.change})`
    : `${result.error.code}: ${result.error.message}`;
}

/** How many sets the library lists. */
async function setCount(): Promise<number> {
  return (await invoke(page, 'library.listBeatmapSets', {})).length;
}

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await openAutoPlay(launched);
  setFolder = path.join((await invoke(page, 'app.info', {})).dataDir, 'songs', SET_NAME);
  // Playing, as when the set is re-imported while it is being watched.
  await page.keyboard.press('Space');
  await waitForPlayback(page, (state) => state.playing);
}, 180_000);

afterAll(async () => {
  await launched?.close();
});

describe('importing again the set that is being played', () => {
  let firstFiles: Record<string, string>;

  it('changes nothing when the archive is the same, and the playback goes on', async () => {
    firstFiles = await contents(setFolder);
    expect(Object.keys(firstFiles)).toContain('click.wav');
    const played = (await waitForPlayback(page, (state) => state.playing)).time;
    const result = await importArchive(await archiveWith('same', {}));
    expect(result).toMatchObject({ ok: true, type: 'beatmapset', change: 'unchanged' });
    expect(await contents(setFolder)).toEqual(firstFiles);
    await waitForPlayback(page, (state) => state.playing && state.time > played);
  });

  it('replaces the files when the archive changed, and the playback goes on', async () => {
    const played = (await waitForPlayback(page, (state) => state.playing)).time;
    const result = await importArchive(await archiveWith('second', { 'notes.txt': 'second' }));
    expect(result).toMatchObject({ ok: true, type: 'beatmapset', change: 'updated' });
    const now = await contents(setFolder);
    expect(Object.keys(now).sort()).toEqual([...Object.keys(firstFiles), 'notes.txt'].sort());
    expect(now['click.wav']).toBe(firstFiles['click.wav']);
    expect(await setCount()).toBe(1);
    await waitForPlayback(page, (state) => state.playing && state.time > played);
  });

  describe.skipIf(!HOLDS_LOCK)(`with a file of the set held open (${NO_LOCK_REASON})`, () => {
    let hold: FileHold | null = null;
    let before: Record<string, number>;

    beforeAll(async () => {
      before = await listing(setFolder);
      hold = await holdFileOpen(path.join(setFolder, 'click.wav'));
    }, 90_000);

    afterAll(async () => {
      await hold?.release();
    });

    it('refuses the same archive as in use, and leaves the set whole', async () => {
      const result = await importArchive(
        await archiveWith('same-again', { 'notes.txt': 'second' }),
      );
      expect(refusal(result)).toMatch(/^IN_USE: /);
      expect(await listing(setFolder)).toEqual(before);
    });

    it('refuses a changed archive as in use, and leaves the set whole', async () => {
      const result = await importArchive(await archiveWith('third', { 'notes.txt': 'third' }));
      expect(refusal(result)).toMatch(/^IN_USE: /);
      expect(await listing(setFolder)).toEqual(before);
      expect(await setCount()).toBe(1);
    });

    it('replaces the files once the file is let go', async () => {
      await hold!.release();
      hold = null;
      const archive = await archiveWith('fourth', { 'notes.txt': 'fourth' });
      const result = await untilValue(
        () => importArchive(archive),
        (answer) => answer.ok,
        {
          timeoutMs: 20_000,
          intervalMs: 500,
        },
      );
      expect(result).toMatchObject({ ok: true, change: 'updated' });
      expect(await readFile(path.join(setFolder, 'notes.txt'), 'utf8')).toBe('fourth');
    });
  });

  it('logged no console errors', () => {
    expect(launched.consoleErrors).toEqual([]);
  });
});
