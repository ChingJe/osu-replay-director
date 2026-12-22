// End-to-end check of the Skin menu of the top bar and of the player drawing the project, on a
// play cut in two gameplay clips: the menu is the same in the studio and the player and says
// `Mixed` where the clips differ; a choice in it is one step that writes every gameplay clip (the
// gameplay clips saved are the ones the Inspector's Skin row makes with both clips selected); changing the
// skin of one clip leaves the other's stored value alone; and the player, which has no clip of its
// own, draws each moment of the replay in the skin of the clip that plays it (its picture is the
// studio monitor's picture of that moment, in the clip's skin and not in the other's), also with
// the play faded or its track hidden over a background clip with a place of its own.
import { playfieldClipsOf } from '@ord/core/edit';
import type { EditTimeline, PlayfieldClip, TimelineEdit } from '@ord/core/edit';
import { spawnSync } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FFMPEG, describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import { chooseClipSkin, waitForInspector } from './inspector.ts';
import { screenshotDir } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { clickTimeline, waitForPlayback } from './player.ts';
import { onFrameGrid, playStart, previewHash, waitForPreview } from './preview-rig.ts';
import { launchWithLongMap, openStudioWith } from './preview-setup.ts';
import { savedProject, savedProjectWhen } from './saved.ts';
import type { SavedProject } from './saved.ts';
import { clickClip } from './studio-elements.ts';
import { savedTimeline } from './timeline-parts.ts';

let launched: LaunchedApp;
let page: Page;
let from = 0;
let clips: PlayfieldClip[] = [];

const MENU = '[data-select="player-skin"]';
/** Where the play is cut: the first clip is the first two seconds after the play starts. */
const CUT_MS = 2000;
/** A moment inside each clip, as an offset from the start of the play. */
const IN_FIRST = 500;
const IN_SECOND = CUT_MS + 500;
/** The size the pictures are compared at. */
const WIDTH = 192;
const HEIGHT = 108;

/** The playfield clips of a saved time line, in time order. */
function playClips(timeline: EditTimeline): PlayfieldClip[] {
  return playfieldClipsOf(timeline).sort((a, b) => a.start - b.start);
}

beforeAll(async () => {
  ({ launched, page } = await launchWithLongMap());
  await openStudioWith(
    page,
    true,
    () => undefined,
    () => {},
  );
  from = onFrameGrid(playStart((await savedProject(page)).project.timeline));
  await page.setViewportSize({ width: 1920, height: 1080 });
  await waitForPreview(page, (now) => now.ready && now.exact, 120_000);
  const refused = await page.evaluate(
    ([id, at]) => window.__ordTestEdit!({ op: 'split', clips: [id!], at: at!, alone: false }),
    [playClips(await savedTimeline(page))[0]!.id, from + CUT_MS] as const,
  );
  expect(refused).toBeNull();
  const saved = await savedProjectWhen(page, (now) => playClips(now.project.timeline).length === 2);
  clips = playClips(saved.project.timeline);
}, 300_000);

afterAll(async () => {
  await launched?.close();
});

/**
 * Waits until the skins of the saved clips are `skins`, and the playback made again for them is
 * ready: a change of the first clip's skin loads the playback again, and the studio with its
 * keys is made again only when that is done. A Ctrl+Z pressed before then would find no studio
 * to take it (the studio's keys are gone during the reload), so the tests wait here first.
 */
async function savedSkinsAre(skins: readonly string[]): Promise<SavedProject> {
  const saved = await savedProjectWhen(
    page,
    (now) =>
      JSON.stringify(playClips(now.project.timeline).map((clip) => clip.look.skinId)) ===
      JSON.stringify(skins),
  );
  await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
  await shownSkin();
  return saved;
}

/** The text the Skin menu of the top bar shows. */
const shownSkin = async (): Promise<string | null> => {
  // The menu is made again with the playback, and shows … until it has the list of skins.
  await page.waitForFunction(
    (selector) => document.querySelector(`${selector} .val`)?.textContent !== '…',
    MENU,
  );
  return page.textContent(`${MENU} .val`);
};

