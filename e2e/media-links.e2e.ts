// End-to-end check of linked files in the Media tab, with the real files of a temporary folder:
// a file linked in place (the Linked mark, nothing copied), taken away (Media offline, with where
// it was and Relink…, the clip red), found again by choosing it (the same key, so the clip is
// back), changed (amber, nothing is used until the user decides; Use the changed file), copied
// into the library (the Copied mark: the original is not needed any more) and its link removed.
// The original is read-only: its bytes and time are checked after all of it.
// Screenshots go to test-results/e2e.
import { copyFile, mkdir, readFile, rename, rm, stat, utimes, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Page } from 'playwright';
import { afterAll, afterEach, beforeAll, expect, it } from 'vitest';
import { LOCAL_DIR, LOCAL_FILES, describeWithLocalData } from '../test-support/local-data.ts';
import { answerImportDialog, invoke, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import {
  PANEL,
  closeOpenDialogs,
  confirmImportPanel,
  openImportPanel,
  putRowOnTimeline,
  untilFileRead,
} from './media-panel.ts';
import { saveShot } from './shots.ts';
import { openAutoStudio } from './studio-elements.ts';
import { waitForStableLayout } from './layout.ts';
import { calendarNow, quietFor, untilValue } from './timing.ts';

let launched: LaunchedApp;
let page: Page;
let original: string;
let moved: string;
/** The key of the linked file. */
let key: string;

const NAME = 'recording.mp4';
const row = (): string => `[data-media="${key}"]`;
/** A screenshot once what was just drawn has settled. */
async function shot(name: string): Promise<unknown> {
  await waitForStableLayout(page, ['body']);
  return saveShot(page, `media-links-${name}`);
}

/** Has the page ask for the state of the linked files (as it does when the window gets the focus). */
async function lookAgain(): Promise<void> {
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
}

/** Makes `file` look like a recording that ended a minute ago. */
async function aged(file: string): Promise<void> {
  const then = new Date(calendarNow() - 60_000);
  await utimes(file, then, then);
}

/** Waits for the row of the linked file to be in `state`. */
async function inState(state: 'ok' | 'offline' | 'changed'): Promise<void> {
  await untilValue(
    async () => {
      await lookAgain();
      return page.locator(`${row()}[data-state="${state}"]`).count();
    },
    (count) => count === 1,
    { timeoutMs: 20_000, intervalMs: 300 },
  );
}

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await openAutoStudio(launched);
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.click('[data-tab="media"]');
  const folder = path.join(launched.tempDir, 'captures');
  await mkdir(path.join(folder, 'moved'), { recursive: true });
  original = path.join(folder, NAME);
  moved = path.join(folder, 'moved', NAME);
  await copyFile(path.join(LOCAL_DIR, 'media-samples', 'aac-48k.mp4'), original);
  await aged(original);
}, 120_000);

// A test that failed must not leave a dialog over the page for the tests after it.
afterEach(async () => {
  if (page) await closeOpenDialogs(page).catch(() => undefined);
});

afterAll(async () => {
  await launched?.close();
});

