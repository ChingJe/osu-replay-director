// A results card that counts on with the play, in the running studio: its rows in the inspector,
// that it is in step with the play after Match and End here, that each card and element has its own
// start, and that past the end of the play it is drawn as the card of the result, pixel for pixel.
// The tests share one launch and go on from the state the one before left.
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { clipEnd } from '@ord/core/edit';
import type { AnyClip, EditTimeline, ElementClip, SceneClip, TimelineEdit } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { scenePackFile } from '../test-support/scene-pack.ts';
import { answerImportDialog } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { settledBox, waitForStableLayout } from './layout.ts';
import { FRAME_MS, onFrameGrid, playStart, previewHash, waitForPreview } from './preview-rig.ts';
import { launchWithLongMap, openStudioWith } from './preview-setup.ts';
import { saveShot } from './shots.ts';
import { clickClip } from './studio-elements.ts';
import { chooseStyleMenuItem } from './style-menu.ts';
import { rulerBox, savedTimeline, savedWhen, xOfTime } from './timeline-parts.ts';

let launched: LaunchedApp;
let page: Page;

const START = '[data-studio="inspector"] [data-field="replay-start"]';
const MATCH = '[data-studio="inspector"] [data-studio="match-play"]';
const END = '.studio-tl__tools [data-studio="end-here"]';

const clipsOf = (timeline: EditTimeline): AnyClip[] =>
  timeline.video.flatMap((track): AnyClip[] => [...track.clips]);
const cardsOf = (timeline: EditTimeline): SceneClip[] =>
  clipsOf(timeline)
    .filter((clip): clip is SceneClip => clip.kind === 'scene' && clip.scene === 'results')
    .sort((a, b) => a.start - b.start);
const cardOf = (timeline: EditTimeline): SceneClip => cardsOf(timeline)[0]!;
const scoreOf = (timeline: EditTimeline): ElementClip =>
  clipsOf(timeline).find(
    (clip): clip is ElementClip => clip.kind === 'element' && clip.type === 'score',
  )!;

async function edit(...edits: TimelineEdit[]): Promise<void> {
  const refused = await page.evaluate(
    (all) => all.map((one) => window.__ordTestEdit!(one)).filter((reason) => reason !== null),
    edits,
  );
  expect(refused).toEqual([]);
}

/** What the preview draws at video time `ms` once it has taken up the edits made. */
async function pictureAt(ms: number): Promise<string> {
  await savedTimeline(page);
  await previewHash(page, ms + 7 * FRAME_MS);
  return previewHash(page, ms);
}

async function goTo(ms: number): Promise<void> {
  const ruler = await rulerBox(page);
  await page.mouse.click(await xOfTime(page, ms), ruler.y + ruler.height / 2);
  await waitForPreview(page, (now) => now.ready && now.exact, 120_000);
}

/**
 * How many pixels of a time over ten minutes the field cuts off, how far the row's controls go
 * past the Source list above them, and how far the button is from the field's left edge.
 */
async function startRowFit(): Promise<{ cut: number; past: number; indent: number }> {
  const inspector = page.locator('[data-studio="inspector"]');
  await waitForStableLayout(page, [START, MATCH]);
  const [select, field, match] = await Promise.all([
    settledBox(inspector.locator('[data-select="clip-source"] .select__btn')),
    settledBox(inspector.locator('.studio-replay-start > .input')),
    settledBox(page.locator(MATCH)),
  ]);
  const cut = await page.locator(START).evaluate((input: HTMLInputElement) => {
    const { value } = input;
    input.value = '12:34.56';
    const over = input.scrollWidth - input.clientWidth;
    input.value = value;
    return over;
  });
  const right = select.x + select.width;
  // A row of whole pixels: less than half of one is the rounding of the panel's width.
  const past = Math.max(field.x + field.width, match.x + match.width) - right;
  return {
    cut: Math.max(0, cut),
    past: Math.max(0, Math.round(past)),
    indent: Math.round(match.x - field.x),
  };
}

async function chooseSource(source: 'replay' | 'result'): Promise<void> {
  await page.click('[data-select="clip-source"] .select__btn');
  await page.click(`[data-select="clip-source"] [data-value="${source}"]`);
}

beforeAll(async () => {
  ({ launched, page } = await launchWithLongMap());
  await openStudioWith(
    page,
    true,
    () => undefined,
    () => {},
  );
  await page.waitForSelector('.tl-clip');
  await waitForPreview(page, (now) => now.ready && now.exact, 120_000);
}, 300_000);

