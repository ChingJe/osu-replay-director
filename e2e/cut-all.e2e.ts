// End-to-end check of cutting every track and of linking many clips: the razor with Shift draws one
// line across the unlocked tracks and cuts them all with a click, Ctrl+Shift+K cuts at the playhead
// and says what it did, Split with nothing selected cuts nothing, Shift+Delete takes the time of the selected clips out of every unlocked
// track, and any number of clips linked together move together (Alt leaves the others), while a
// click selects all of them (Alt: only one, and the rest are outlined).
import { clipEnd } from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';
import type { Locator, Page } from 'playwright';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { LaunchedApp } from './launch.ts';
import { waitForPreview } from './preview-rig.ts';
import { launchWithLongMap, openStudioWith } from './preview-setup.ts';
import { saveShot } from './shots.ts';
import { dragTo, rulerBox, savedTimeline, savedWhen, xOfTime } from './timeline-parts.ts';

let launched: LaunchedApp;
let page: Page;

const lane = (id: string) => page.locator(`.tl-lane[data-lane="${id}"]`);
const clipNode = (id: string) => page.locator(`[data-clip="${id}"]`);

/** Opens the studio on a fresh project (after `change`), zoomed so that a few seconds are wide. */
async function openFresh(
  change: (timeline: EditTimeline) => void = () => undefined,
): Promise<void> {
  await openStudioWith(
    page,
    false,
    () => undefined,
    (project) => {
      // The studio keeps the project of the play between tests: nothing is left locked from one.
      for (const track of [...project.timeline.video, ...project.timeline.audio]) {
        track.locked = false;
      }
      change(project.timeline);
    },
  );
  await page.waitForSelector('.tl-clip');
  for (let i = 0; i < 3; i += 1) await page.click('[data-studio="zoom-in"]');
}

/** The ids of the clips drawn as selected, sorted. */
async function selectedClips(): Promise<string[]> {
  const ids = await page
    .locator('.tl-clip[aria-selected="true"]')
    .evaluateAll((nodes) => nodes.map((node) => (node as HTMLElement).dataset.clip!));
  return ids.sort();
}

async function focusTimeline(): Promise<void> {
  await page.locator('[data-studio="timeline"]').focus();
}

/** The clips of a time line, each with its track and end. */
function clipsOf(timeline: EditTimeline) {
  return [...timeline.video, ...timeline.audio].flatMap((track) =>
    track.clips.map((clip) => ({
      id: clip.id,
      track: track.id,
      locked: track.locked,
      start: clip.start,
      end: clipEnd(clip, timeline.clockRate),
    })),
  );
}

/**
 * The centre of `target`, after scrolling it into view and clear of the sticky headers. The
 * timeline draws its rows again after a selection, which can take the node from under the
 * scrolling; it is asked for again then.
 */
async function centre(target: Locator, tries = 4): Promise<{ x: number; y: number }> {
  try {
    return await centreOnce(target);
  } catch (error) {
    if (tries <= 1) throw error;
    await page.waitForTimeout(250);
    return centre(target, tries - 1);
  }
}

async function centreOnce(target: Locator): Promise<{ x: number; y: number }> {
  await target.scrollIntoViewIfNeeded({ timeout: 5000 });
  let box = (await target.boundingBox())!;
  const scroller = page.locator('[data-studio="timeline-scroll"]');
  const clear = (await scroller.boundingBox())!.x + 232 + 8;
  if (box.x < clear) {
    await scroller.evaluate((node, by) => {
      node.scrollLeft -= by;
    }, clear - box.x);
    box = (await target.boundingBox())!;
  }
  return { x: box.x + Math.min(box.width / 2, 200), y: box.y + box.height / 2 };
}

beforeAll(async () => {
  ({ launched, page } = await launchWithLongMap());
  await openStudioWith(
    page,
    true,
    () => undefined,
    () => {},
  );
  await waitForPreview(page, (now) => now.ready && now.exact, 120_000);
}, 300_000);

afterEach(async () => {
  // A test that failed with a key held must not leave it held for the next one.
  for (const key of ['Shift', 'Control', 'Alt']) await page.keyboard.up(key);
});

afterAll(async () => {
  await launched?.close();
});