/** Chooses `skinId` in the menu of the top bar. */
async function chooseInMenu(skinId: string): Promise<void> {
  await page.click(`${MENU} .select__btn`);
  await page.click(`${MENU} [role="option"][data-value="${skinId}"]`);
}

/** Undoes the last step of the studio's history. */
async function undo(): Promise<void> {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press('Control+KeyZ');
}

/** Waits for the preview to show its exact frame again after the project changed. */
const settled = (): Promise<unknown> =>
  waitForPreview(page, (now) => now.ready && now.exact, 120_000);

describe('the Skin menu of the top bar', () => {
  it('says Clean in the studio and in the player while both clips have it', async () => {
    expect(await shownSkin()).toBe('Clean (built-in)');
    await page.keyboard.press('KeyE');
    await page.waitForSelector('.playback:not([data-studio])');
    await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
    expect(await shownSkin()).toBe('Clean (built-in)');
    await page.keyboard.press('KeyE');
    await page.waitForSelector('.playback[data-studio]');
  });

  it('writes both clips as one step, which Ctrl+Z takes back at once', async () => {
    await chooseInMenu('builtin:flat');
    await savedSkinsAre(['builtin:flat', 'builtin:flat']);
    expect(await shownSkin()).toBe('Flat (built-in)');
    await undo();
    await savedSkinsAre(['builtin:clean', 'builtin:clean']);
    expect(await shownSkin()).toBe('Clean (built-in)');
  });

  it('is what Ctrl-clicking both clips and choosing the Skin row of the Inspector makes, for the gameplay clips', async () => {
    await chooseInMenu('builtin:flat');
    const viaMenu = await savedSkinsAre(['builtin:flat', 'builtin:flat']);
    const menuClips = JSON.stringify(playClips(viaMenu.project.timeline));
    await undo();
    await savedSkinsAre(['builtin:clean', 'builtin:clean']);

    await clickClip(page, clips[0]!.id);
    await page
      .locator(`[data-clip="${clips[1]!.id}"]`)
      .first()
      .click({ modifiers: ['Control'] });
    await waitForInspector(page, [clips[0]!.id, clips[1]!.id]);
    await chooseClipSkin(page, 'builtin:flat');
    const viaInspector = await savedSkinsAre(['builtin:flat', 'builtin:flat']);
    expect(JSON.stringify(playClips(viaInspector.project.timeline))).toBe(menuClips);
    await undo();
    await savedSkinsAre(['builtin:clean', 'builtin:clean']);
  });
});

describe('the skin of one of two clips', () => {
  it('leaves the other clip’s stored value alone, and the menu says Mixed in the studio and the player', async () => {
    const before = JSON.stringify(playClips((await savedProject(page)).project.timeline)[0]);
    await clickClip(page, clips[1]!.id);
    await waitForInspector(page, [clips[1]!.id]);
    await chooseClipSkin(page, 'builtin:flat');
    await savedSkinsAre(['builtin:clean', 'builtin:flat']);
    const after = playClips((await savedProject(page)).project.timeline);
    expect(JSON.stringify(after[0])).toBe(before);
    expect(await shownSkin()).toBe('Mixed');
    await settled();

    await page.keyboard.press('KeyE');
    await page.waitForSelector('.playback:not([data-studio])');
    await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
    expect(await shownSkin()).toBe('Mixed');
    await page.keyboard.press('KeyE');
    await page.waitForSelector('.playback[data-studio]');
  });

  it('is chosen for both again by the menu: one step from Mixed', async () => {
    await chooseInMenu('builtin:clean');
    await savedSkinsAre(['builtin:clean', 'builtin:clean']);
    await undo();
    await savedSkinsAre(['builtin:clean', 'builtin:flat']);
    expect(await shownSkin()).toBe('Mixed');
  });
});