describeWithLocalData('a linked file', [LOCAL_FILES.mediaSampleManifest], () => {
  it('is linked in place: marked Linked, nothing of it in the library folder', async () => {
    await openImportPanel(launched, [original]);
    await page.locator(`${PANEL} [data-store="link"]`).check();
    await confirmImportPanel(page);
    const info = await untilValue(
      async () => (await invoke(page, 'assets.list', {})).find((asset) => asset.name === NAME),
      (found) => found !== undefined,
      { timeoutMs: 20_000 },
    );
    key = info!.sha256;
    expect(key).toMatch(/^link-/);
    await page.waitForSelector(`${row()} [data-mark="linked"]`);
    expect(await page.locator(`${row()} [data-mark="copied"]`).count()).toBe(0);
    expect(await page.textContent(`${row()} .studio-media__detail`)).toContain('Video');
    await putRowOnTimeline(page, NAME);
    await page.waitForSelector('[data-clip][data-element]:not([data-offline])');
    await shot('linked');
  });

  it('shows Media offline when the file is gone: where it was, Relink…, the clip in red', async () => {
    await untilFileRead(page.locator(row()));
    await rename(original, moved);
    await inState('offline');
    const trouble = (await page.textContent(`${row()} [data-trouble="offline"]`)) ?? '';
    expect(trouble).toContain('The original was at');
    expect(trouble).toContain(NAME);
    expect(await page.locator(`${row()} [data-mark="offline"]`).count()).toBe(1);
    await page.waitForSelector('[data-clip][data-offline="true"]');
    expect((await invoke(page, 'media.status', { keys: [key] }))[0]).toMatchObject({
      state: 'offline',
    });
    await shot('offline');
  });

  it('is found again by choosing the file, under the same key, and the clip comes back', async () => {
    await page.click(`${row()} [data-media-relink]`);
    await page.waitForSelector('dialog[data-dialog="relink"]');
    await answerImportDialog(launched.app, [moved]);
    await page.click('dialog[data-dialog="relink"] [data-action="choose-file"]');
    const candidate = page.locator('dialog[data-dialog="relink"] [data-candidate="same"]');
    await candidate.waitFor();
    expect(await candidate.textContent()).toContain('This is the same file.');
    await shot('relink');
    await candidate.locator('[data-action="relink-to"]').click();
    await page.waitForSelector('dialog[data-dialog="relink"]', { state: 'detached' });
    await inState('ok');
    await page.waitForSelector('[data-clip][data-element]:not([data-offline])');
    const info = (await invoke(page, 'assets.list', {})).find((asset) => asset.name === NAME);
    expect(info?.sha256).toBe(key);
  });

  it('is amber when it changed, used only after the user says so', async () => {
    const bytes = await readFile(moved);
    bytes[bytes.length - 40] = ~bytes[bytes.length - 40]! & 0xff;
    await writeFile(moved, bytes);
    await aged(moved);
    await inState('changed');
    const trouble = (await page.textContent(`${row()} [data-trouble="changed"]`)) ?? '';
    expect(trouble).toMatch(/Was .* when linked, is .* now/);
    await page.waitForSelector('[data-clip][data-offline="changed"]');
    await shot('changed');
    await page.click(`${row()} [data-media-accept]`);
    await inState('ok');
    await page.waitForSelector('[data-clip][data-element]:not([data-offline])');
  });

  it('is copied into the library: it is marked Copied and its original is not needed any more', async () => {
    await page.click(`${row()} [data-media-menu]`);
    await page.click('.menu [data-item="copy"]');
    await page.waitForSelector(`${row()} [data-mark="copied"]`, { timeout: 30_000 });
    expect(await page.locator(`${row()} [data-mark="linked"]`).count()).toBe(0);
    await rm(moved);
    await lookAgain();
    // A quiet time: the copy needs no original, so the row must stay as it is.
    await quietFor(500);
    expect((await invoke(page, 'media.status', { keys: [key] }))[0]).toMatchObject({ state: 'ok' });
    expect(await page.locator(`${row()}[data-state="ok"]`).count()).toBe(1);
  });

  it('is forgotten when its link is removed', async () => {
    await page.click(`${row()} [data-media-menu]`);
    await page.click('.menu [data-item="remove-link"]');
    await page.click('dialog[data-dialog="library-remove"] [data-action="confirm"]');
    await untilValue(
      async () => (await invoke(page, 'assets.list', {})).some((asset) => asset.sha256 === key),
      (present) => !present,
      { timeoutMs: 10_000 },
    );
    await page.waitForSelector(`${row()}[data-missing="true"]`);
  });

  it('keeps its menu open when the row is drawn again meanwhile (the file changes under the pointer)', async () => {
    const watched = path.join(launched.tempDir, 'captures', 'watched.mp4');
    await copyFile(path.join(LOCAL_DIR, 'media-samples', 'aac-44k.mp4'), watched);
    await aged(watched);
    await openImportPanel(launched, [watched]);
    await page.locator(`${PANEL} [data-store="link"]`).check();
    await confirmImportPanel(page);
    const info = await untilValue(
      async () =>
        (await invoke(page, 'assets.list', {})).find((asset) => asset.name === 'watched.mp4'),
      (found) => found !== undefined,
      { timeoutMs: 20_000 },
    );
    const watchedRow = `[data-media="${info!.sha256}"]`;
    await page.waitForSelector(`${watchedRow}[data-state="ok"]`);
    await page.click(`${watchedRow} [data-media-menu]`);
    await page.waitForSelector('.menu [data-item="remove-link"]');
    const menu = await page.evaluateHandle(() => document.querySelector('.menu'));
    // The file changes while the menu is open: the row is drawn again (amber).
    const bytes = await readFile(watched);
    bytes[bytes.length - 40] = ~bytes[bytes.length - 40]! & 0xff;
    await writeFile(watched, bytes);
    await aged(watched);
    await untilValue(
      async () => {
        await lookAgain();
        return page.locator(`${watchedRow}[data-state="changed"]`).count();
      },
      (count) => count === 1,
      { timeoutMs: 20_000, intervalMs: 300 },
    );
    // The same menu node is still open, and its button (now in the redrawn row) says so.
    expect(await menu.evaluate((node) => node?.isConnected)).toBe(true);
    expect(
      await page.locator(`${watchedRow} [data-media-menu][aria-expanded="true"]`).count(),
    ).toBe(1);
    await page.keyboard.press('Escape');
    await page.click(`${watchedRow} [data-media-menu]`);
    await page.click('.menu [data-item="remove-link"]');
    await page.click('dialog[data-dialog="library-remove"] [data-action="confirm"]');
    await untilValue(
      async () =>
        (await invoke(page, 'assets.list', {})).some((asset) => asset.name === 'watched.mp4'),
      (present) => !present,
      { timeoutMs: 10_000 },
    );
  });

  it('is never written to: a file linked, used, taken out and unlinked is as it was to the byte and the time', async () => {
    const kept = path.join(launched.tempDir, 'captures', 'kept.mp4');
    await copyFile(path.join(LOCAL_DIR, 'media-samples', 'aac-44k.mp4'), kept);
    await aged(kept);
    const before = { bytes: await readFile(kept), mtimeMs: (await stat(kept)).mtimeMs };
    await openImportPanel(launched, [kept]);
    await page.locator(`${PANEL} [data-store="link"]`).check();
    await confirmImportPanel(page);
    await page.waitForSelector('[data-media] [data-mark="linked"]');
    await putRowOnTimeline(page, 'kept.mp4');
    const info = (await invoke(page, 'assets.list', {})).find(
      (asset) => asset.name === 'kept.mp4',
    )!;
    await page.click(`[data-media="${info.sha256}"] [data-media-menu]`);
    await page.click('.menu [data-item="remove-link"]');
    await page.click('dialog[data-dialog="library-remove"] [data-action="confirm"]');
    await untilValue(
      async () =>
        (await invoke(page, 'assets.list', {})).some((asset) => asset.name === 'kept.mp4'),
      (present) => !present,
      { timeoutMs: 10_000 },
    );
    const after = { bytes: await readFile(kept), mtimeMs: (await stat(kept)).mtimeMs };
    expect(after.bytes.equals(before.bytes)).toBe(true);
    expect(after.mtimeMs).toBe(before.mtimeMs);
  });
});

