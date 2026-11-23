// End-to-end check that the timeline keeps selection, link and group apart, on a synthetic map
// played by Auto. A click selects only the clip it is on (Ctrl or Shift adds or takes one out), and the
// inspector and the monitor act on that selection alone. A link only shows (a chain on each clip;
// its partners that a timeline action will carry are outlined in the link colour) and carries
// the partners in a drag, which Alt leaves out. A group is a folder: a click on its row selects
// every clip of its tracks and then it is an ordinary selection; the row shows as selected while
// all of them are, its block follows them while they are dragged, its tracks are marked while it
// is hovered or selected, and its lock button sets the flag of every member track.
// Screenshots go to test-results/e2e.
import { clipEnd } from '@ord/core/edit';
import type { AudioClip, EditTimeline, VideoClip } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { openAutoStudio } from './studio-elements.ts';
import { rulerBox, savedTimeline, savedWhen } from './timeline-parts.ts';
import { saveShot } from './shots.ts';

let launched: LaunchedApp;
let page: Page;

const STABLE = ['.playback-stage canvas', '[data-studio="timeline"]'];
/** The whole window, and the timeline alone (at full size, to see the marks on the clips). */
const shot = async (name: string): Promise<void> => {
  await saveShot(page, name, { stable: STABLE });
  await saveShot(page.locator('[data-studio="timeline"]'), `${name}-timeline`);
};
const head = (id: string) => page.locator(`[data-group-head="${id}"]`);
const clipNode = (id: string) => page.locator(`[data-clip="${id}"]`);
/** The transport's clock text (`m:ss.t / m:ss.t`) as the ms of its first time. */
function timeOf(text: string): number {
  const match = /(\d+):(\d\d)\.(\d+)/.exec(text);
  if (match === null) throw new Error(`Not a time: ${text}`);
  return (Number(match[1]) * 60 + Number(match[2])) * 1000 + Number(`0.${match[3]}`) * 1000;
}
const press = { position: { x: 110, y: 10 } } as const;

const groupTracks = (timeline: EditTimeline, id: string) =>
  timeline.video.filter((track) => track.group === id);
const groupClips = (timeline: EditTimeline, id: string) =>
  groupTracks(timeline, id).flatMap((track) => track.clips);

/** The ids of the clips the timeline marks as selected, sorted. */
async function selectedClips(): Promise<string[]> {
  const ids = await page
    .locator('.tl-clip[aria-selected="true"]')
    .evaluateAll((nodes) => nodes.map((node) => (node as HTMLElement).dataset.clip!));
  return ids.sort();
}

const attr = (selector: string, name: string): Promise<string | null> =>
  page.getAttribute(selector, name);

async function startOf(id: string): Promise<number> {
  const timeline = await savedTimeline(page);
  return [...timeline.video, ...timeline.audio]
    .flatMap((track) => track.clips as { id: string; start: number }[])
    .find((clip) => clip.id === id)!.start;
}

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await openAutoStudio(launched);
  // Tall, so that the track list shows most of its rows without scrolling.
  await page.setViewportSize({ width: 1600, height: 1300 });
  await page.waitForSelector('[data-group-head]');
});

afterEach(async () => {
  // A test that failed in the middle of a drag must not leave a key or the button held for the next.
  for (const key of ['Alt', 'Control', 'Shift']) await page.keyboard.up(key);
  await page.mouse.up();
});

afterAll(async () => {
  await launched?.close();
});

