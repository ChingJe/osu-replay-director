// End-to-end check of dragging files from the desktop into the studio, with real media (the local
// data folder's samples) and the user's ffmpeg: what the window shows while files are dragged over
// the timeline, the monitor, the Media tab and the rest of it (a label and a mark each, and a
// refusal while the import panel is open), a single ready file that is placed at once, several files
// that go through the import panel and are laid in a row in one step, pictures that become
// elements on the monitor, a file that has to be converted that holds its place on the track until
// it is ready (or is taken away when the import is cancelled), and files that belong in the
// Library, which get a card instead. The drag is a run of `DragEvent`s with real files, as the
// system's drag gives them. Screenshots go to test-results/e2e.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { AssetInfo } from '@ord/core';
import { playfieldClipsOf } from '@ord/core/edit';
import type { EditTimeline, ElementClip, MediaAudioClip } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, afterEach, beforeAll, expect, it } from 'vitest';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import { solidPng } from '../test-support/images.ts';
import { LOCAL_DIR, LOCAL_FILES, describeWithLocalData } from '../test-support/local-data.ts';
import { centreOf, dragAway, dragOver, dropTip, letGo, pickUpFiles } from './drop-files.ts';
import { invoke, launchApp } from './launch.ts';
import { settledBox, waitForStableLayout } from './layout.ts';
import type { LaunchedApp } from './launch.ts';
import { PANEL, closeOpenDialogs, confirmImportPanel, openImportPanel } from './media-panel.ts';
import { savedProject } from './saved.ts';
import { saveShot } from './shots.ts';
import { openAutoStudio, savedElementClips } from './studio-elements.ts';
import { savedTimeline, savedWhen, xOfTime } from './timeline-parts.ts';
import { quietFor, untilValue } from './timing.ts';

let launched: LaunchedApp;
let page: Page;

/** A small file with a picture and a sound that has to be converted (ProRes), and the name of its converted copy. */
const SMALL_CONVERTED = 'prores-pcm.mov';
const SMALL_CONVERTED_NAME = 'prores-pcm.mp4';
const sample = (name: string): string => path.join(LOCAL_DIR, 'media-samples', name);
/** A screenshot; `settle` waits a moment first (not for what is on screen only while a job runs). */
const shot = async (name: string, settle = true): Promise<unknown> => {
  if (settle) await waitForStableLayout(page, ['body']);
  return saveShot(page, `desktop-drop-${name}`);
};

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await openAutoStudio(launched);
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.click('[data-tab="media"]');
}, 120_000);

// A test that failed must not leave a dialog or the files of a drag over the page.
afterEach(async () => {
  if (!page) return;
  await dragAway(page).catch(() => undefined);
  await closeOpenDialogs(page);
  // A test that failed must not leave an import running for the next one to cancel instead of its own.
  for (const button of await page.locator('[data-media-cancel]').all()) {
    await button.click().catch(() => undefined);
  }
});

afterAll(async () => {
  await launched?.close();
});

/** The top video track's lane: where a drop on the timeline is aimed. */
const TOP_LANE = '.tl-lane[data-lane-kind="video"]';

/** The point of the timeline at video time `ms` on the top video lane. */
async function onTimeline(ms: number): Promise<{ x: number; y: number }> {
  // The lane may be drawn again between looking for it and measuring it.
  const lane = await untilValue(
    () => centreOf(page, TOP_LANE).catch(() => null),
    (found) => found !== null,
    { timeoutMs: 10_000 },
  );
  if (lane === null) throw new Error('No video lane');
  return { x: await xOfTime(page, ms), y: lane.y };
}

/** The names of the files in the project's media list. */
async function projectMedia(): Promise<string[]> {
  return ((await savedProject(page)).project.media as { name: string }[]).map(
    (asset) => asset.name,
  );
}

