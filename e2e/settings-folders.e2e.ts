// End-to-end checks of Settings › osu! folders as a person uses them: Browse… to a folder that is
// not an osu! installation (the row says Not found and the library loses that source's sets),
// Detect automatically (they come back), Don't read (they go, and come back the same way) and
// Rescan ("nothing new"). The osu! installations are synthetic folders in a fake home, so the
// run works on every platform and never sees the machine's own osu!: the folder dialog is
// answered by the test. Lazer needs a POSIX fake helper (see sources.e2e.ts), so its own
// Don't read check runs there only. The tests of a block build on each other (each starts from
// what the one before left in the app), so they run in file order and must not be shuffled.
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { snapshotTree } from '../test-support/stable-install.ts';
import { LAZER_SET, STABLE_FOLDER, makePlayableLazer, makePlayableStable } from './fake-osu.ts';
import { answerImportDialog, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';

const onWindows = process.platform === 'win32';

/** The registry keys automatic detection reads, where stable's file types are registered. */
const REGISTRY_KEYS = [
  'HKEY_CLASSES_ROOT\\osu!\\shell\\open\\command',
  'HKEY_CLASSES_ROOT\\osustable.File.osz\\Shell\\Open\\Command',
];

const STABLE_SET = `stable:${STABLE_FOLDER}`;
const LAZER_SET_ID = `lazer:${LAZER_SET}`;

/**
 * Whether Windows knows an installed osu! stable (its file type in the registry). Automatic
 * detection asks the registry first, which a test cannot redirect, so on such a machine it would
 * find the real installation instead of the synthetic one.
 */
function registryKnowsStable(): boolean {
  if (!onWindows) return false;
  return REGISTRY_KEYS.some((key) => {
    try {
      execFileSync('reg.exe', ['query', key, '/ve'], { stdio: 'ignore', windowsHide: true });
      return true;
    } catch {
      return false;
    }
  });
}

/**
 * The environment of a person's account in `home`, where automatic detection looks for the
 * installations; the explicit folder overrides the tests normally use are empty, as they would
 * win over every setting.
 */
function accountEnvironment(home: string, helper: string): Record<string, string> {
  return {
    ORD_STABLE_PATH: '',
    ORD_LAZER_PATH: '',
    ...(helper === '' ? {} : { ORD_HELPER_PATH: helper }),
    HOME: home,
    USERPROFILE: home,
    LOCALAPPDATA: path.join(home, 'AppData', 'Local'),
    APPDATA: path.join(home, 'AppData', 'Roaming'),
    XDG_DATA_HOME: path.join(home, '.local', 'share'),
  };
}

/** Where automatic detection looks for stable in `home`. */
function stableHome(home: string): string {
  return onWindows
    ? path.join(home, 'AppData', 'Local', 'osu!')
    : path.join(home, '.local', 'share', 'osu!');
}

/** Where automatic detection looks for lazer in `home` (POSIX). */
function lazerHome(home: string): string {
  return path.join(home, '.local', 'share', 'osu');
}

/** Opens Settings › osu! folders (from the welcome when there is nothing to list). */
async function openFolders(page: Page): Promise<void> {
  if (await page.isVisible('#onboarding')) {
    await page.click('[data-card="locate"]');
  } else {
    await page.click('#settings-button');
    await page.click('[data-category="folders"]');
  }
  await page.waitForSelector('.settings [data-folder="stable"]');
}

async function closeSettings(page: Page): Promise<void> {
  await page.keyboard.press('Escape');
  await page.waitForSelector('.settings', { state: 'detached' });
}

/** Waits for the row `source` to show `status` (the row redraws when the answer arrives). */
async function expectRowStatus(page: Page, source: string, status: RegExp): Promise<void> {
  await page.waitForFunction(
    ({ source, pattern }) =>
      new RegExp(pattern).test(
        document.querySelector(`.settings [data-folder="${source}"] [data-status]`)?.textContent ??
          '',
      ),
    { source, pattern: status.source },
  );
}

async function setCount(page: Page): Promise<number> {
  return page.locator('#beatmap-sets [data-set-id]').count();
}

describe('osu! folders in the settings, stable', () => {
  let launched: LaunchedApp;
  let page: Page;
  let stableRoot: string;
  let elsewhere: string;
  let before: Record<string, string>;

  beforeAll(async () => {
    launched = await launchApp(
      async ({ tempDir }) => {
        const home = path.join(tempDir, 'home');
        stableRoot = stableHome(home);
        await makePlayableStable(stableRoot);
        // A folder that exists but is no osu! installation.
        elsewhere = path.join(tempDir, 'documents');
        await mkdir(elsewhere, { recursive: true });
        await writeFile(path.join(elsewhere, 'notes.txt'), 'not osu!');
        before = await snapshotTree(stableRoot);
        // Starts on the synthetic folder as a person's chosen one, so that nothing looks for the
        // machine's own installation (on Windows the registry could name one).
        await mkdir(path.join(tempDir, 'user-data'), { recursive: true });
        await writeFile(
          path.join(tempDir, 'user-data', 'local-sources.json'),
          JSON.stringify({
            version: 1,
            stable: { mode: 'manual', path: stableRoot },
            lazer: { mode: 'auto' },
          }),
        );
      },
      ({ tempDir }) => accountEnvironment(path.join(tempDir, 'home'), ''),
    );
    page = launched.page;
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  afterAll(async () => {
    await launched?.close();
  });

  /** Browse… in the stable row, answered with `folder`. */
  async function browseTo(folder: string): Promise<void> {
    await answerImportDialog(launched.app, [folder]);
    await openFolders(page);
    await page.click('.settings [data-folder="stable"] [data-action="browse"]');
  }

  it('reads the folder that was chosen', async () => {
    await page.waitForSelector(`[data-set-id="${STABLE_SET}"]`, { timeout: 60_000 });
    await openFolders(page);
    await expectRowStatus(page, 'stable', /^Chosen folder · 1 beatmap set/);
    expect(await page.textContent('.settings [data-folder="stable"] [data-field="path"]')).toBe(
      stableRoot,
    );
    await closeSettings(page);
  });

  it('shows Not found and drops the sets after Browse… to a folder that is not osu!', async () => {
    await browseTo(elsewhere);
    await expectRowStatus(page, 'stable', /^Not found in this folder$/);
    await closeSettings(page);
    // Nothing is left to show: the welcome takes the library's place.
    await page.waitForSelector('#onboarding');
    expect(await setCount(page)).toBe(0);
  });

  it('reads the installation again after Browse… to its folder', async () => {
    await browseTo(stableRoot);
    await expectRowStatus(page, 'stable', /^Chosen folder · 1 beatmap set/);
    await closeSettings(page);
    await page.waitForSelector(`#beatmap-sets [data-set-id="${STABLE_SET}"]`);
    expect(await setCount(page)).toBe(1);
  });

  it('hides the sets with Don’t read and brings them back with Browse…', async () => {
    await openFolders(page);
    await page.click('.settings [data-folder="stable"] [data-action="off"]');
    await expectRowStatus(page, 'stable', /^Off: not read/);
    // Rescan has nothing to read, and Don’t read is not offered twice.
    expect(await page.isDisabled('.settings [data-folder="stable"] [data-action="rescan"]')).toBe(
      true,
    );
    expect(await page.locator('.settings [data-folder="stable"] [data-action="off"]').count()).toBe(
      0,
    );
    await closeSettings(page);
    await page.waitForSelector('#onboarding');
    expect(await setCount(page)).toBe(0);

    await browseTo(stableRoot);
    await expectRowStatus(page, 'stable', /^Chosen folder · 1 beatmap set/);
    await closeSettings(page);
    await page.waitForSelector(`#beatmap-sets [data-set-id="${STABLE_SET}"]`);
  });

  it('says nothing is new when Rescan finds the same sets', async () => {
    await page.click('#rescan-button');
    await page.waitForSelector('.toast >> text=/Scan finished: stable 1 set, nothing new/', {
      timeout: 30_000,
    });
    expect(await setCount(page)).toBe(1);
  });

  // Automatic detection asks the registry first on Windows, which a test cannot redirect: where
  // osu! is installed it would read the machine's own installation, so the step is left out there.
  it.skipIf(registryKnowsStable())(
    'finds the installation in the usual place after Detect automatically',
    async () => {
      await browseTo(elsewhere);
      await expectRowStatus(page, 'stable', /^Not found in this folder$/);
      await page.click('.settings [data-folder="stable"] [data-action="auto"]');
      await expectRowStatus(page, 'stable', /^Detected · 1 beatmap set/);
      expect(await page.textContent('.settings [data-folder="stable"] [data-field="path"]')).toBe(
        stableRoot,
      );
      expect(
        await page.locator('.settings [data-folder="stable"] [data-action="auto"]').count(),
      ).toBe(0);
      await closeSettings(page);
      await page.waitForSelector(`#beatmap-sets [data-set-id="${STABLE_SET}"]`);
      expect(await setCount(page)).toBe(1);
    },
  );

  it('left the stable folder as it was', async () => {
    expect(await snapshotTree(stableRoot)).toEqual(before);
    expect(launched.consoleErrors).toEqual([]);
  });
});

describe.skipIf(onWindows)(
  'osu! folders in the settings, lazer (needs a POSIX fake helper)',
  () => {
    let launched: LaunchedApp;
    let page: Page;

    beforeAll(async () => {
      let helper = '';
      launched = await launchApp(
        async ({ tempDir }) => {
          const home = path.join(tempDir, 'home');
          await makePlayableStable(stableHome(home));
          helper = await makePlayableLazer(lazerHome(home), path.join(tempDir, 'helper'));
        },
        ({ tempDir }) => accountEnvironment(path.join(tempDir, 'home'), helper),
      );
      page = launched.page;
      await page.setViewportSize({ width: 1440, height: 900 });
    });

    afterAll(async () => {
      await launched?.close();
    });

    it('hides lazer’s sets with Don’t read and brings them back with Detect automatically', async () => {
      // lazer's own set, and the set it shares with stable.
      await page.waitForSelector(`[data-set-id="${LAZER_SET_ID}"]`, { timeout: 60_000 });
      expect(await setCount(page)).toBe(2);

      await openFolders(page);
      await page.click('.settings [data-folder="lazer"] [data-action="off"]');
      await expectRowStatus(page, 'lazer', /^Off: not read/);
      await closeSettings(page);
      await page.waitForFunction(
        () => document.querySelectorAll('#beatmap-sets [data-set-id]').length === 1,
      );
      expect(await page.locator(`#beatmap-sets [data-set-id="${LAZER_SET_ID}"]`).count()).toBe(0);
      expect(await page.locator(`#beatmap-sets [data-set-id="${STABLE_SET}"]`).count()).toBe(1);

      await openFolders(page);
      await page.click('.settings [data-folder="lazer"] [data-action="auto"]');
      await expectRowStatus(page, 'lazer', /^Detected · 2 beatmap sets/);
      await closeSettings(page);
      await page.waitForSelector(`#beatmap-sets [data-set-id="${LAZER_SET_ID}"]`, {
        timeout: 30_000,
      });
      expect(await setCount(page)).toBe(2);
      expect(launched.consoleErrors).toEqual([]);
    });
  },
);
