// The mods of a stable replay's project: a Mods clip says why it draws nothing, and the play has
// no Mods button or label, as a replay's mods cannot be changed.
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fakeOnlineAnswers } from './fake-online.ts';
import { launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { waitForPlayback } from './player.ts';
import { clickClip, openSyntheticReplayStudio, savedElementClips } from './studio-elements.ts';

const NOTE = '[data-studio="inspector"] [data-hint="no-mods"]';
const BUTTON = '[data-player="auto-mods-button"]';
const LABEL = '[data-player="auto-mods"]';

let launched: LaunchedApp;
let page: Page;

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await fakeOnlineAnswers(launched, {});
  await openSyntheticReplayStudio(launched);
}, 240_000);

afterAll(async () => {
  await launched?.close();
});

describe('the note of a Mods clip on a stable replay without mods', () => {
  it('shows, because Classic is not drawn', async () => {
    expect(
      await page.evaluate(() =>
        window.__ordTestEdit!({ op: 'addElement', type: 'mods', at: 0 } as never),
      ),
    ).toBeNull();
    const mods = (await savedElementClips(page)).find((clip) => clip.type === 'mods')!;
    await clickClip(page, mods.id);
    expect(await page.getAttribute(NOTE, 'data-tip')).toBe(
      'This play has no mods, so nothing is drawn.',
    );
  });
});

describe('a replay’s project', () => {
  it('has no Mods button and no label, in the studio or in the playback view', async () => {
    await waitForPlayback(page, () => true);
    expect(await page.$(BUTTON)).toBeNull();
    expect(await page.$(LABEL)).toBeNull();
    await page.keyboard.press('KeyE');
    await page.waitForSelector('.playback:not([data-studio])');
    expect(await page.$(BUTTON)).toBeNull();
    expect(await page.$(LABEL)).toBeNull();
  });
});
