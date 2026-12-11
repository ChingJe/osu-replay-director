// End-to-end checks of the check for a newer version: in a development build nothing is sent;
// with an answer of the releases API in a file (what the tests stand in for GitHub with) the
// start shows the notice with the release link, "Not for this version" is remembered across a
// restart, the settings row says what was found, and turning the check off keeps it off.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { invoke, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { flushSaves } from './saved.ts';
import { saveShot } from './shots.ts';
import { quietFor, untilValue } from './timing.ts';

const launches: LaunchedApp[] = [];
afterAll(async () => {
  for (const launched of launches) await launched.close().catch(() => {});
});

/** The tag the made-up answer names: far above any real version. */
const NEWER = '99.0.0';

async function launch(answer: boolean): Promise<LaunchedApp> {
  const launched = await launchApp(
    async ({ tempDir }) => {
      await mkdir(tempDir, { recursive: true });
      await writeFile(
        path.join(tempDir, 'release.json'),
        JSON.stringify({ tag_name: `v${NEWER}` }),
      );
    },
    ({ tempDir }) =>
      answer ? { ORD_TEST_UPDATE_RESPONSE: path.join(tempDir, 'release.json') } : {},
  );
  launches.push(launched);
  await launched.page.waitForSelector('#beatmap-sets[data-state="ready"]');
  return launched;
}

async function openGeneral(launched: LaunchedApp): Promise<void> {
  const { page } = launched;
  if (!(await page.$('.settings'))) await page.click('#settings-button');
  await page.waitForSelector('.settings');
  await page.click('[data-category="general"]');
  await page.waitForSelector('.settings__page[data-category="general"]');
  await page.waitForFunction(
    () => !document.querySelector('[data-setting="update-check"] .spinner'),
  );
}

describe('the check for a newer version', () => {
  it('sends nothing and shows nothing in a development build', async () => {
    const launched = await launch(false);
    const { page } = launched;
    // A quiet time: the start-up check has been asked by now, and would have shown a notice.
    await quietFor(1500);
    expect(await page.$('[data-toast-action="open release page"]')).toBeNull();
    expect(await invoke(page, 'updates.check', { manual: true })).toMatchObject({
      enabled: true,
      available: null,
      checkedAt: null,
    });
    await openGeneral(launched);
    expect(await page.textContent('[data-setting="update-check"]')).toContain('Not checked yet');
  });

  it('tells of a newer version at start, remembers "Not for this version" and shows it in settings', async () => {
    const launched = await launch(true);
    const { page } = launched;
    await page.waitForSelector('[data-toast-action="open release page"]');
    await page
      .locator('.toast', { hasText: `Version ${NEWER} is available` })
      .waitFor({ timeout: 10_000 });
    await saveShot(page, 'update-notice.png');
    await page.click('[data-toast-action="not for this version"]');
    await untilValue(
      () => invoke(page, 'updates.status', {}),
      (status) => status.dismissedVersion === NEWER,
    );

    await openGeneral(launched);
    expect(await page.textContent('[data-setting="update-check"]')).toContain(
      `Version ${NEWER} is available`,
    );
    expect(await page.getAttribute('[data-action="open-release"]', 'href')).toBe(
      `https://github.com/ChingJe/osu-replay-director/releases/tag/v${NEWER}`,
    );
    await saveShot(page, 'update-settings.png');

    // After a restart the day's answer is kept and the dismissed version is not announced again.
    const again = await launched.restart();
    launches.push(again);
    await again.page.waitForSelector('#beatmap-sets[data-state="ready"]');
    expect((await invoke(again.page, 'updates.status', {})).available?.version).toBe(NEWER);
    expect(await again.page.$('[data-toast-action="open release page"]')).toBeNull();
  });

  it('stays off once turned off, and says so in the privacy table', async () => {
    const launched = await launch(true);
    const { page } = launched;
    await page.waitForSelector('[data-toast-action="open release page"]');
    await page.click('[data-toast-action="not for this version"]');
    await openGeneral(launched);
    await page.click('[data-setting="update-check"] [data-switch="updateCheck"]');
    await page.waitForFunction(
      () =>
        document
          .querySelector('[data-setting="update-check"] [data-field="update-state"]')
          ?.textContent?.startsWith('Off') === true,
    );
    expect(await page.isDisabled('[data-action="check-updates"]')).toBe(true);
    // The switch is a setting: written to the file the main process reads it from.
    await flushSaves(page);
    expect((await invoke(page, 'updates.check', { manual: true })).enabled).toBe(false);
    await page.click('[data-category="privacy"]');
    await page.waitForSelector('[data-connection="updates"]');
    expect(await page.textContent('[data-connection="updates"]')).toContain('Off');

    const again = await launched.restart();
    launches.push(again);
    await again.page.waitForSelector('#beatmap-sets[data-state="ready"]');
    expect((await invoke(again.page, 'updates.status', {})).enabled).toBe(false);
  });
});
