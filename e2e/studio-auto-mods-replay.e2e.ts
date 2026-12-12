// End-to-end check that a replay's project has no Mods button and no mods label: the mods of a
// replay are part of the play and cannot be changed.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fakeOnlineAnswers } from './fake-online.ts';
import { launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { waitForPlayback } from './player.ts';
import { openSyntheticReplayStudio } from './studio-elements.ts';

const BUTTON = '[data-player="auto-mods-button"]';
const LABEL = '[data-player="auto-mods"]';

describe('a replay’s project', () => {
  let app: LaunchedApp;

  beforeAll(async () => {
    app = await launchApp();
    await fakeOnlineAnswers(app, {});
    await openSyntheticReplayStudio(app);
  }, 180_000);

  afterAll(async () => {
    await app?.close();
  });

  it('has no Mods button and no label, in the studio or in the playback view', async () => {
    const other = app.page;
    await waitForPlayback(other, () => true);
    expect(await other.$(BUTTON)).toBeNull();
    expect(await other.$(LABEL)).toBeNull();
    await other.keyboard.press('KeyE');
    await other.waitForSelector('.playback:not([data-studio])');
    expect(await other.$(BUTTON)).toBeNull();
    expect(await other.$(LABEL)).toBeNull();
  });
});