describe('Shift with the razor', () => {
  it('shows one line across the unlocked tracks, and none across a locked one', async () => {
    await openFresh((timeline) => {
      timeline.video.find((track) => track.id === 'cards')!.locked = true;
    });
    await focusTimeline();
    await page.keyboard.press('KeyC');
    expect(await page.getAttribute('[data-studio="timeline"]', 'data-tool')).toBe('razor');
    const over = await centre(lane('playfield').locator('.tl-clip').first());
    await page.keyboard.down('Shift');
    await page.mouse.move(over.x, over.y, { steps: 4 });
    await page.waitForSelector('.tl-cutline');
    const lines = await page
      .locator('.tl-cutline')
      .evaluateAll((nodes) =>
        nodes.map((node) => [
          (node as HTMLElement).dataset.cutline,
          (node as HTMLElement).style.left,
        ]),
      );
    const lanes = await page
      .locator('.tl-lane[data-lane-kind]')
      .evaluateAll((nodes) => nodes.map((node) => (node as HTMLElement).dataset.lane!));
    expect(lines.length).toBeGreaterThanOrEqual(3);
    // One line at one place, on every lane that is not locked.
    expect(new Set(lines.map(([, left]) => left)).size).toBe(1);
    expect(lines.map(([id]) => id).sort()).toEqual(lanes.filter((id) => id !== 'cards').sort());
    await saveShot(page, 'cutall-razor-line', { stable: ['[data-studio="timeline"]'] });
    // Without Shift the line is the razor's own, across the clip under the pointer.
    await page.keyboard.up('Shift');
    await page.waitForFunction(() => document.querySelectorAll('.tl-cutline').length === 0);
    await page.keyboard.press('KeyV');
  }, 300_000);

  it('cuts every unlocked track with a click, as one step', async () => {
    await openFresh((timeline) => {
      timeline.video.find((track) => track.id === 'cards')!.locked = true;
    });
    const before = await savedTimeline(page);
    await focusTimeline();
    await page.keyboard.press('KeyC');
    const over = await centre(lane('playfield').locator('.tl-clip').first());
    await page.keyboard.down('Shift');
    await page.mouse.click(over.x, over.y);
    await page.keyboard.up('Shift');
    const after = await savedWhen(page, (line) => clipsOf(line).length > clipsOf(before).length);
    const was = clipsOf(before);
    const now = clipsOf(after);
    // The cut is at the end of every left half that has a right half.
    const known = new Set(was.map((clip) => clip.id));
    const lefts = now.filter(
      (clip) => known.has(clip.id) && was.find((c) => c.id === clip.id)!.end !== clip.end,
    );
    expect(lefts.length).toBeGreaterThan(2);
    const at = lefts[0]!.end;
    for (const clip of lefts) expect(clip.end).toBeCloseTo(at, 6);
    // Every unlocked clip that the cut crosses was cut; no locked clip was.
    const crossing = was.filter(
      (clip) => !clip.locked && clip.start < at - 1e-6 && clip.end > at + 1e-6,
    );
    expect(now.length - was.length).toBe(crossing.length);
    expect(JSON.stringify(after.video.find((track) => track.id === 'cards'))).toBe(
      JSON.stringify(before.video.find((track) => track.id === 'cards')),
    );
    // One undo takes all of it back.
    await page.keyboard.press('Control+KeyZ');
    await savedWhen(page, (line) => clipsOf(line).length === was.length);
    await page.keyboard.press('KeyV');
  }, 300_000);
});

describe('Ctrl+Shift+K', () => {
  it('cuts every unlocked track at the playhead and says how many', async () => {
    await openFresh();
    const before = await savedTimeline(page);
    // The playhead goes to 20 s (a click on the ruler).
    const ruler = await rulerBox(page);
    await page.mouse.click(await xOfTime(page, 20_000), ruler.y + ruler.height / 2);
    await focusTimeline();
    await page.keyboard.press('Control+Shift+KeyK');
    const after = await savedWhen(page, (line) => clipsOf(line).length > clipsOf(before).length);
    const status = (await page.locator('[data-studio="status-line"]').textContent()) ?? '';
    expect(status).toMatch(/^Cut \d+ tracks? at \d+\.\d\d s/);
    const tracks = Number(/^Cut (\d+) track/.exec(status)![1]);
    const counts = (line: EditTimeline) =>
      new Map([...line.video, ...line.audio].map((track) => [track.id, track.clips.length]));
    const was = counts(before);
    const grown = [...counts(after)].filter(([id, count]) => count > was.get(id)!);
    expect(grown.length).toBe(tracks);
    await saveShot(page, 'cutall-note', { stable: ['[data-studio="timeline"]'] });
    await page.keyboard.press('Control+KeyZ');
    await savedWhen(page, (line) => clipsOf(line).length === clipsOf(before).length);
  }, 300_000);
});

