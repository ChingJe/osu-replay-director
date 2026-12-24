// End-to-end check of the note of a Mods clip on a stable replay without mods. Such a replay always
// carries Classic, which the element leaves out, so the element draws nothing and the Inspector
// says so: the note and the element ask the same function.
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fakeOnlineAnswers } from './fake-online.ts';
import { launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { clickClip, openSyntheticReplayStudio, savedElementClips } from './studio-elements.ts';

const NOTE = '[data-studio="inspector"] [data-hint="no-mods"]';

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