describe('selection', () => {
  it('selects only the clip clicked; the clip it is linked to is outlined, not selected', async () => {
    const node = clipNode('gameplay-audio-1');
    await node.scrollIntoViewIfNeeded();
    await node.click();
    await expect.poll(selectedClips).toEqual(['gameplay-audio-1']);
    // The picture is its partner: it follows a timeline action, so it is outlined, and both show the chain.
    expect(await attr('[data-clip="playfield-1"]', 'data-follow')).toBe('true');
    expect(await attr('[data-clip="playfield-1"]', 'aria-selected')).toBe('false');
    expect(await attr('[data-clip="gameplay-audio-1"]', 'data-follow')).toBe('false');
    for (const id of ['gameplay-audio-1', 'playfield-1']) {
      expect(await attr(`[data-clip="${id}"]`, 'data-linked')).toBe('true');
    }
    // A clip with no link has no chain and no outline.
    expect(await attr('[data-clip="background-gameplay"]', 'data-linked')).toBe('false');
    // The inspector shows the one clip, and the monitor has no box for the partner.
    await page.waitForFunction(
      () => document.querySelector('.studio-insp__kind')?.textContent === 'Audio clip',
    );
    await shot('select-a-linked-clip');
  });

  it('shows the picture alone on the monitor and the inspector when it is the clip clicked', async () => {
    await clipNode('playfield-1').click();
    await expect.poll(selectedClips).toEqual(['playfield-1']);
    await page.waitForFunction(
      () => document.querySelector('.studio-insp__kind')?.textContent === 'Video clip',
    );
    const boxes = await page
      .locator('[data-studio="selection"]')
      .evaluateAll((nodes) => nodes.map((node) => (node as HTMLElement).dataset.monitorClip));
    expect(boxes).toEqual(['playfield-1']);
    expect(await attr('[data-clip="gameplay-audio-1"]', 'data-follow')).toBe('true');
  });

  it('adds a clip with Ctrl+click and takes it out again; the partner stops being outlined once selected', async () => {
    await clipNode('gameplay-audio-1').click({ modifiers: ['Control'] });
    await expect.poll(selectedClips).toEqual(['gameplay-audio-1', 'playfield-1']);
    expect(await attr('[data-clip="gameplay-audio-1"]', 'data-follow')).toBe('false');
    await page.waitForFunction(
      () => document.querySelector('.studio-insp__name')?.textContent === '2 items',
    );
    await shot('select-two-clips');
    // Not a double press with the click before (two quick presses on one spot add a volume point).
    await page.waitForTimeout(600);
    await clipNode('gameplay-audio-1').click({ modifiers: ['Control'] });
    await expect.poll(selectedClips).toEqual(['playfield-1']);
    // A click on one clip of a selection of several, without a drag, leaves just that clip.
    await page.waitForTimeout(600);
    await clipNode('gameplay-audio-1').click({ modifiers: ['Control'] });
    await expect.poll(selectedClips).toEqual(['gameplay-audio-1', 'playfield-1']);
    await page.waitForTimeout(600);
    await clipNode('gameplay-audio-1').click();
    await expect.poll(selectedClips).toEqual(['gameplay-audio-1']);
  });

  it('adds a clip with Shift+click and takes it out again, as Ctrl+click does', async () => {
    await page.waitForTimeout(600);
    await clipNode('playfield-1').click({ modifiers: ['Shift'] });
    await expect.poll(selectedClips).toEqual(['gameplay-audio-1', 'playfield-1']);
    await page.waitForTimeout(600);
    await clipNode('playfield-1').click({ modifiers: ['Shift'] });
    await expect.poll(selectedClips).toEqual(['gameplay-audio-1']);
  });

  it('carries the partner in a drag and marks both as moving, which Alt does not', async () => {
    // Not a double press with the click before.
    await page.waitForTimeout(600);
    const audio = await startOf('gameplay-audio-1');
    const picture = await startOf('playfield-1');
    const box = (await clipNode('gameplay-audio-1').boundingBox())!;
    const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    await page.mouse.move(at.x + 50, at.y, { steps: 6 });
    expect(await attr('[data-clip="gameplay-audio-1"]', 'data-moving')).toBe('true');
    expect(await attr('[data-clip="playfield-1"]', 'data-moving')).toBe('true');
    await shot('select-drag-a-linked-clip');
    await page.mouse.up();
    const moved = (await startOf('gameplay-audio-1')) - audio;
    expect(moved).toBeGreaterThan(0);
    expect((await startOf('playfield-1')) - picture).toBeCloseTo(moved, 6);
    expect(await attr('[data-clip="playfield-1"]', 'data-moving')).toBe('false');
    await page.keyboard.press('Control+KeyZ');
    await expect.poll(() => startOf('gameplay-audio-1')).toBe(audio);
    // With Alt the clip moves alone, and its partner is not outlined while it does.
    // Not a double press with the drag before, on the same spot (that adds a volume point).
    await page.waitForTimeout(600);
    await page.keyboard.down('Alt');
    const again = (await clipNode('gameplay-audio-1').boundingBox())!;
    const from = { x: again.x + again.width / 2, y: again.y + again.height / 2 };
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + 50, from.y, { steps: 6 });
    expect(await attr('[data-clip="playfield-1"]', 'data-follow')).toBe('false');
    await page.mouse.up();
    await page.keyboard.up('Alt');
    expect(await startOf('gameplay-audio-1')).not.toBe(audio);
    expect(await startOf('playfield-1')).toBe(picture);
    await page.keyboard.press('Control+KeyZ');
    await page.keyboard.press('Escape');
  });
});

