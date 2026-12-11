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
import { spacedBy, untilValue } from './timing.ts';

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
/** How far the playhead must move while the list is open: several of the panel's 120 ms drawings. */
const MOVED_MS = 800;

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

/** The playhead of the studio's preview, video ms. */
const playhead = (): Promise<number> => page.evaluate(() => window.__ordTestPreview!.time());

/** The skin the selected gameplay clip has now. */
async function skinNow(): Promise<string> {
  const live = await page.evaluate(() => window.__ordTestProject?.() ?? null);
  return playfieldClipsOf((live!.project as { timeline: EditTimeline }).timeline)[0]!.look.skinId!;
}

describe('a list open in a select of the inspector while the playback plays', () => {
  it('is left as it is while the playhead moves, and the panel catches up when it closes', async () => {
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
    // Marks the select on the page; a drawing of the panel would replace it with one without.
    await page.evaluate((selector) => {
      document.querySelector(selector)?.setAttribute('data-seen', '');
    }, SKIN);
    const from = await playhead();
    await untilValue(playhead, (now) => now >= from + MOVED_MS, { timeoutMs: 30_000 });
    expect(await page.locator(`${SKIN}[data-seen]`).count()).toBe(1);
    expect(await listNow()).toEqual({ open: true, on: chosen });
    expect((await waitForPreview(page, () => true)).playing).toBe(true);

    await page.keyboard.press('Escape');
    await page.waitForSelector(`${SKIN} .menu--listbox:not(.is-open)`, { state: 'attached' });
    // The panel is drawn again, for the playhead's place now, by the next tick.
    await page.waitForSelector(`${SKIN}:not([data-seen])`, { timeout: 10_000 });
  });

  it('takes the choice of a press that lasts longer than the panel’s drawing interval', async () => {
    const before = await skinNow();
    await page.click(`${SKIN} .select__btn`);
    await page.waitForSelector(`${SKIN} .menu--listbox.is-open`);
    const values = await page.$$eval(`${SKIN} [role="option"]`, (items) =>
      items.map((item) => item.getAttribute('data-value')!),
    );
    const wanted = values.find((value) => value !== before)!;
    expect(wanted).toBeDefined();
    const box = (await page
      .locator(`${SKIN} [role="option"][data-value="${wanted}"]`)
      .boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    // Longer than two drawings of the panel: a drawing that replaced the item would lose the click.
    await spacedBy(300);
    await page.mouse.up();
    await untilValue(skinNow, (now) => now === wanted, { timeoutMs: 30_000 });
    expect((await listNow()).open).toBe(false);
  });
});