/** The pixels of the picture `file`, scaled to the size the pictures are compared at, as 8-bit RGB. */
function pixelsOf(file: string): Buffer {
  const result = spawnSync(
    FFMPEG,
    [
      '-v',
      'error',
      '-i',
      file,
      '-vf',
      `scale=${WIDTH}:${HEIGHT}:flags=area`,
      '-frames:v',
      '1',
      '-f',
      'rawvideo',
      '-pix_fmt',
      'rgb24',
      '-',
    ],
    { maxBuffer: 64 * 1024 * 1024, windowsHide: true },
  );
  if (result.status !== 0) throw new Error(`ffmpeg failed: ${String(result.stderr)}`);
  return result.stdout;
}

/** How far two pictures of the same size are from each other: the mean difference of a channel. */
function distance(a: Buffer, b: Buffer): number {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += Math.abs(a[i]! - b[i]!);
  return sum / a.length;
}

describeWithFfmpeg('the picture of the player', () => {
  /** A picture of the canvas on screen, saved as `name`, as pixels. */
  async function shot(name: string): Promise<Buffer> {
    const file = path.join(screenshotDir, `skin-choice-${name}.png`);
    await writeFile(
      file,
      await page.locator('.playback-stage canvas:visible').first().screenshot(),
    );
    return pixelsOf(file);
  }

  /** The studio monitor's picture of the moment `offset` ms after the play starts. */
  async function monitor(name: string, offset: number): Promise<Buffer> {
    // A selected clip is drawn with its frame on the monitor: clear the selection.
    const stage = (await page.locator('.playback-stage').boundingBox())!;
    await page.mouse.click(stage.x + 6, stage.y + 6);
    await previewHash(page, from + offset);
    return shot(name);
  }

  /** The player's picture of the moment `offset` ms after the play starts (the clips play at normal speed). */
  async function player(name: string, offset: number): Promise<Buffer> {
    const clip = [...clips].reverse().find((entry) => entry.start <= from + offset)!;
    const state = await waitForPlayback(page, () => true);
    await clickTimeline(page, clip.inPoint + (from + offset - clip.start), state.range);
    return shot(name);
  }

  async function make(edits: readonly TimelineEdit[]): Promise<void> {
    const refused = await page.evaluate(
      (all) => all.map((edit) => window.__ordTestEdit!(edit)),
      edits,
    );
    expect(refused).toEqual(edits.map(() => null));
    await settled();
  }

  /** Compares the two in the first clip: nearer to each other than half of what the edits changed of `plain`. */
  async function playerIsMonitor(slug: string, plain: Buffer): Promise<void> {
    const edited = await monitor(`${slug}-monitor`, IN_FIRST);
    const changed = distance(edited, plain);
    expect(changed).toBeGreaterThan(0.5);
    await page.keyboard.press('KeyE');
    await page.waitForSelector('.playback:not([data-studio])');
    await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
    await waitForPlayback(page, (now) => !now.playing);
    const own = distance(await player(`${slug}-player`, IN_FIRST), edited);
    expect(own, `${own} of ${changed}`).toBeLessThan(0.5 * changed);
    await page.keyboard.press('KeyE');
    await page.waitForSelector('.playback[data-studio]');
  }

  async function takeBack(steps: number, video: EditTimeline['video']): Promise<void> {
    for (let step = 0; step < steps; step++) await undo();
    await savedProjectWhen(
      page,
      (now) => JSON.stringify(now.project.timeline.video) === JSON.stringify(video),
    );
    await settled();
  }

  it('is the picture of the studio monitor, each moment in the skin of the clip that plays it', async () => {
    // The monitor with both clips Clean, then both Flat, then as they were: A Clean, B Flat.
    await chooseInMenu('builtin:clean');
    await savedSkinsAre(['builtin:clean', 'builtin:clean']);
    await settled();
    const clean = [await monitor('a-clean', IN_FIRST), await monitor('b-clean', IN_SECOND)];
    await chooseInMenu('builtin:flat');
    await savedSkinsAre(['builtin:flat', 'builtin:flat']);
    await settled();
    const flat = [await monitor('a-flat', IN_FIRST), await monitor('b-flat', IN_SECOND)];
    await undo();
    await savedSkinsAre(['builtin:clean', 'builtin:clean']);
    await undo();
    await savedSkinsAre(['builtin:clean', 'builtin:flat']);
    await settled();
    // The two skins draw these moments differently, or the comparison below proves nothing.
    expect(distance(clean[0]!, flat[0]!)).toBeGreaterThan(0.5);
    expect(distance(clean[1]!, flat[1]!)).toBeGreaterThan(0.5);
    const monitorPictures = [await monitor('a-now', IN_FIRST), await monitor('b-now', IN_SECOND)];

    // The player, drawn from the same project: A in Clean, B in Flat.
    await page.keyboard.press('KeyE');
    await page.waitForSelector('.playback:not([data-studio])');
    await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
    await page.keyboard.press('Space');
    await waitForPlayback(page, (now) => !now.playing);
    const playerPictures = [
      await player('player-a', IN_FIRST),
      await player('player-b', IN_SECOND),
    ];
    const report = JSON.stringify({
      a: [distance(playerPictures[0]!, clean[0]!), distance(playerPictures[0]!, flat[0]!)],
      b: [distance(playerPictures[1]!, clean[1]!), distance(playerPictures[1]!, flat[1]!)],
      own: [
        distance(playerPictures[0]!, monitorPictures[0]!),
        distance(playerPictures[1]!, monitorPictures[1]!),
      ],
    });
    // First clip: nearer to Clean than to Flat. Second clip: nearer to Flat than to Clean.
    expect(
      distance(playerPictures[0]!, clean[0]!) < distance(playerPictures[0]!, flat[0]!),
      report,
    ).toBe(true);
    expect(
      distance(playerPictures[1]!, flat[1]!) < distance(playerPictures[1]!, clean[1]!),
      report,
    ).toBe(true);
    // And it is the monitor's picture: its distance to it (the two canvases differ in size, so
    // not zero) is under half its distance to the picture in the other skin. Measured here at
    // 0.24 and 0.33; a wrong cursor, dimming or HUD adds to the first and the test fails.
    const [ownA, ownB] = [
      distance(playerPictures[0]!, monitorPictures[0]!),
      distance(playerPictures[1]!, monitorPictures[1]!),
    ];
    expect(ownA < 0.5 * distance(playerPictures[0]!, flat[0]!), report).toBe(true);
    expect(ownB < 0.5 * distance(playerPictures[1]!, clean[1]!), report).toBe(true);
    await page.keyboard.press('KeyE');
    await page.waitForSelector('.playback[data-studio]');
  });

  it.each([
    {
      name: 'the play faded and the background moved, scaled, cropped and half there',
      slug: 'faded',
      hidden: false,
    },
    { name: 'the track of the play hidden over that background', slug: 'hidden', hidden: true },
  ])('is the picture of the studio monitor with $name', async ({ slug, hidden }) => {
    const plain = await monitor(`${slug}-before`, IN_FIRST);
    const { video } = (await savedProject(page)).project.timeline;
    const edits: TimelineEdit[] = video
      .flatMap((track) => track.clips)
      .filter((clip) => clip.kind === 'background')
      .flatMap(({ id: clip }) => [
        { op: 'setClip', clip, patch: { dim: 0 }, alone: true },
        { op: 'setProperty', clip, property: 'opacity', at: null, value: 0.5 },
        { op: 'setProperty', clip, property: 'scale', at: null, value: 0.8 },
        { op: 'setProperty', clip, property: 'position', at: null, value: [120, -60] },
        { op: 'setProperty', clip, property: 'crop', at: null, value: [0.2, 0, 0, 0.1] },
      ]);
    if (hidden) {
      const { id } = video.find((track) => track.clips.some((clip) => clip.kind === 'playfield'))!;
      edits.push({ op: 'setTrack', track: id, patch: { disabled: true } });
    } else {
      for (const { id } of clips) {
        edits.push({ op: 'setProperty', clip: id, property: 'opacity', at: null, value: 0.4 });
      }
    }
    await make(edits);
    await playerIsMonitor(slug, plain);
    await takeBack(edits.length, video);
  });

  it('is the picture of the studio monitor in a dissolve to a smaller, darker background', async () => {
    const plain = await monitor('dissolve-before', IN_FIRST);
    const { video } = (await savedProject(page)).project.timeline;
    const at = from + IN_FIRST;
    const track = video.find(({ clips }) =>
      clips.some(
        (clip) => clip.kind === 'background' && clip.start < at && clip.start + clip.duration > at,
      ),
    )!;
    const left = track.clips.findLast(({ start }) => start < at)!;
    await make([
      { op: 'setClip', clip: left.id, patch: { dim: 0.3 }, alone: true },
      { op: 'split', clips: [left.id], at, alone: true },
    ]);
    const isRight = ({ start }: { start: number }): boolean => Math.abs(start - at) < 1;
    const cut = await savedProjectWhen(page, (now) =>
      now.project.timeline.video.some(({ id, clips }) => id === track.id && clips.some(isRight)),
    );
    const right = cut.project.timeline.video
      .find(({ id }) => id === track.id)!
      .clips.find(isRight)!;
    const edits: TimelineEdit[] = [
      { op: 'setClip', clip: right.id, patch: { dim: 0.7 }, alone: true },
      { op: 'setProperty', clip: right.id, property: 'scale', at: null, value: 0.5 },
      {
        op: 'addTransition',
        track: track.id,
        kind: 'crossDissolve',
        durationMs: 400,
        at: { edge: 'join', left: left.id, right: right.id, align: 'center' },
      },
    ];
    await make(edits);
    await playerIsMonitor('dissolve', plain);
    await takeBack(edits.length + 2, video);
  });

  it('does not load the playback again when the view changes', async () => {
    await page.$eval('.playback', (node) => node.setAttribute('data-old', ''));
    await page.keyboard.press('KeyE');
    await page.waitForSelector('.playback:not([data-studio])');
    await page.keyboard.press('KeyE');
    await page.waitForSelector('.playback[data-studio]');
    expect(await page.locator('.playback[data-old][data-state="ready"]').count()).toBe(1);
  });

  it('is off, saying why, while every gameplay clip is on a locked track, and on again after', async () => {
    const timeline = (await savedProject(page)).project.timeline;
    const track = timeline.video.find((entry) =>
      entry.clips.some((clip) => clip.kind === 'playfield'),
    )!;
    const button = `${MENU} .select__btn`;
    expect(await page.isDisabled(button)).toBe(false);
    expect(await page.getAttribute(button, 'data-tip')).toContain(
      'Every clip of this video that has a skin takes the skin you choose',
    );
    await page.evaluate(
      (id) => window.__ordTestEdit!({ op: 'setTrack', track: id, patch: { locked: true } }),
      track.id,
    );
    await page.waitForSelector(`${button}:disabled`);
    expect(await page.getAttribute(button, 'data-tip')).toBe('The gameplay track is locked');
    await page.evaluate(
      (id) => window.__ordTestEdit!({ op: 'setTrack', track: id, patch: { locked: false } }),
      track.id,
    );
    await page.waitForSelector(`${button}:enabled`);
  });

  it('is off, saying why, when the video has no gameplay clip', async () => {
    const timeline = (await savedProject(page)).project.timeline;
    const track = timeline.video.find((entry) =>
      entry.clips.some((clip) => clip.kind === 'playfield'),
    )!;
    const button = `${MENU} .select__btn`;
    expect(
      await page.evaluate(
        (id) => window.__ordTestEdit!({ op: 'removeTrack', track: id }),
        track.id,
      ),
    ).toBeNull();
    await page.waitForSelector(`${button}:disabled`);
    expect(await page.getAttribute(button, 'data-tip')).toBe('The video has no gameplay clip');
    await undo();
    await page.waitForSelector(`${button}:enabled`);
  });

  it('logged no console errors', () => {
    expect(launched.consoleErrors).toEqual([]);
  });
});
