// End-to-end checks of two hints of the studio, on a synthetic map played by Auto without mods:
//  - the Inspector of a Mods clip says that nothing is drawn while the play has no mods, and says
//    nothing once it has some (or for another kind of clip);
//  - when loading the play again fails after Apply changed the mods, the message has an Undo that
//    takes the step back (Ctrl+Y gives it again); a load that failed for another reason has none,
//    and neither has one after something else was changed since.
import type { ElementClip } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { waitForInspector } from './inspector.ts';
import { launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { savedProject } from './saved.ts';
import { saveShot } from './shots.ts';
import { clickClip, openAutoStudio, savedElementClips } from './studio-elements.ts';
import { untilValue } from './timing.ts';

const BUTTON = '[data-player="auto-mods-button"]';
const POP = '[data-player="auto-mods-pop"]';
const NOTE = '[data-studio="inspector"] [data-studio="mods-empty-note"]';
const UNDO = '[data-player="load-undo"]';
const SKINS = ['builtin:clean', 'builtin:neon', 'builtin:flat'];
const ERROR = '.playback[data-state="error"]';
const READY = '.playback[data-state="ready"]';

let launched: LaunchedApp;
let page: Page;

const modsOf = async (): Promise<string[]> =>
  (
    (await savedProject(page)).project as unknown as { auto: { mods: { acronym: string }[] } }
  ).auto.mods
    .map((mod) => mod.acronym)
    .sort();

async function edit(change: Record<string, unknown>): Promise<void> {
  expect(
    await page.evaluate((applied) => window.__ordTestEdit!(applied as never), change),
  ).toBeNull();
}

/** Waits until the saved project's mods are `acronyms`. */
const modsAre = async (acronyms: readonly string[]): Promise<void> => {
  await untilValue(modsOf, (now) => now.join() === acronyms.join(), { timeoutMs: 30_000 });
};

/** Applies the mods `acronyms` (the ones the picker shows as chosen are toggled). */
async function apply(acronyms: readonly string[]): Promise<void> {
  await page.click(BUTTON);
  await page.waitForSelector(POP);
  for (const acronym of acronyms) await page.click(`${POP} [data-auto-mod="${acronym}"]`);
  await page.click(`${POP} [data-action="apply"]`);
  await page.waitForSelector(POP, { state: 'detached' });
}

/** Makes every skin fail to load (a load of the play then ends on its error screen). */
const failSkins = (list: string[]): Promise<void> =>
  page.evaluate((skins) => {
    window.__ordTestFailSkins = skins;
  }, list);

/** The failures this test asked for are on the console; they are not errors here. */
function forgetAskedFailures(): void {
  for (const text of launched.consoleErrors.filter((entry) =>
    entry.includes('made to fail by a test'),
  )) {
    launched.consoleErrors.splice(launched.consoleErrors.indexOf(text), 1);
  }
}

async function selectClip(clip: ElementClip): Promise<void> {
  await clickClip(page, clip.id);
  await waitForInspector(page);
}

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await openAutoStudio(launched);
}, 180_000);

afterAll(async () => {
  await launched?.close();
});