describe('a group row', () => {
  it('selects every clip of its tracks when clicked, collapsed; the row shows as selected', async () => {
    const timeline = await savedTimeline(page);
    const clips = groupClips(timeline, 'skin-hud');
    expect(clips.length).toBeGreaterThan(1);
    // Collapsed at first: the member tracks are not on screen.
    expect(await page.locator('[data-row="track"][data-group-of="skin-hud"]').count()).toBe(0);
    await head('skin-hud').click(press);
    await page.waitForFunction(
      (n) => document.querySelector('.studio-insp__name')?.textContent === `${n} items`,
      clips.length,
    );
    expect(await attr('[data-group-head="skin-hud"]', 'aria-selected')).toBe('true');
    expect(await attr('[data-group-span="skin-hud"]', 'aria-selected')).toBe('true');
    // The other group's row is not selected, and no panel of the group's own is shown.
    expect(await attr('[data-group-head="widgets"]', 'aria-selected')).toBe('false');
    expect(await page.locator('[data-field="group-name"]').count()).toBe(0);
  });

  it('is an ordinary selection once expanded: its clips are selected, and one left out unselects the row', async () => {
    await page.click('[data-group-head="skin-hud"] [data-act="collapse"]');
    await page.waitForSelector('[data-row="track"][data-group-of="skin-hud"]');
    const ids = groupClips(await savedTimeline(page), 'skin-hud').map((clip) => clip.id);
    await expect.poll(selectedClips).toEqual([...ids].sort());
    await shot('select-group-row');
    // Ctrl+click on a member takes it out: the row is not selected any more.
    await clipNode(ids[0]!).scrollIntoViewIfNeeded();
    await clipNode(ids[0]!).click({ modifiers: ['Control'] });
    await expect.poll(async () => (await selectedClips()).length).toBe(ids.length - 1);
    expect(await attr('[data-group-head="skin-hud"]', 'aria-selected')).toBe('false');
    // Ctrl+click on the row adds the clips left out; once all are in, it takes them out.
    await head('skin-hud').click({ ...press, modifiers: ['Control'] });
    await expect.poll(selectedClips).toEqual([...ids].sort());
    expect(await attr('[data-group-head="skin-hud"]', 'aria-selected')).toBe('true');
    await head('skin-hud').click({ ...press, modifiers: ['Control'] });
    await expect.poll(selectedClips).toEqual([]);
  });

  it('marks its tracks while the row is hovered, and not otherwise', async () => {
    await page.keyboard.press('Escape');
    await page.mouse.move(5, 5);
    await expect
      .poll(() => attr('[data-row="track"][data-group-of="skin-hud"]', 'data-group-on'))
      .toBe('false');
    await head('skin-hud').hover(press);
    await expect
      .poll(() => attr('[data-row="track"][data-group-of="skin-hud"]', 'data-group-on'))
      .toBe('true');
    expect(await attr('[data-row="group"][data-id="skin-hud"]', 'data-group-on')).toBe('true');
    // Another group's tracks are not marked.
    expect(await attr('[data-row="group"][data-id="widgets"]', 'data-group-on')).toBe('false');
    await shot('select-group-hover');
    await page.mouse.move(5, 5);
    await expect
      .poll(() => attr('[data-row="track"][data-group-of="skin-hud"]', 'data-group-on'))
      .toBe('false');
  });

  it('treats the empty part of its row as empty space: it moves the playhead and clears the selection, and is not marked', async () => {
    const time = page.locator('[data-player="time"]');
    const px = Number(await page.getAttribute('[data-px-per-ms]', 'data-px-per-ms'));
    // The skin group is expanded here, the widgets one is collapsed: both rows are checked.
    for (const group of ['skin-hud', 'widgets']) {
      // Something selected first (this scrolls), then the row's boxes are measured.
      await clipNode('gameplay-audio-1').scrollIntoViewIfNeeded();
      await clipNode('gameplay-audio-1').click();
      await expect.poll(selectedClips).toEqual(['gameplay-audio-1']);
      const lane = page.locator(`[data-lane-group="${group}"]`);
      await lane.scrollIntoViewIfNeeded();
      const laneBox = (await lane.boundingBox())!;
      const spanBox = (await lane.locator('.tl-gspan').first().boundingBox())!;
      // The bigger gap beside the block has no member clip under it.
      const left = spanBox.x - laneBox.x;
      const right = laneBox.x + laneBox.width - (spanBox.x + spanBox.width);
      expect(Math.max(left, right), `a gap in the ${group} row`).toBeGreaterThan(60);
      const x = left >= right ? laneBox.x + left / 2 : spanBox.x + spanBox.width + right / 2;
      const y = laneBox.y + laneBox.height / 2;
      // The pointer on the block: the row is marked.
      await page.mouse.move(spanBox.x + spanBox.width / 2, y);
      await expect
        .poll(() => attr(`[data-row="group"][data-id="${group}"]`, 'data-group-on'))
        .toBe('true');
      // The pointer on the empty part: not marked, and a click there is a click on empty space.
      await page.mouse.move(x, y);
      await expect
        .poll(() => attr(`[data-row="group"][data-id="${group}"]`, 'data-group-on'))
        .toBe('false');
      const ruler = await rulerBox(page);
      await page.mouse.click(x, y);
      await expect
        .poll(selectedClips, { message: `selection after a click in the ${group} row` })
        .toEqual([]);
      const at = (x - ruler.x) / px;
      await expect
        .poll(async () => Math.abs(timeOf(await time.innerText()) - at), {
          message: `the playhead at ${at}`,
        })
        .toBeLessThan(40);
      await page.mouse.move(5, 5);
    }
  });

  it('drags all its clips from the row, its block following them while they move', async () => {
    const before = await savedTimeline(page);
    const was = groupClips(before, 'skin-hud').map((clip) => clip.start);
    const span = page.locator('[data-lane-group="skin-hud"] .tl-gspan').first();
    await span.scrollIntoViewIfNeeded();
    const box = (await span.boundingBox())!;
    const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    await page.mouse.move(at.x + 70, at.y, { steps: 8 });
    // Live: the block of the row has moved with the clips and shows the dragging style.
    const during = (await page
      .locator('[data-lane-group="skin-hud"] .tl-gspan')
      .first()
      .boundingBox())!;
    expect(during.x).toBeGreaterThan(box.x + 20);
    expect(await attr('[data-group-span="skin-hud"]', 'data-moving')).toBe('true');
    await shot('select-group-row-drag');
    await page.mouse.up();
    const after = await savedWhen(
      page,
      (timeline) => groupClips(timeline, 'skin-hud')[0]!.start !== was[0],
    );
    const delta = groupClips(after, 'skin-hud')[0]!.start - was[0]!;
    expect(delta).toBeGreaterThan(0);
    for (const [index, clip] of groupClips(after, 'skin-hud').entries()) {
      expect(clip.start - was[index]!).toBeCloseTo(delta, 6);
    }
    // The clips stay selected, so the row does too.
    expect(await attr('[data-group-head="skin-hud"]', 'aria-selected')).toBe('true');
    expect(await attr('[data-group-span="skin-hud"]', 'data-moving')).toBe('false');
    await page.keyboard.press('Control+KeyZ');
  });

  it('sets the lock of every member track from the row, shows a mixed state, and undoes in one step', async () => {
    const members = groupTracks(await savedTimeline(page), 'skin-hud').map((track) => track.id);
    const lock = head('skin-hud').locator('[data-act="group-lock"]');
    await lock.click();
    await savedWhen(page, (timeline) =>
      groupTracks(timeline, 'skin-hud').every((track) => track.locked),
    );
    expect(await lock.getAttribute('aria-pressed')).toBe('true');
    // The group itself keeps no flag.
    const group = (await savedTimeline(page)).groups.find((entry) => entry.id === 'skin-hud')!;
    expect(Object.keys(group).sort()).toEqual(['collapsed', 'id', 'kind', 'name']);
    // One member unlocked on its own: the row's lock shows a mix.
    await page.click(`[data-track="${members[0]}"] [data-act="lock"]`);
    await expect.poll(() => lock.getAttribute('data-mixed')).toBe('true');
    await page.keyboard.press('Control+KeyZ');
    await page.keyboard.press('Control+KeyZ');
    await savedWhen(page, (timeline) =>
      groupTracks(timeline, 'skin-hud').every((track) => !track.locked),
    );
    expect(await lock.getAttribute('aria-pressed')).toBe('false');
  });

  it('deletes only the clips with Delete, keeping the tracks, and one undo brings them back', async () => {
    const before = await savedTimeline(page);
    await head('skin-hud').click(press);
    await page.waitForFunction(() =>
      /items$/.test(document.querySelector('.studio-insp__name')?.textContent ?? ''),
    );
    await page.keyboard.press('Delete');
    const after = await savedWhen(
      page,
      (timeline) => groupClips(timeline, 'skin-hud').length === 0,
    );
    expect(groupTracks(after, 'skin-hud')).toHaveLength(groupTracks(before, 'skin-hud').length);
    expect(after.groups).toHaveLength(before.groups.length);
    await page.keyboard.press('Control+KeyZ');
    const back = await savedWhen(
      page,
      (timeline) =>
        groupClips(timeline, 'skin-hud').length === groupClips(before, 'skin-hud').length,
    );
    expect(back.groups).toHaveLength(before.groups.length);
  });
});