describeWithLocalData(
  'removing the link of a file the project uses',
  [LOCAL_FILES.mediaSampleManifest],
  () => {
    /** Links a copy of the sample as `name`, puts it on the timeline and returns its key and original. */
    async function linkedAndUsed(name: string): Promise<{ key: string; file: string }> {
      const file = path.join(launched.tempDir, 'captures', name);
      await copyFile(path.join(LOCAL_DIR, 'media-samples', 'aac-48k.mp4'), file);
      await aged(file);
      await openImportPanel(launched, [file]);
      await page.locator(`${PANEL} [data-store="link"]`).check();
      await confirmImportPanel(page);
      const info = await untilValue(
        async () => (await invoke(page, 'assets.list', {})).find((asset) => asset.name === name),
        (found) => found !== undefined,
        { timeoutMs: 20_000 },
      );
      await putRowOnTimeline(page, name);
      await page.waitForSelector(`[data-media="${info!.sha256}"]`);
      return { key: info!.sha256, file };
    }
    const clips = (): Promise<number> => page.locator('[data-clip][data-element]').count();
    const removeLinkOf = async (key: string): Promise<void> => {
      await page.click(`[data-media="${key}"] [data-media-menu]`);
      await page.click('.menu [data-item="remove-link"]');
      await page.waitForSelector('dialog[data-dialog="library-remove"][open]');
    };
    const confirm = async (): Promise<void> => {
      await page.click('dialog[data-dialog="library-remove"] [data-action="confirm"]');
      await page.waitForSelector('dialog[data-dialog="library-remove"]', { state: 'detached' });
    };

    it('takes the clips out with it when the box is ticked, and one Ctrl+Z brings them back', async () => {
      const bare = await clips();
      const { key: linked, file } = await linkedAndUsed('with-box.mp4');
      const used = await untilValue(clips, (count) => count > bare, { timeoutMs: 10_000 });
      const before = { bytes: await readFile(file), mtimeMs: (await stat(file)).mtimeMs };
      await removeLinkOf(linked);
      const text = (await page.textContent('dialog[data-dialog="library-remove"]'))!;
      expect(text).toContain('Remove the link to “with-box.mp4”?');
      expect(text).toContain('The original file stays where it is.');
      expect(text).toContain('Also remove it from this project (');
      await shot('remove-link-box');
      await page.check('dialog[data-dialog="library-remove"] [data-also-remove]');
      await confirm();
      await untilValue(clips, (count) => count === bare, { timeoutMs: 10_000 });
      await page.waitForSelector(`[data-media="${linked}"]`, { state: 'detached' });
      // One step brings the file and every clip back; the original was never touched.
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      await page.keyboard.press('Control+KeyZ');
      await untilValue(clips, (count) => count === used, { timeoutMs: 10_000 });
      await page.waitForSelector(`[data-media="${linked}"]`);
      expect((await readFile(file)).equals(before.bytes)).toBe(true);
      expect((await stat(file)).mtimeMs).toBe(before.mtimeMs);
    });

    it('leaves the clips, showing Media offline, when the box is not ticked', async () => {
      const bare = await clips();
      const { key: linked } = await linkedAndUsed('without-box.mp4');
      const used = await untilValue(clips, (count) => count > bare, { timeoutMs: 10_000 });
      await removeLinkOf(linked);
      expect(
        await page.locator('dialog[data-dialog="library-remove"] [data-also-remove]').isChecked(),
      ).toBe(false);
      await confirm();
      await untilValue(
        async () =>
          (await invoke(page, 'assets.list', {})).some((asset) => asset.sha256 === linked),
        (present) => !present,
        { timeoutMs: 10_000 },
      );
      expect(await clips()).toBe(used);
      await page.waitForSelector('[data-clip][data-offline="true"]');
    });
  },
);
