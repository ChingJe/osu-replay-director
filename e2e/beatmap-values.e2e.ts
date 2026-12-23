// End-to-end checks of the beatmap values typed on a card, in the running studio on a synthetic
// map played by Auto, with no data of the website:
//  - the values typed in the Beatmap section are drawn, and emptying them gives the picture back;
//  - a value out of range is refused, and the card keeps what it had;
//  - of the two halves of a split card, one is changed and the other's picture stays the same;
//  - two cards selected together read Mixed where they differ, one edit writes to both, and one
//    undo takes it back from both.
import type { EditTimeline, SceneClip } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { waitForInspector } from './inspector.ts';
import type { LaunchedApp } from './launch.ts';
import { clearSelection, settle } from './mod-icons-wait.ts';
import { onFrameGrid, previewHash } from './preview-rig.ts';
import { launchWithLongMap, openStudioWith } from './preview-setup.ts';
import { savedProject } from './saved.ts';
import { clickClip } from './studio-elements.ts';
import { savedWhen } from './timeline-parts.ts';

let launched: LaunchedApp;
let page: Page;

const row = (field: string): string => `[data-studio="inspector"] [data-prop="beatmap:${field}"]`;
const input = (field: string): string => `${row(field)} [data-field="beatmap-${field}"]`;
const STATUS = `${row('status')} [data-select="beatmap-status"]`;

const beatmapCards = (timeline: EditTimeline): SceneClip[] =>
  timeline.video
    .flatMap((track) => track.clips)
    .filter((clip): clip is SceneClip => clip.kind === 'scene' && clip.scene === 'beatmapCard')
    .sort((a, b) => a.start - b.start);

/** Resolves to the beatmap values of the cards in time order, once the saved project has `wanted`. */
async function savedValues(wanted: readonly unknown[]): Promise<void> {
  const text = JSON.stringify(wanted);
  const read = (timeline: EditTimeline): string =>
    JSON.stringify(beatmapCards(timeline).map((clip) => clip.beatmap ?? null));
  const saved = await savedWhen(page, (timeline) => read(timeline) === text);
  expect(read(saved)).toBe(text);
}

async function select(id: string): Promise<void> {
  await clickClip(page, id);
  await waitForInspector(page, [id]);
  await page.waitForSelector(row('status'));
}

async function type(field: string, text: string): Promise<void> {
  await waitForInspector(page);
  await page.fill(input(field), text);
  await page.locator(input(field)).blur();
}

async function pickStatus(value: string): Promise<void> {
  await waitForInspector(page);
  await page.click(`${STATUS} .select__btn`);
  await page.click(`[role="option"][data-value="${value}"]`);
}

async function pictureAt(ms: number): Promise<string> {
  await clearSelection(page);
  await settle(page);
  return previewHash(page, ms);
}

describe('the beatmap values of a card', () => {
  /** The two halves of the beatmap card, and a moment in each in which it is settled. */
  let first: SceneClip;
  let second: SceneClip;
  let atFirst = 0;
  let atSecond = 0;

  beforeAll(async () => {
    ({ launched, page } = await launchWithLongMap());
    await page.click('[data-subtab="auto"]');
    await openStudioWith(
      page,
      true,
      () => undefined,
      () => {},
    );
    const [whole] = beatmapCards((await savedProject(page)).project.timeline);
    const cut = onFrameGrid(whole!.start + 2400);
    const refused = await page.evaluate(
      ([id, at]) => window.__ordTestEdit!({ op: 'split', clips: [id], at, alone: false }),
      [whole!.id, cut] as const,
    );
    expect(refused).toBeNull();
    const halves = beatmapCards(await savedWhen(page, (t) => beatmapCards(t).length === 2));
    [first, second] = halves as [SceneClip, SceneClip];
    atFirst = onFrameGrid(cut - 100);
    atSecond = onFrameGrid(cut + 100);
    await page.setViewportSize({ width: 1920, height: 1080 });
    await settle(page);
  }, 300_000);

  afterAll(async () => {
    await launched?.close();
  });

  it('are typed on one half, drawn there and not on the other, and given back when emptied', async () => {
    const plainFirst = await pictureAt(atFirst);
    const plainSecond = await pictureAt(atSecond);
    await select(first.id);
    expect(await page.getAttribute(input('favourites'), 'placeholder')).toBe('—');
    await pickStatus('loved');
    await savedValues([{ status: 'loved' }, null]);
    await type('favourites', '1,234');
    await savedValues([{ status: 'loved', favourites: 1234 }, null]);
    await type('playCount', '56789');
    await type('rankedDate', '2019-3-5');
    const typed = {
      status: 'loved',
      favourites: 1234,
      playCount: 56_789,
      rankedDate: '2019-03-05',
    };
    await savedValues([typed, null]);
    expect(await pictureAt(atFirst)).not.toBe(plainFirst);
    expect(await pictureAt(atSecond)).toBe(plainSecond);

    await select(first.id);
    for (const field of ['favourites', 'playCount', 'rankedDate']) await type(field, '');
    await waitForInspector(page);
    await page.click('[data-studio="beatmap-reset-status"]');
    await savedValues([null, null]);
    expect(await pictureAt(atFirst)).toBe(plainFirst);
  });

  it('refuse a value out of range and keep the one they had', async () => {
    await select(first.id);
    await type('rankedDate', '2019-03-05');
    await savedValues([{ rankedDate: '2019-03-05' }, null]);
    for (const wrong of ['2019-02-30', '2006-12-31', 'soon']) {
      await type('rankedDate', wrong);
      await page.waitForSelector(`${input('rankedDate')}[aria-invalid="true"]`);
      expect(await page.inputValue(input('rankedDate'))).toBe('2019-03-05');
    }
    await type('playCount', '1000000000');
    await page.waitForSelector(`${input('playCount')}[aria-invalid="true"]`);
    await savedValues([{ rankedDate: '2019-03-05' }, null]);
    await type('rankedDate', '');
    await savedValues([null, null]);
  });

  it('read Mixed on two cards that differ, and one edit and one undo reach both', async () => {
    await select(first.id);
    await pickStatus('graveyard');
    await savedValues([{ status: 'graveyard' }, null]);
    await page.locator(`.tl-clip[data-clip="${second.id}"]`).click({ modifiers: ['Control'] });
    await waitForInspector(page, [first.id, second.id]);
    expect(await page.locator(`${STATUS} .select__btn`).textContent()).toContain('Mixed');
    await pickStatus('ranked');
    await savedValues([{ status: 'ranked' }, { status: 'ranked' }]);
    await page.keyboard.press('Control+KeyZ');
    await savedValues([{ status: 'graveyard' }, null]);
  });
});