/** The clips of `timeline` that are not in `before`. */
function newClips(before: EditTimeline, after: EditTimeline) {
  const had = new Set([...before.video, ...before.audio].flatMap((t) => t.clips.map((c) => c.id)));
  return [...after.video, ...after.audio].flatMap((track) =>
    track.clips.filter((clip) => !had.has(clip.id)).map((clip) => ({ clip, track })),
  );
}

/** The file as the library lists it, once its import has finished. */
async function asset(name: string): Promise<AssetInfo> {
  const found = await untilValue(
    async () => (await invoke(page, 'assets.list', {})).find((entry) => entry.name === name),
    (entry) => entry !== undefined,
    { timeoutMs: 120_000 },
  );
  return found!;
}

/** Drags the files at `paths` over `point` and lets them go. */
async function drop(paths: string[], point: { x: number; y: number }): Promise<void> {
  await pickUpFiles(page, paths);
  await dragOver(page, point);
  await letGo(page, point);
}

/** Clicks the Undo of the notice of a placing. */
async function undoNotice(): Promise<void> {
  await page.click('[data-toast-action="undo"]');
}

describeWithLocalData('files dragged into the studio', [LOCAL_FILES.mediaSampleManifest], () => {
  it('says where files would go over each place, with a mark on it', async () => {
    await pickUpFiles(page, [sample('aac-48k.mp4')]);
    // The timeline: the label says the track and time, a line shows the time and a block the track.
    const at = await onTimeline(6000);
    expect(await dragOver(page, at)).toBe(true);
    // The top track may be busy at that time: the label then says so and where the files go instead.
    expect(await dropTip(page)).toMatch(
      /^(.+ → )?Place on (V\d+|a new track .+) at 0:0[56]\.\d\d$/,
    );
    expect(await page.locator('[data-studio="drop-line"]').count()).toBe(1);
    expect(await page.locator('[data-studio="drop-block"]').count()).toBe(1);
    expect(await page.locator('[data-drop-target="timeline"]').count()).toBe(1);
    await shot('marks-timeline');
    // The monitor: a box of the picture's proportions at the pointer.
    const monitor = await centreOf(page, '[data-studio="monitor"]');
    expect(await dragOver(page, monitor)).toBe(true);
    expect(await dropTip(page)).toBe('Add as element here');
    expect(await page.locator('[data-studio="drop-box"]:not([hidden])').count()).toBe(1);
    expect(await page.locator('[data-studio="drop-line"]').count()).toBe(0);
    await shot('marks-monitor');
    // The Media tab and anywhere else only import.
    expect(await dragOver(page, await centreOf(page, '[data-studio="library"]'))).toBe(true);
    expect(await dropTip(page)).toBe('Import to Media');
    await shot('marks-media');
    expect(await dragOver(page, await centreOf(page, '[data-studio="inspector"]'))).toBe(true);
    expect(await dropTip(page)).toBe('Import · the file is checked first');
    expect(await page.locator('[data-drop-target="window"]').count()).toBe(1);
    // Leaving the window takes every mark away.
    await dragAway(page);
    expect(await dropTip(page)).toBeNull();
    expect(await page.locator('[data-drop-target]').count()).toBe(0);
  }, 60_000);

  it('says a sound cannot be shown on the monitor, and counts several files', async () => {
    await pickUpFiles(page, [sample('mono.m4a')]);
    await dragOver(page, await centreOf(page, '[data-studio="monitor"]'));
    expect(await dropTip(page)).toBe('Sound cannot be shown on screen · Import to Media');
    expect(await page.locator('[data-studio="drop-box"]:not([hidden])').count()).toBe(0);
    await shot('marks-sound-on-monitor');
    await pickUpFiles(page, [sample('aac-44k.mp4'), sample('rotated.mkv')]);
    await dragOver(page, await onTimeline(10_000));
    expect(await dropTip(page)).toMatch(
      /^(.+ → )?Place 2 files in a row on .+ from 0:(09|10)\.\d\d$/,
    );
    await dragOver(page, await centreOf(page, '[data-studio="library"]'));
    expect(await dropTip(page)).toBe('Import 2 files to Media');
  }, 60_000);

  it('does not accept files while the import panel is open', async () => {
    await openImportPanel(launched, [sample('aac-44k.mp4')]);
    await pickUpFiles(page, [sample('rotated.mkv')]);
    const over = await onTimeline(5000);
    await dragOver(page, over);
    expect(await dropTip(page)).toBe('Finish the open import first');
    expect(await page.locator('[data-studio="drop-line"]').count()).toBe(0);
    expect(await page.locator('[data-drop-target]').count()).toBe(0);
    // Letting go changes nothing: the panel stays the only one.
    const before = await savedTimeline(page);
    await letGo(page, over);
    // A quiet time: nothing may be added.
    await quietFor(500);
    expect(await page.locator('dialog[open]').count()).toBe(1);
    expect(newClips(before, await savedTimeline(page))).toHaveLength(0);
    await closeOpenDialogs(page);
  }, 60_000);

  it('places one ready file at once, at the time dropped, linked to its sound, and Undo takes it back', async () => {
    const before = await savedTimeline(page);
    await drop([sample('aac-48k.mp4')], await onTimeline(6000));
    const after = await savedWhen(page, (t) => newClips(before, t).length >= 2);
    // No panel: the file was ready.
    expect(await page.locator(PANEL).count()).toBe(0);
    const [picture, ...sounds] = newClips(before, after);
    expect(picture!.clip.kind).toBe('element');
    expect(Math.abs(picture!.clip.start - 6000)).toBeLessThan(40);
    expect(sounds.map(({ clip }) => clip.kind)).toEqual(['media']);
    const link = after.links.find((candidate) => candidate.clips.includes(picture!.clip.id));
    expect(link?.clips.sort()).toEqual([picture!.clip.id, sounds[0]!.clip.id].sort());
    expect(await projectMedia()).toContain('aac-48k.mp4');
    const notice = await page.waitForSelector('.toast .msg:has-text("Placed")');
    expect(await notice.textContent()).toContain('linked');
    await shot('placed-one');
    await undoNotice();
    await savedWhen(page, (t) => newClips(before, t).length === 0);
    expect(await projectMedia()).not.toContain('aac-48k.mp4');
  }, 120_000);

  it('offers Copy into library for a linked file: the clips stay and the library holds a copy', async () => {
    const before = await savedTimeline(page);
    await drop([sample('aac-44k.mp4')], await onTimeline(25_000));
    await savedWhen(page, (t) => newClips(before, t).length >= 2);
    await page.waitForSelector('.toast .msg:has-text("linked")');
    await page.click('[data-toast-action="copy into library"]');
    await page.waitForSelector('.toast .msg:has-text("was copied into the library")', {
      timeout: 60_000,
    });
    expect(newClips(before, await savedTimeline(page)).length).toBeGreaterThanOrEqual(2);
    await page.waitForSelector('[data-media] [data-mark="copied"]');
  }, 120_000);

  it('opens the import panel for a single ready file when the setting asks to be asked', async () => {
    const toggle = async (): Promise<void> => {
      await page.click('#player-settings-button');
      await page.waitForSelector('.settings');
      await page.click('[data-category="media"]');
      await page.waitForSelector('.settings__page[data-category="media"]');
      await page.click('[data-switch="media-ask-on-drop"]');
      await page.click('[data-settings="close"]');
      await page.waitForSelector('.settings', { state: 'detached' });
    };
    await toggle();
    try {
      const before = await savedTimeline(page);
      await drop([sample('aac-48k.mp4')], await onTimeline(50_000));
      await page.waitForSelector(PANEL);
      expect(newClips(before, await savedTimeline(page))).toHaveLength(0);
      await closeOpenDialogs(page);
    } finally {
      await toggle();
    }
  }, 120_000);

  /** Picks up the Media row or Elements item `source` and holds it over `point`, as the page's own drag does. */
  async function holdDrag(source: string, point: { x: number; y: number }): Promise<void> {
    const box = await settledBox(page.locator(source).first());
    const from = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + 8, from.y + 8, { steps: 4 });
    await page.mouse.move(point.x, point.y, { steps: 8 });
    await page.mouse.move(point.x + 1, point.y, { steps: 2 });
  }

  /** The ghost blocks drawn on the timeline now: the lane, whether it stands for a new track, and where they are. */
  async function ghostBlocks() {
    return page.$$eval('[data-studio="drop-block"]', (nodes) =>
      nodes.map((node) => {
        const box = node.getBoundingClientRect();
        return {
          lane: node.parentElement?.getAttribute('data-lane') ?? null,
          isNew: node.getAttribute('data-new') === 'true',
          x: box.x,
          width: box.width,
        };
      }),
    );
  }

  /** Checks that the ghost blocks are the clips `added` made: the same lane, start and length. */
  async function expectGhostIs(
    ghost: Awaited<ReturnType<typeof ghostBlocks>>,
    before: EditTimeline,
    added: ReturnType<typeof newClips>,
  ): Promise<void> {
    const had = new Set([...before.video, ...before.audio].map((track) => track.id));
    const pxPerMs = Number(await page.getAttribute('[data-px-per-ms]', 'data-px-per-ms'));
    const origin = await xOfTime(page, 0);
    // A lane scrolled out of the timeline's view is not drawn, so it has no ghost either.
    const drawn = new Set(
      await page.$$eval('[data-lane]', (nodes) => nodes.map((n) => n.getAttribute('data-lane'))),
    );
    const onOld = added.filter(({ track }) => had.has(track.id) && drawn.has(track.id));
    const onNew = added.filter(({ track }) => !had.has(track.id)).length;
    expect(ghost.filter((block) => !block.isNew)).toHaveLength(onOld.length);
    // Clips on tracks that did not exist yet are drawn once, as a block labelled "new track".
    expect(ghost.filter((block) => block.isNew)).toHaveLength(onNew > 0 ? 1 : 0);
    for (const { clip, track } of onOld) {
      const block = ghost.find(
        (entry) =>
          entry.lane === track.id && Math.abs(entry.x - (origin + clip.start * pxPerMs)) < 3,
      );
      expect(block, `ghost of ${clip.id} on ${track.id}`).toBeDefined();
      const duration = (clip as { duration?: number }).duration ?? 0;
      expect(Math.abs(block!.width - Math.max(8, duration * pxPerMs))).toBeLessThan(3);
    }
  }

  it('draws the ghost of a dragged Media row as the clips the drop makes, also over a busy track', async () => {
    // The files are in the library already (a drop on the Media tab only imports them).
    await drop([sample('aac-48k.mp4')], await centreOf(page, '[data-studio="library"]'));
    await asset('aac-48k.mp4');
    const row = '[data-media]:has-text("aac-48k.mp4")';
    await page.waitForSelector(row);
    for (const busy of [false, true]) {
      const before = await savedTimeline(page);
      const at = await onTimeline(12_000);
      await holdDrag(row, at);
      expect(await dropTip(page)).toMatch(/Place on (V\d+|a new track .+) at 0:1[12]\.\d\d$/);
      const ghost = await ghostBlocks();
      expect(ghost.length).toBeGreaterThanOrEqual(1);
      await shot(busy ? 'ghost-busy' : 'ghost-free');
      await page.mouse.up();
      const after = await savedWhen(page, (t) => newClips(before, t).length >= 2);
      await expectGhostIs(ghost, before, newClips(before, after));
      // The second round is over the clip the first one made: its track is busy there.
      if (busy) expect(await dropTip(page)).toBeNull();
    }
  }, 180_000);

  it('takes a Media row and an Elements item on the monitor, and refuses a sound there', async () => {
    const monitor = await centreOf(page, '[data-studio="monitor"]');
    const before = await savedTimeline(page);
    await holdDrag('[data-media]:has-text("aac-48k.mp4")', monitor);
    expect(await dropTip(page)).toBe('Add as element here');
    expect(await page.locator('[data-studio="drop-box"]:not([hidden])').count()).toBe(1);
    await shot('item-on-monitor');
    await page.mouse.up();
    const after = await savedWhen(page, (t) => newClips(before, t).length >= 2);
    expect(newClips(before, after).some(({ clip }) => clip.kind === 'element')).toBe(true);
    expect(await page.locator('[data-studio="drop-box"]:not([hidden])').count()).toBe(0);

    // A sound file: yellow "cannot be shown", and nothing is made.
    await drop([sample('mono.m4a')], await centreOf(page, '[data-studio="library"]'));
    await asset('mono.m4a');
    const sound = '[data-media]:has-text("mono.m4a")';
    await page.waitForSelector(sound);
    const held = await savedTimeline(page);
    await holdDrag(sound, monitor);
    expect(await dropTip(page)).toBe('Sound cannot be shown on screen');
    expect(await page.locator('[data-studio="drop-box"]:not([hidden])').count()).toBe(0);
    await page.mouse.up();
    // A quiet time: nothing may be added.
    await quietFor(500);
    expect(newClips(held, await savedTimeline(page))).toHaveLength(0);

    // An item of the Elements tab: its ghost on the timeline, then dropped on the monitor.
    await page.click('[data-tab="elements"]');
    try {
      const mark = await savedTimeline(page);
      await holdDrag('[data-add-custom="text"]', await onTimeline(18_000));
      const ghost = await ghostBlocks();
      expect(ghost).toHaveLength(1);
      await page.mouse.up();
      const placed = await savedWhen(page, (t) => newClips(mark, t).length >= 1);
      await expectGhostIs(ghost, mark, newClips(mark, placed));
    } finally {
      // The tests after this one use the Media tab, whatever became of this one.
      await page.mouse.up();
      await page.click('[data-tab="media"]');
    }
  }, 180_000);

  it('lays several files in a row in one step, after the panel names where they go', async () => {
    const before = await savedTimeline(page);
    await drop(
      [sample('rotated.mkv'), sample('aac-44k.mp4'), sample('mono.m4a')],
      await onTimeline(20_000),
    );
    await page.waitForSelector(PANEL);
    expect(await page.textContent(`${PANEL} [data-part="destination"]`)).toContain(
      'Dropped on the timeline',
    );
    expect((await page.textContent(`${PANEL} [data-action="confirm"]`))?.trim()).toMatch(
      /& place$/,
    );
    await shot('several-panel');
    await confirmImportPanel(page);
    const after = await savedWhen(page, (t) => newClips(before, t).length >= 4);
    const added = newClips(before, after);
    const pictures = added.filter(({ clip }) => clip.kind === 'element');
    expect(pictures.map(({ clip }) => Math.round(clip.start / 100) * 100)).toEqual([
      20_000, 22_000,
    ]);
    // The two pictures share one track, and each file's clips are linked on their own.
    expect(new Set(pictures.map(({ track }) => track.id)).size).toBe(1);
    const sounds = added.filter(({ clip }) => clip.kind === 'media') as {
      clip: MediaAudioClip;
      track: { id: string };
    }[];
    // aac-44k.mp4's sound follows rotated.mkv (it has none), then the sound file.
    expect(sounds.map(({ clip }) => Math.round(clip.start / 100) * 100)).toEqual([22_000, 24_000]);
    const links = after.links.filter((candidate) =>
      candidate.clips.some((id) => added.some(({ clip }) => clip.id === id)),
    );
    expect(links.map((candidate) => candidate.clips.length)).toEqual([2]);
    await shot('several-placed');
    // One undo takes all of them back.
    await page.keyboard.press('Control+z');
    await savedWhen(page, (t) => newClips(before, t).length === 0);
  }, 120_000);

  it('only imports what is dropped on the Media tab or anywhere else, and puts it in the media list', async () => {
    const before = await savedTimeline(page);
    // A ready file dropped on the Media tab: no panel, nothing is placed.
    await drop([sample('rotated.mkv')], await centreOf(page, '[data-studio="library"]'));
    await untilValue(projectMedia, (names) => names.includes('rotated.mkv'), { timeoutMs: 60_000 });
    expect(await page.locator(PANEL).count()).toBe(0);
    expect(newClips(before, await savedTimeline(page))).toHaveLength(0);
    // Several files dropped on another place of the window: the panel says they are only imported.
    await drop(
      [sample('aac-44k.mp4'), sample('aac-48k.mp4')],
      await centreOf(page, '[data-studio="inspector"]'),
    );
    await page.waitForSelector(PANEL);
    expect(await page.textContent(`${PANEL} [data-part="destination"]`)).toContain(
      'Dropped on the studio',
    );
    expect((await page.textContent(`${PANEL} [data-action="confirm"]`))?.trim()).toBe(
      'Import all (2)',
    );
    await confirmImportPanel(page);
    await untilValue(
      projectMedia,
      (names) => names.includes('aac-44k.mp4') && names.includes('aac-48k.mp4'),
      {
        timeoutMs: 60_000,
      },
    );
    expect(newClips(before, await savedTimeline(page))).toHaveLength(0);
  }, 120_000);

  it('turns pictures dropped on the monitor into elements at the drop, from the playhead', async () => {
    const dir = path.join(launched.tempDir, 'pictures');
    await mkdir(dir, { recursive: true });
    const wide = path.join(dir, 'wide.png');
    const tall = path.join(dir, 'tall.png');
    await writeFile(wide, solidPng(64, 32, [200, 60, 60, 255]));
    await writeFile(tall, solidPng(32, 64, [60, 60, 200, 255]));
    // The playhead is where the pictures start: put it at 3 s.
    await page.mouse.click(
      await xOfTime(page, 3000),
      (await centreOf(page, '[data-lane="ruler"]')).y,
    );
    const monitor = await settledBox(page.locator('[data-studio="monitor"]'));
    const point = { x: monitor.x + monitor.width / 2, y: monitor.y + monitor.height / 2 };
    const before = await savedTimeline(page);
    await drop([wide], point);
    await savedWhen(page, (t) => newClips(before, t).length >= 1);
    const elementOf = async (name: string): Promise<ElementClip> => {
      const { sha256 } = await asset(name);
      return (await savedElementClips(page)).find((clip) => clip.options.file === sha256)!;
    };
    const first = await elementOf('wide.png');
    // The longer side is a third of the picture's, the box is centred on the drop.
    expect(first.transform.rect!).toMatchObject({ width: 640, height: 320 });
    expect(Math.abs(first.transform.rect!.x - 640)).toBeLessThanOrEqual(2);
    expect(Math.abs(first.transform.rect!.y - 380)).toBeLessThanOrEqual(2);
    const placed = newClips(before, await savedTimeline(page));
    expect(placed).toHaveLength(1);
    expect((placed[0]!.clip as ElementClip).duration).toBe(5000);
    expect(Math.abs(placed[0]!.clip.start - 3000)).toBeLessThan(40);
    // Two at once: a panel (several files), and the second steps down and to the right.
    const again = await savedTimeline(page);
    await drop([wide, tall], point);
    await page.waitForSelector(PANEL);
    expect(await page.textContent(`${PANEL} [data-part="destination"]`)).toContain(
      'Dropped on the monitor',
    );
    expect((await page.textContent(`${PANEL} [data-action="confirm"]`))?.trim()).toMatch(/& add$/);
    await confirmImportPanel(page);
    await savedWhen(page, (t) => newClips(again, t).length >= 2);
    // The two clips this drop made (a track holds them where they fit, so they are told by their files).
    const made = newClips(again, await savedTimeline(page)).flatMap((entry) =>
      entry.clip.kind === 'element' ? [entry.clip] : [],
    );
    const rectOf = async (name: string) => {
      const { sha256 } = await asset(name);
      return made.find((clip) => clip.options.file === sha256)!.transform.rect!;
    };
    const rects = [await rectOf('wide.png'), await rectOf('tall.png')];
    expect(rects.map(({ width, height }) => [width, height])).toEqual([
      [640, 320],
      [320, 640],
    ]);
    // The second steps 48 down and to the right of the first.
    const [one, two] = rects as [(typeof rects)[number], (typeof rects)[number]];
    expect(Math.abs(two.x + two.width / 2 - (one.x + one.width / 2) - 48)).toBeLessThanOrEqual(2);
    expect(Math.abs(two.y + two.height / 2 - (one.y + one.height / 2) - 48)).toBeLessThanOrEqual(2);
    await waitForStableLayout(page, ['[data-studio="monitor"]']);
    await shot('monitor-elements', false);
    await page.keyboard.press('Control+z');
  }, 120_000);

  it('points a replay to the Library with a card, and skips other files', async () => {
    const dir = path.join(launched.tempDir, 'others');
    await mkdir(dir, { recursive: true });
    const replay = path.join(dir, 'a.osr');
    const note = path.join(dir, 'notes.txt');
    await writeFile(replay, 'not a replay');
    await writeFile(note, 'hello');
    await drop([replay], await onTimeline(5000));
    const card = page.locator('[data-studio="library-card"]');
    await card.waitFor();
    expect(await card.textContent()).toContain('A replay belongs in the Library');
    await shot('library-card');
    await card.locator('[data-action="dismiss"]').click();
    expect(await card.count()).toBe(0);
    await drop([note], await onTimeline(5000));
    await page.waitForSelector('.toast .msg:has-text("not a picture, video or sound")');
    expect(await page.locator(PANEL).count()).toBe(0);
    expect(await card.count()).toBe(0);
  }, 60_000);

  describeWithFfmpeg('files that have to be converted', () => {
    // The two tests of the timeline differ in the file. A sound of 90 minutes takes tens of seconds
    // to convert, so the place held for it can be looked at and cancelled, and it is never
    // converted to the end. A small file converts in a blink: it only shows that the converted
    // file is placed and that one Undo takes it back. (That a long sound is converted at all is
    // judged by a unit test of the judgement.)
    it('holds a place on the track while the file converts, and takes it away when the import is cancelled', async () => {
      const before = await savedTimeline(page);
      await drop([sample('long-90min.wav')], await onTimeline(12_000));
      await page.waitForSelector(PANEL);
      expect(await page.textContent(`${PANEL} [data-verdict-card]`)).toContain('Needs conversion');
      await confirmImportPanel(page);
      // A block holds the place of the file, on a track of its own, with how far the import is.
      await page.waitForSelector('.tl-pending', { state: 'attached' });
      // Its row is the last one: scroll it into view for the picture.
      await page
        .locator('[data-studio="timeline-scroll"]')
        .evaluate((scroller) => scroller.scrollTo({ top: scroller.scrollHeight }));
      await shot('placeholder', false);
      const text = (await page.locator('.tl-pending').first().textContent()) ?? '';
      expect(text).toMatch(/^long-90min\.wav · (Waiting|Converting)/);
      // The held place is no clip of the project and not in its history.
      expect(newClips(before, await savedTimeline(page))).toHaveLength(0);
      await page.locator('[data-media-cancel]').first().click();
      await page.waitForSelector('.tl-pending', { state: 'detached', timeout: 60_000 });
      await page.waitForSelector('.toast .msg:has-text("was cancelled")');
      expect(newClips(before, await savedTimeline(page))).toHaveLength(0);
    }, 120_000);

    it('places a converted file at the time dropped when it is done, as one step', async () => {
      const before = await savedTimeline(page);
      // The test before scrolled the timeline to its last row: the lane to drop on is at the top.
      await page
        .locator('[data-studio="timeline-scroll"]')
        .evaluate((scroller) => scroller.scrollTo({ top: 0 }));
      await drop([sample(SMALL_CONVERTED)], await onTimeline(12_000));
      await page.waitForSelector(PANEL);
      expect(await page.textContent(`${PANEL} [data-verdict-card]`)).toContain('Needs conversion');
      await confirmImportPanel(page);
      const after = await savedWhen(page, (t) => newClips(before, t).length >= 1);
      const [clip] = newClips(before, after);
      expect(Math.abs(clip!.clip.start - 12_000)).toBeLessThan(40);
      // The held place is gone once the clip is there.
      await page.waitForSelector('.tl-pending', { state: 'detached' });
      // The converted copy is what the media list holds.
      expect(await projectMedia()).toContain(SMALL_CONVERTED_NAME);
      // One step: Ctrl+Z takes the clip, its track and its place in the media list back.
      await page.keyboard.press('Control+z');
      await savedWhen(page, (t) => newClips(before, t).length === 0);
      expect(await projectMedia()).not.toContain(SMALL_CONVERTED_NAME);
    }, 180_000);

    /** Runs `change`, which has the playback loaded again, and waits for the studio made anew. */
    const loadedAgain = async (change: () => Promise<void>): Promise<void> => {
      await page.waitForSelector('.playback[data-state="ready"]');
      const old = await page.locator('[data-studio="timeline-scroll"]').elementHandle();
      await change();
      await page.waitForFunction((node) => !node!.isConnected, old);
      await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
    };
    const changeSkin = (skinId: string): Promise<void> =>
      loadedAgain(async () => {
        const [first] = playfieldClipsOf(await savedTimeline(page));
        const refused = await page.evaluate(
          ([id, skin]) =>
            window.__ordTestEdit!({
              op: 'setPlayfieldLook',
              clips: [id!],
              patch: { skinId: skin! },
            }),
          [first!.id, skinId] as const,
        );
        expect(refused).toBeNull();
      });

    it('keeps the place held, and tells of the import, when the playback loads again meanwhile', async () => {
      await drop([sample('long-90min.wav')], await onTimeline(12_000));
      await page.waitForSelector(PANEL);
      await confirmImportPanel(page);
      await page.waitForSelector('.tl-pending', { state: 'attached' });
      await changeSkin('builtin:flat');
      await page.waitForSelector('.tl-pending', { state: 'attached' });
      await page.locator('[data-media-cancel]').first().click();
      await page.waitForSelector('.tl-pending', { state: 'detached', timeout: 60_000 });
      await page.waitForSelector('.toast .msg:has-text("was cancelled")');
    }, 180_000);

    it('places a converted file also when the playback loads again meanwhile', async () => {
      const before = await savedTimeline(page);
      await drop([sample(SMALL_CONVERTED)], await onTimeline(12_000));
      await page.waitForSelector(PANEL);
      await confirmImportPanel(page);
      await changeSkin('builtin:clean');
      const after = await savedWhen(page, (t) => newClips(before, t).length >= 1);
      expect(Math.abs(newClips(before, after)[0]!.clip.start - 12_000)).toBeLessThan(40);
      await page.waitForSelector('.tl-pending', { state: 'detached' });
      // The clip and the skin, whichever came last.
      await loadedAgain(async () => {
        await page.keyboard.press('Control+z');
        await page.keyboard.press('Control+z');
      });
      await savedWhen(page, (t) => newClips(before, t).length === 0);
    }, 180_000);

    it('holds a box on the monitor for a picture that converts', async () => {
      const before = await savedTimeline(page);
      const monitor = await centreOf(page, '[data-studio="monitor"]');
      await drop([sample('hevc-pq.mp4')], monitor);
      await page.waitForSelector(PANEL);
      await confirmImportPanel(page);
      await page.waitForSelector('[data-studio="pending"] [data-pending]');
      await shot('placeholder-monitor', false);
      await untilValue(
        async () => page.locator('[data-studio="pending"] [data-pending]').count(),
        (count) => count === 0,
        { timeoutMs: 120_000 },
      );
      await savedWhen(page, (t) => newClips(before, t).length >= 1);
      await page.keyboard.press('Control+z');
    }, 180_000);
  });
});