describe('Split with nothing selected', () => {
  /** Puts the playhead inside the clips, makes `split`, and checks that nothing was cut. */
  async function splitsNothing(split: () => Promise<void>): Promise<void> {
    await openFresh();
    const before = await savedTimeline(page);
    const ruler = await rulerBox(page);
    await page.mouse.click(await xOfTime(page, 20_000), ruler.y + ruler.height / 2);
    await focusTimeline();
    expect(await selectedClips()).toEqual([]);
    await split();
    await page.waitForFunction(
      () =>
        document.querySelector('[data-studio="status-line"]')?.textContent ===
        'Nothing is selected',
    );
    // Nothing was cut: the saved time line has the clips it had.
    await page.waitForTimeout(1500);
    expect(clipsOf(await savedTimeline(page)).length).toBe(clipsOf(before).length);
  }

  it('cuts nothing and says so with Ctrl+K', async () => {
    await splitsNothing(() => page.keyboard.press('Control+KeyK'));
  }, 300_000);

  it('cuts nothing and says so with the Split button', async () => {
    await splitsNothing(() => page.click('.tl-tool[data-studio="split"]'));
  }, 300_000);
});

describe('Ripple delete across the tracks', () => {
  /** Selects the first card of the cards track and presses Shift+Delete. */
  async function rippleFirstCard(): Promise<{ id: string; length: number }> {
    const timeline = await savedTimeline(page);
    const card = timeline.video
      .find((track) => track.id === 'cards')!
      .clips.find((clip) => clip.kind === 'scene')!;
    const at = await centre(clipNode(card.id));
    await page.mouse.click(at.x, at.y);
    await page.waitForSelector(`[data-clip="${card.id}"][aria-selected="true"]`);
    await page.keyboard.press('Shift+Delete');
    return {
      id: card.id,
      length: clipsOf(timeline).find((clip) => clip.id === card.id)!.end - card.start,
    };
  }

  it('takes the time out of every unlocked track, tells how much, and is one step', async () => {
    await openFresh();
    const before = await savedTimeline(page);
    const { id, length } = await rippleFirstCard();
    const after = await savedWhen(page, (line) => !clipsOf(line).some((clip) => clip.id === id));
    const status = (await page.locator('[data-studio="status-line"]').textContent()) ?? '';
    expect(status).toMatch(/^Ripple delete · removed \d+\.\d\d s from \d+ tracks/);
    expect(Number(/removed (\d+\.\d\d) s/.exec(status)![1])).toBeGreaterThanOrEqual(
      length / 1000 - 0.01,
    );
    // What came after the card moved earlier by what was taken, on tracks that had no card.
    const playfield = (line: EditTimeline) =>
      clipsOf(line).find((clip) => clip.id === 'playfield-1')!.start;
    expect(playfield(after)).toBeCloseTo(playfield(before) - length, 6);
    await saveShot(page, 'cutall-ripple-note', { stable: ['[data-studio="timeline"]'] });
    await page.keyboard.press('Control+KeyZ');
    await savedWhen(page, (line) => clipsOf(line).some((clip) => clip.id === id));
    expect(playfield(await savedTimeline(page))).toBeCloseTo(playfield(before), 6);
  }, 300_000);

  it('leaves a locked track as it was', async () => {
    await openFresh((timeline) => {
      timeline.video.find((track) => track.id === 'playfield')!.locked = true;
    });
    const before = await savedTimeline(page);
    const { id } = await rippleFirstCard();
    const after = await savedWhen(page, (line) => !clipsOf(line).some((clip) => clip.id === id));
    expect(JSON.stringify(after.video.find((track) => track.id === 'playfield'))).toBe(
      JSON.stringify(before.video.find((track) => track.id === 'playfield')),
    );
    await page.keyboard.press('Control+KeyZ');
  }, 300_000);
});

