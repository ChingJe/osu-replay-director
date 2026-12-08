// End-to-end check that a list opened in a select of the studio's inspector stays open while the
// playback plays: with a gameplay clip selected the inspector is drawn again every few frames as
// the playhead moves, and each drawing makes the select anew. The list must come back as it was,
// open and on the item the keys were on, and choosing from it must still work.
import { playfieldClipsOf } from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { osuFile } from '../test-support/osu-file.ts';
import { waitForInspector } from './inspector.ts';
import { launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { waitForPreview } from './preview-rig.ts';
import { clickClip, openAutoStudio } from './studio-elements.ts';
import { quietFor } from './timing.ts';

let launched: LaunchedApp;
let page: Page;

const OSU = osuFile({
  general: { AudioFilename: 'click.wav', AudioLeadIn: 0, Mode: 0, StackLeniency: undefined },
  metadata: {
    Title: 'Synthetic Song',
    Artist: 'Synthetic Artist',
    Creator: 'Test Mapper',
    Version: 'Auto Test',
  },
  difficulty: { HPDrainRate: 4, CircleSize: 4, OverallDifficulty: 6, ApproachRate: 9 },
  events: [],
  timingPoints: ['0,500,4,1,0,70,1,0'],
  hitObjects: [
    '100,100,9000,5,0,0:0:0:0:',
    '220,140,10000,1,2,0:0:0:0:',
    '340,100,11000,1,0,0:0:0:0:',
  ],
});

const SKIN = '[data-select="clip-skin"]';
/** How many times the panel must be seen drawn again with the list open. */
const REDRAWS = 4;

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await openAutoStudio(launched, OSU);
});

afterAll(async () => {
  await launched?.close();
});

/** What the page shows of the skin select: whether its list is open, and the option the keys are on. */
function listNow(): Promise<{ open: boolean; on: string | null }> {
  return page.evaluate((selector) => {
    const select = document.querySelector(selector);
    const active = document.activeElement;
    return {
      open: select?.querySelector('.menu--listbox.is-open') != null,
      on: select?.contains(active) === true ? (active?.getAttribute('data-value') ?? null) : null,
    };
  }, SKIN);
}

describe('a list open in a select of the inspector while the playback plays', () => {
  it('stays open, on the same item, through the redraws of the panel', async () => {
    const live = await page.evaluate(() => window.__ordTestProject?.() ?? null);
    const [playfield] = playfieldClipsOf((live!.project as { timeline: EditTimeline }).timeline);
    await clickClip(page, playfield!.id);
    await waitForInspector(page);
    await page.keyboard.press('Space');
    await waitForPreview(page, (now) => now.playing);

    await page.click(`${SKIN} .select__btn`);
    await page.waitForSelector(`${SKIN} .menu--listbox.is-open`);
    // The keys go one option down from the skin that is chosen.
    await page.keyboard.press('ArrowDown');
    const chosen = (await listNow()).on;
    expect(chosen).not.toBeNull();

    for (let redraw = 1; redraw <= REDRAWS; redraw++) {
      // Marks the select on the page; the panel drawing again replaces it with one that has no mark.
      await page.evaluate((selector) => {
        document.querySelector(selector)?.setAttribute('data-seen', '');
      }, SKIN);
      await page.waitForSelector(`${SKIN}:not([data-seen])`, { timeout: 10_000 });
      expect(await listNow(), `redraw ${redraw}`).toEqual({ open: true, on: chosen });
    }
    // The playback was playing all along: the panel was drawn for its moving playhead.
    expect((await waitForPreview(page, () => true)).playing).toBe(true);
    // Not closed by a redraw some time later either.
    await quietFor(500);
    expect((await listNow()).open).toBe(true);

    await page.keyboard.press('Escape');
    await page.waitForSelector(`${SKIN} .menu--listbox:not(.is-open)`, { state: 'attached' });
    expect((await listNow()).open).toBe(false);
  });
});