afterAll(async () => {
  await launched?.close();
});

describe('a results card that reads the replay', () => {
  it('is what a new card starts with, and is drawn as the result once the play is over', async () => {
    const made = await savedTimeline(page);
    const card = cardOf(made);
    expect(card.replay!.inPoint).toBeCloseTo(made.playExtent.end, 3);
    const at = onFrameGrid(card.start + card.duration / 2);
    await clickClip(page, card.id);
    expect(await page.textContent('[data-select="clip-source"] .select__btn')).toContain('Replay');
    expect(await page.locator(START).count()).toBe(1);
    const replayed = await pictureAt(at);
    await chooseSource('result');
    await savedWhen(page, (t) => cardOf(t).replay === undefined);
    expect(await page.locator(START).count()).toBe(0);
    expect(await pictureAt(at)).toBe(replayed);
    await chooseSource('replay');
    const after = await savedWhen(page, (t) => cardOf(t).replay !== undefined);
    expect(cardOf(after).replay!.inPoint).toBeCloseTo(after.playExtent.end, 3);
  }, 120_000);

  it('starts at the moment under the playhead after End here, wherever it was dragged', async () => {
    const before = await savedTimeline(page);
    await edit({
      op: 'setReplay',
      clips: [cardOf(before).id],
      patch: { startsAt: before.playExtent.start + 2000 },
    });
    const at = playStart(before) + 10_000;
    await goTo(at);
    await page.click(END);
    const after = await savedWhen(page, (t) => cardOf(t).start < cardOf(before).start - 1000);
    const card = cardOf(after);
    // The play of this map runs from the start of the play's one clip at the normal rate.
    const play = clipsOf(after).find((clip) => clip.kind === 'playfield')!;
    expect(play.kind === 'playfield' && play.inPoint + (card.start - play.start)).toBeCloseTo(
      card.replay!.inPoint,
      3,
    );
    await clickClip(page, card.id);
    await page.waitForSelector(`${MATCH}[aria-disabled="true"]`);
    await saveShot(page, 'results-source-replay');
    expect(await startRowFit()).toEqual({ cut: 0, past: 0, indent: 0 });
    // Half way through the play the card does not tell the result.
    const middle = onFrameGrid(card.start + card.duration / 2);
    const live = await pictureAt(middle);
    await edit({ op: 'setReplay', clips: [card.id], patch: { source: 'result' } });
    expect(await pictureAt(middle)).not.toBe(live);
    await edit({ op: 'setReplay', clips: [card.id], patch: { source: 'replay' } });
    expect(await pictureAt(middle)).toBe(live);
  }, 180_000);

  it('starts where it is typed or stepped to with the arrow keys, and Match brings it back', async () => {
    const inStep = cardOf(await savedTimeline(page)).replay!.inPoint;
    await clickClip(page, cardOf(await savedTimeline(page)).id);
    await page.fill(START, '0:03.5');
    await page.press(START, 'Enter');
    await savedWhen(page, (t) => cardOf(t).replay!.inPoint === 3500);
    await page.waitForFunction(() =>
      /Shows 0:03\.5 – .* of the replay, .* behind the play under it/.test(
        document.querySelector('[data-studio="inspector"]')?.textContent ?? '',
      ),
    );
    await page.focus(START);
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('Shift+ArrowUp');
    await savedWhen(
      page,
      (t) => Math.abs(cardOf(t).replay!.inPoint - (3500 + 11 * FRAME_MS)) < 0.01,
    );
    await page.locator('[data-studio="timeline"]').focus();
    await page.keyboard.press('Control+z');
    await savedWhen(page, (t) => cardOf(t).replay!.inPoint === 3500);
    await page.click(MATCH);
    await savedWhen(page, (t) => Math.abs(cardOf(t).replay!.inPoint - inStep) < 0.01);
    await page.waitForSelector(`${MATCH}[aria-disabled="true"]`);
  }, 120_000);

  it('has a start of its own: another card and a HUD element keep theirs, and their picture', async () => {
    const { id, start, duration } = cardOf(await savedTimeline(page));
    await edit({ op: 'split', at: onFrameGrid(start + duration / 2), clips: [id], alone: false });
    const [first, second] = cardsOf(await savedWhen(page, (t) => cardsOf(t).length === 2));
    const score = scoreOf(await savedTimeline(page));
    const inSecond = onFrameGrid(second!.start + 1000);
    const shown = await pictureAt(inSecond);
    await edit({ op: 'setReplay', clips: [first!.id], patch: { startsAt: 4000 } });
    const after = await savedTimeline(page);
    expect(cardsOf(after)[1]).toEqual(second);
    expect(scoreOf(after)).toEqual(score);
    expect(await pictureAt(inSecond)).toBe(shown);
    await edit({ op: 'setReplay', clips: [second!.id], patch: { startsAt: 4000 } });
    expect(await pictureAt(inSecond)).not.toBe(shown);
  }, 180_000);
});