describe('linking many clips', () => {
  it('links six clips with Ctrl+L, selects them together or one alone with Alt, and moves them together', async () => {
    // Tall, so that the track list shows its rows without scrolling.
    await page.setViewportSize({ width: 1600, height: 1500 });
    await openFresh();
    const timeline = await savedTimeline(page);
    // The folders of the HUD and the widgets are collapsed: open them to reach their clips.
    for (const group of timeline.groups.filter((entry) => entry.collapsed)) {
      await page.click(`[data-group-head="${group.id}"] [data-act="collapse"]`);
    }
    const linked = new Set(timeline.links.flatMap((link) => link.clips));
    // The first clip of six picture tracks that nothing is linked to (the HUD, the widgets…).
    const six = timeline.video
      .flatMap((track) => (track.clips[0]?.kind === 'element' ? [track.clips[0].id] : []))
      .filter((id) => !linked.has(id))
      .slice(0, 6);
    expect(six).toHaveLength(6);
    await page.keyboard.down('Control');
    for (const id of six) {
      const at = await centre(clipNode(id));
      await page.mouse.click(at.x, at.y);
      // Not a double press with the click before.
      await page.waitForTimeout(500);
    }
    await page.keyboard.up('Control');
    await expect.poll(selectedClips, { timeout: 10_000 }).toEqual([...six].sort());
    await focusTimeline();
    await page.keyboard.press('Control+KeyL');
    const made = await savedWhen(page, (line) =>
      line.links.some((link) => six.every((id) => link.clips.includes(id))),
    );
    expect(made.links.find((link) => link.clips.includes(six[0]!))!.clips).toEqual([...six].sort());
    // Selecting nothing, then a click on one of them selects all six; Alt+click selects it alone,
    // and the other five are outlined.
    await page.keyboard.press('Control+Shift+KeyA');
    await page.waitForFunction(
      () => document.querySelectorAll('.tl-clip[aria-selected="true"]').length === 0,
    );
    const at = await centre(clipNode(six[2]!));
    await page.mouse.click(at.x, at.y);
    await expect.poll(selectedClips, { timeout: 10_000 }).toEqual([...six].sort());
    await page.keyboard.press('Control+Shift+KeyA');
    await page.waitForTimeout(500);
    await page.keyboard.down('Alt');
    await page.mouse.click(at.x, at.y);
    await page.keyboard.up('Alt');
    await expect.poll(selectedClips, { timeout: 10_000 }).toEqual([six[2]!]);
    await expect
      .poll(() => page.locator('.tl-clip[data-follow="true"]').count(), { timeout: 10_000 })
      .toBe(5);
    await saveShot(page, 'cutall-linked-six', { stable: ['[data-studio="timeline"]'] });
    // A drag moves all six by the same time.
    const was = new Map(clipsOf(made).map((clip) => [clip.id, clip.start]));
    await page.waitForTimeout(500);
    await dragTo(page, at.x, at.y, at.x + 80);
    const moved = await savedWhen(
      page,
      (line) => clipsOf(line).find((clip) => clip.id === six[2])!.start !== was.get(six[2]!),
    );
    const delta = clipsOf(moved).find((clip) => clip.id === six[2])!.start - was.get(six[2]!)!;
    for (const id of six) {
      expect(clipsOf(moved).find((clip) => clip.id === id)!.start - was.get(id)!).toBeCloseTo(
        delta,
        6,
      );
    }
    await page.keyboard.press('Control+KeyZ');
    await savedWhen(
      page,
      (line) => clipsOf(line).find((clip) => clip.id === six[2])!.start === was.get(six[2]!),
    );
    // Alt+drag moves one of them alone.
    await page.keyboard.down('Alt');
    await dragTo(page, at.x, at.y, at.x + 80);
    await page.keyboard.up('Alt');
    const alone = await savedWhen(
      page,
      (line) => clipsOf(line).find((clip) => clip.id === six[2])!.start !== was.get(six[2]!),
    );
    expect(clipsOf(alone).find((clip) => clip.id === six[3])!.start).toBe(was.get(six[3]!));
  }, 300_000);
});