/** The clip `id` of the saved time line, and its end in video ms. */
async function clipInfo(id: string): Promise<{ start: number; end: number }> {
  const timeline = await savedTimeline(page);
  const clip = [...timeline.video, ...timeline.audio]
    .flatMap((track) => track.clips as (VideoClip | AudioClip)[])
    .find((entry) => entry.id === id)!;
  return { start: clip.start, end: clipEnd(clip, timeline.clockRate) };
}

const centreOf = async (selector: string): Promise<{ x: number; y: number }> => {
  const box = (await page.locator(selector).first().boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};

describe('edits on a selection of several clips', () => {
  it('drags the whole selection, and with Alt only the clip under the pointer', async () => {
    await page.keyboard.press('Escape');
    await page.waitForTimeout(600);
    const names = ['playfield-1', 'results'];
    await clipNode('playfield-1').click();
    await page.waitForTimeout(600);
    await clipNode('results').click({ modifiers: ['Control'] });
    await expect.poll(selectedClips).toEqual([...names].sort());
    const was = await Promise.all(
      ['playfield-1', 'gameplay-audio-1', 'results'].map(
        async (id) => [id, await startOf(id)] as const,
      ),
    );
    // Without Alt the press does not narrow the selection: both clips and their partners move.
    await page.waitForTimeout(600);
    const at = await centreOf('[data-clip="playfield-1"]');
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    await page.mouse.move(at.x + 40, at.y, { steps: 6 });
    await page.mouse.up();
    const moved = await savedWhen(page, (line) => {
      const now = [...line.video, ...line.audio].flatMap(
        (t) => t.clips as { id: string; start: number }[],
      );
      return now.find((clip) => clip.id === 'playfield-1')!.start !== was[0]![1];
    });
    const startIn = (line: EditTimeline, id: string) =>
      [...line.video, ...line.audio]
        .flatMap((t) => t.clips as { id: string; start: number }[])
        .find((clip) => clip.id === id)!.start;
    const delta = startIn(moved, 'playfield-1') - was[0]![1];
    expect(delta).toBeGreaterThan(0);
    for (const [id, start] of was) expect(startIn(moved, id) - start).toBeCloseTo(delta, 6);
    await page.keyboard.press('Control+KeyZ');
    await expect.poll(() => startOf('playfield-1')).toBe(was[0]![1]);
    // With Alt only the clip pressed moves: the selection's other clip and the partners stay.
    await page.waitForTimeout(600);
    await page.keyboard.down('Alt');
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    await page.mouse.move(at.x + 40, at.y, { steps: 6 });
    await page.mouse.up();
    await page.keyboard.up('Alt');
    await expect.poll(() => startOf('playfield-1')).not.toBe(was[0]![1]);
    expect(await startOf('gameplay-audio-1')).toBe(was[1]![1]);
    expect(await startOf('results')).toBe(was[2]![1]);
    await page.keyboard.press('Control+KeyZ');
    await page.keyboard.press('Escape');
  });

  it('outlines, while an edge is trimmed, only the partners that the trim carries', async () => {
    await page.waitForTimeout(600);
    const edge = '[data-clip="playfield-1"] [data-edge="end"]';
    const trim = async (selector: string, by: number, alt: boolean): Promise<void> => {
      const at = await centreOf(selector);
      if (alt) await page.keyboard.down('Alt');
      await page.mouse.move(at.x, at.y);
      await page.mouse.down();
      await page.mouse.move(at.x - by, at.y, { steps: 6 });
      await page.mouse.up();
      if (alt) await page.keyboard.up('Alt');
    };
    const picture = await clipInfo('playfield-1');
    const sound = await clipInfo('gameplay-audio-1');
    expect(sound.end).toBeCloseTo(picture.end, 6);
    // Level with the picture: the sound follows the trim and is outlined while it goes.
    let at = await centreOf(edge);
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    await page.mouse.move(at.x - 30, at.y, { steps: 6 });
    expect(await attr('[data-clip="gameplay-audio-1"]', 'data-follow')).toBe('true');
    await page.mouse.up();
    await expect.poll(async () => (await clipInfo('gameplay-audio-1')).end).toBeLessThan(sound.end);
    await page.keyboard.press('Control+KeyZ');
    await expect.poll(async () => (await clipInfo('playfield-1')).end).toBeCloseTo(picture.end, 6);
    // The picture trimmed alone with Alt is no longer level with its sound: a further trim of the
    // picture leaves the sound, and does not outline it.
    await page.waitForTimeout(600);
    await trim(edge, 30, true);
    await expect.poll(async () => (await clipInfo('playfield-1')).end).toBeLessThan(picture.end);
    const shorter = (await clipInfo('playfield-1')).end;
    expect((await clipInfo('gameplay-audio-1')).end).toBeCloseTo(sound.end, 6);
    await page.waitForTimeout(600);
    at = await centreOf(edge);
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    await page.mouse.move(at.x - 30, at.y, { steps: 6 });
    expect(await attr('[data-clip="gameplay-audio-1"]', 'data-follow')).toBe('false');
    await page.mouse.up();
    await expect.poll(async () => (await clipInfo('playfield-1')).end).toBeLessThan(shorter);
    expect((await clipInfo('gameplay-audio-1')).end).toBeCloseTo(sound.end, 6);
    await page.keyboard.press('Control+KeyZ');
    await page.keyboard.press('Control+KeyZ');
    await expect.poll(async () => (await clipInfo('playfield-1')).end).toBeCloseTo(picture.end, 6);
    await page.keyboard.press('Escape');
  });
});

describe('a group with a locked member track', () => {
  it('selects the clips of the other tracks, and a drag moves them while the locked ones stay', async () => {
    await page.keyboard.press('Escape');
    const before = await savedTimeline(page);
    const members = groupTracks(before, 'skin-hud');
    if ((await page.locator('[data-row="track"][data-group-of="skin-hud"]').count()) === 0) {
      await page.click('[data-group-head="skin-hud"] [data-act="collapse"]');
    }
    await page.waitForSelector('[data-row="track"][data-group-of="skin-hud"]');
    const lockedTrack = members[0]!;
    await page.click(`[data-track="${lockedTrack.id}"] [data-act="lock"]`);
    await savedWhen(page, (line) => line.video.find((t) => t.id === lockedTrack.id)!.locked);
    await head('skin-hud').click(press);
    const open = members.slice(1).flatMap((track) => track.clips.map((clip) => clip.id));
    await expect.poll(selectedClips).toEqual([...open].sort());
    // The row is selected when all of what can be selected is; the locked clip is left alone.
    expect(await attr('[data-group-head="skin-hud"]', 'aria-selected')).toBe('true');
    expect(await attr(`[data-clip="${lockedTrack.clips[0]!.id}"]`, 'aria-selected')).toBe('false');
    await page.waitForTimeout(600);
    await shot('select-group-locked-member');
    const span = page.locator('[data-lane-group="skin-hud"] .tl-gspan').first();
    const box = (await span.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 50, box.y + box.height / 2, { steps: 6 });
    await page.mouse.up();
    const after = await savedWhen(page, (line) =>
      groupClips(line, 'skin-hud').some(
        (clip, i) => clip.start !== groupClips(before, 'skin-hud')[i]!.start,
      ),
    );
    const startOfIn = (line: EditTimeline, id: string) =>
      groupClips(line, 'skin-hud').find((clip) => clip.id === id)!.start;
    expect(startOfIn(after, lockedTrack.clips[0]!.id)).toBe(lockedTrack.clips[0]!.start);
    for (const id of open) expect(startOfIn(after, id)).toBeGreaterThan(startOfIn(before, id));
    await page.keyboard.press('Control+KeyZ');
    await page.click(`[data-track="${lockedTrack.id}"] [data-act="lock"]`);
    await savedWhen(page, (line) => !line.video.find((t) => t.id === lockedTrack.id)!.locked);
  });
});

describe('the chain of a linked clip', () => {
  /** The left and right edges of the chain, the kind tag and the name of the clip `id`. */
  const parts = (id: string) =>
    page.evaluate((clip) => {
      const label = document.querySelector(`[data-clip="${clip}"] .tl-clip__label`)!;
      const edges = ['svg', '.tl-clip__tag', '.tl-clip__name'].map((selector) => {
        const box = label.querySelector(selector)!.getBoundingClientRect();
        return { left: box.left, right: box.right };
      });
      return edges;
    }, id);

  it('sits before the kind tag and the name, side by side, at every width', async () => {
    await page.keyboard.press('Escape');
    const ids = ['playfield-1', 'gameplay-audio-1', 'results', 'song-results'];
    for (const zoom of ['in', 'out', 'out', 'out']) {
      await page.click(`[data-studio="zoom-${zoom}"]`);
      await page.waitForTimeout(300);
      for (const id of ids) {
        if ((await page.locator(`[data-clip="${id}"] svg.icon`).count()) === 0) continue;
        const [chain, tag, name] = await parts(id);
        expect(tag!.left - chain!.right, `${id} gap chain to tag`).toBeGreaterThanOrEqual(4);
        expect(name!.left - tag!.right, `${id} gap tag to name`).toBeGreaterThanOrEqual(4);
      }
    }
    await clipNode('gameplay-audio-1').scrollIntoViewIfNeeded();
    await saveShot(page.locator('[data-studio="timeline"]'), 'select-chain-layout-timeline');
    await page.click('[data-studio="zoom-in"]');
    await page.waitForTimeout(300);
    for (const id of ['playfield-1', 'gameplay-audio-1']) {
      await saveShot(clipNode(id), `select-chain-${id}`);
    }
  });
});