describe('a HUD element dragged out of step', () => {
  it('shows what it showed before at the same frame after Match the play', async () => {
    const { id } = scoreOf(await savedTimeline(page));
    const at = onFrameGrid(playStart(await savedTimeline(page)) + 6000);
    const start = scoreOf(await savedTimeline(page)).start;
    await edit({ op: 'trim', clips: [id], edge: 'start', to: start + 3000, alone: true });
    const inStep = await pictureAt(at);
    await edit({ op: 'move', clips: [id], delta: -120 * FRAME_MS, alone: true });
    expect(await pictureAt(at)).not.toBe(inStep);
    await clickClip(page, id);
    expect(await startRowFit()).toEqual({ cut: 0, past: 0, indent: 0 });
    await page.click(MATCH);
    await page.waitForSelector(`${MATCH}[aria-disabled="true"]`);
    expect(await pictureAt(at)).toBe(inStep);
  }, 180_000);
});

describe('a style made before the tag', () => {
  it('counts on with the replay like the others, and has no switch for the tag', async () => {
    const [first] = cardsOf(await savedTimeline(page));
    const before = first!.styleId;
    await clickClip(page, first!.id);
    const file = path.join(launched.tempDir, 'old.ordstyle');
    await writeFile(file, scenePackFile('results', { name: 'old', score: true }));
    await answerImportDialog(launched.app, [file]);
    await chooseStyleMenuItem(page, 'import-style-pack');
    await page.waitForSelector('dialog[data-dialog="style-pack-install"][open]');
    await page.click('dialog[data-dialog="style-pack-install"] [data-action="confirm"]');
    await savedWhen(page, (t) => cardOf(t).styleId === 'example:results.old');
    const at = onFrameGrid(first!.start + first!.duration / 2);
    await edit({ op: 'setReplay', clips: [first!.id], patch: { startsAt: 'match' } });
    const live = await pictureAt(at);
    await edit({ op: 'setReplay', clips: [first!.id], patch: { source: 'result' } });
    expect(await pictureAt(at)).not.toBe(live);
    expect(await page.locator('[data-select="clip-source"]').count()).toBe(1);
    expect(await page.locator('[data-switch="final-tag"]').count()).toBe(0);
    await edit({ op: 'setLook', clips: [first!.id], styleId: before });
    await page.waitForSelector('[data-studio="inspector"] [data-switch="final-tag"]');
  }, 180_000);
});

describe('the tag of the final result', () => {
  it('is drawn on a card that starts before the play is over, by its switch, on that card alone', async () => {
    const [first, second] = cardsOf(await savedTimeline(page));
    await edit({
      op: 'setReplay',
      clips: [first!.id, second!.id],
      patch: { source: 'result' },
    });
    // Before the cut both cards settle: the picture is taken where the first has come in.
    const at = onFrameGrid(clipEnd(first!, 1) - 200);
    const inSecond = onFrameGrid(second!.start + 500);
    const [plain, other] = [await pictureAt(at), await pictureAt(inSecond)];
    const shown = (cards: readonly SceneClip[]) => cards.map((card) => card.finalTag === true);
    const before = shown(cardsOf(await savedTimeline(page)));
    await clickClip(page, first!.id);
    await page.click('[data-studio="inspector"] [data-switch="final-tag"]');
    const after = await savedWhen(page, (t) => cardOf(t).finalTag !== first!.finalTag);
    expect(shown(cardsOf(after))).toEqual([!before[0], before[1]]);
    await saveShot(page, 'results-source-final-tag');
    expect(await pictureAt(at)).not.toBe(plain);
    expect(await pictureAt(inSecond)).toBe(other);
  }, 180_000);
});