describe('the Inspector of a Mods clip', () => {
  let mods: ElementClip;

  it('says that nothing is drawn while the play has no mods', async () => {
    expect(await modsOf()).toEqual([]);
    await edit({ op: 'addElement', type: 'mods', at: 0 });
    mods = (await savedElementClips(page)).find((clip) => clip.type === 'mods')!;
    expect(mods).toBeDefined();
    await selectClip(mods);
    expect(await page.textContent(NOTE)).toBe('This play has no mods, so nothing is drawn.');
    // A play without mods is no fault: the quiet note, not an alert, right above the style list.
    expect(await page.getAttribute(NOTE, 'class')).toBe('studio-note');
    expect(await page.getAttribute(NOTE, 'role')).toBeNull();
    // Right above the Style section: the next element is the one that holds the style list.
    expect(
      await page.$eval(NOTE, (note) => {
        const style = document.querySelector(
          '[data-studio="inspector"] [data-studio="style-picker"]',
        );
        return (
          style !== null &&
          (note.compareDocumentPosition(style) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0 &&
          note.nextElementSibling === style
        );
      }),
    ).toBe(true);
    await saveShot(page, 'mods-hint-note', { stable: ['[data-studio="inspector"]'] });
  });

  it('says nothing for another kind of clip', async () => {
    const other = (await savedElementClips(page)).find((clip) => clip.type === 'score')!;
    await selectClip(other);
    expect(await page.$(NOTE)).toBeNull();
  });

  it('follows Apply and an undo with the clip left selected', async () => {
    await selectClip(mods);
    expect(await page.$(NOTE)).not.toBeNull();
    // Nothing selects the clip again below: the note comes and goes with the mods.
    await apply(['HD']);
    await page.waitForSelector(READY, { timeout: 60_000 });
    await modsAre(['HD']);
    await page.waitForSelector(NOTE, { state: 'detached', timeout: 30_000 });
    await page.locator('body').click({ position: { x: 5, y: 5 } });
    await page.keyboard.press('Control+KeyZ');
    await page.waitForSelector(READY, { timeout: 60_000 });
    await modsAre([]);
    await page.waitForSelector(NOTE, { timeout: 30_000 });
    expect(await page.textContent(NOTE)).toBe('This play has no mods, so nothing is drawn.');
  });
});

describe('Undo in the message of a load that failed after Apply', () => {
  it('takes the mods back and loads the play, and Ctrl+Y gives them again', async () => {
    await failSkins(SKINS);
    await apply(['FL']);
    await page.waitForSelector(ERROR, { timeout: 60_000 });
    forgetAskedFailures();
    await saveShot(page, 'mods-undo-message', { stable: ['.playback-status'] });
    expect(await page.textContent(UNDO)).toBe('Undo');
    await failSkins([]);
    await page.click(UNDO);
    await page.waitForSelector(READY, { timeout: 60_000 });
    expect(await modsOf()).toEqual([]);
    await page.locator('body').click({ position: { x: 5, y: 5 } });
    await page.keyboard.press('Control+KeyY');
    await page.waitForSelector(READY, { timeout: 60_000 });
    await modsAre(['FL']);
  });

  it('is not there for a load that failed for another reason', async () => {
    // The mods above worked once their load had succeeded; now a skin is chosen that cannot load.
    const [play] = (await savedProject(page)).project.timeline.video
      .flatMap((track) => track.clips)
      .filter((clip) => clip.kind === 'playfield');
    await failSkins(SKINS);
    await edit({ op: 'setPlayfieldLook', clips: [play!.id], patch: { skinId: 'builtin:flat' } });
    await page.waitForSelector(ERROR, { timeout: 60_000 });
    forgetAskedFailures();
    expect(await page.$(UNDO)).toBeNull();
    await failSkins([]);
    await page.locator('body').click({ position: { x: 5, y: 5 } });
    await page.keyboard.press('Control+KeyZ');
    await page.waitForSelector(READY, { timeout: 60_000 });
  });

  it('is not there when something else was changed after the mods', async () => {
    await failSkins(SKINS);
    await apply(['EZ']);
    await page.waitForSelector(ERROR, { timeout: 60_000 });
    expect(await page.$(UNDO)).not.toBeNull();
    // Another step on top of the mods': the load fails again, and Undo is gone.
    const [play] = (await savedProject(page)).project.timeline.video
      .flatMap((track) => track.clips)
      .filter((clip) => clip.kind === 'playfield');
    await edit({ op: 'setPlayfieldLook', clips: [play!.id], patch: { skinId: 'builtin:neon' } });
    await page.waitForFunction((selector) => document.querySelector(selector) === null, UNDO, {
      timeout: 60_000,
    });
    await page.waitForSelector(ERROR);
    expect(await page.$(UNDO)).toBeNull();
    forgetAskedFailures();
    await failSkins([]);
  });

  it('logged no console errors', () => {
    expect(launched.consoleErrors).toEqual([]);
  });
});
