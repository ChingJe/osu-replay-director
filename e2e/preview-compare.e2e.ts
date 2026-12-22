// End-to-end check that what the studio's preview shows of a still frame is what an export of
// the project draws, on more than the plays of `preview.e2e.ts`: the title cards and the results
// card, a video element and one whose file is missing (the offline placeholder), and a track
// switched off with its eye (the preview and the export both leave it out).
// The user's export settings have motion blur on, so every still frame is drawn with it, at the
// export's size, as the export does.
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { AssetRef, ExportJob, ThumbnailDesign } from '@ord/core';
import type { EditTimeline } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import { solidPng } from '../test-support/images.ts';
import { withElementClips } from './edit-timeline.ts';
import { makeVideo } from './test-videos.ts';
import { invoke } from './launch.ts';
import { exportFramesDir, exportedPicture, extractFrame } from './export-run.ts';
import type { LaunchedApp } from './launch.ts';
import {
  FRAME_MS,
  comparePreviewWithExport,
  glowTolerance,
  onFrameGrid,
  playStart,
  rgba,
  previewLevel,
  previewPixels,
  tightRange,
  waitForPreview,
} from './preview-rig.ts';
import type { Comparison } from './preview-rig.ts';
import { launchWithLongMap, openStudioWith } from './preview-setup.ts';
import { savedProject, savedProjectWhen } from './saved.ts';
import type { SavedProject } from './saved.ts';
import { saveShot } from './shots.ts';
import { addMediaElement, savedElementClip } from './studio-elements.ts';

/** Waits until the open studio no longer lists the library file `sha`, as after its window got the focus. */
const waitForFileGone = (sha: string): Promise<unknown> =>
  page.waitForFunction((key) => !window.__ordTestPreview!.hasAsset(key), sha);

let launched: LaunchedApp;
let page: Page;
let render: { log: string[]; errors: string[] };

/** The user's settings: motion blur on, four frames of it. */
async function blurOn(app: LaunchedApp): Promise<void> {
  await invoke(app.page, 'settings.writePortable', {
    settings: { export: { video: { motionBlur: { enabled: true, frames: 4, shutter: 1 } } } },
  });
  await app.page.reload();
  await app.page.waitForSelector('#beatmap-sets, #library', { timeout: 60_000 });
}

/** The scene clips of the cards track, by scene. */
function scenesOf(timeline: EditTimeline): Map<string, { start: number; duration: number }> {
  const found = new Map<string, { start: number; duration: number }>();
  const cards = timeline.video.find((track) => track.id === 'cards')!;
  for (const clip of cards.clips) {
    if (clip.kind === 'scene')
      found.set(clip.scene, { start: clip.start, duration: clip.duration });
  }
  return found;
}

/** Opens the play in the studio with the marks In at `from` and Out at `from + span`. */
async function openMarked(from: number, span: number): Promise<void> {
  await openStudioWith(
    page,
    false,
    () => undefined,
    (project) => {
      project.inOut = { in: from, out: from + span };
    },
  );
  await waitForPreview(page, (now) => now.ready && now.exact, 120_000);
}

/**
 * The frames of `comparison` in the preview and an export of the range that holds them (from
 * `from`, but not longer than they need), which must all be equal.
 */
async function expectSame(from: number, comparison: Comparison): Promise<void> {
  const tight = tightRange(from, comparison);
  await openMarked(tight.start, tight.comparison.span);
  const { unequal } = await comparePreviewWithExport(page, tight.start, tight.comparison);
  expect(unequal).toEqual([]);
  expect(render.errors).toEqual([]);
}

beforeAll(async () => {
  ({ launched, page, render } = await launchWithLongMap(blurOn));
  await openStudioWith(
    page,
    true,
    () => undefined,
    () => {},
  );
}, 300_000);

afterAll(async () => {
  await launched?.close();
});

describe('the preview of a still frame, with the export’s motion blur on', () => {
  it('draws the title cards and the results card as the export does', async () => {
    const timeline = (await savedProject(page)).project.timeline;
    const scenes = scenesOf(timeline);
    const player = scenes.get('playerCard')!;
    const results = scenes.get('results')!;
    const cards = onFrameGrid(player.start + 1000);
    await expectSame(cards, {
      span: 7000,
      scenarios: [
        { name: 'player card', at: 1000 },
        { name: 'player card end', at: 3500 },
        { name: 'beatmap card', at: 5500 },
      ],
    });
    await expectSame(onFrameGrid(results.start), {
      span: 4000,
      ...glowTolerance(4),
      scenarios: [
        { name: 'results card start', at: 500 },
        { name: 'results card', at: 3000 },
      ],
    });
  }, 900_000);

  it('draws a play with the motion blur, exactly', async () => {
    const timeline = (await savedProject(page)).project.timeline;
    const from = onFrameGrid(playStart(timeline) + 1000);
    await expectSame(from, {
      span: 3000,
      scenarios: [
        { name: 'play blurred', at: 1000 },
        { name: 'play blurred later', at: 2000 },
      ],
    });
  }, 900_000);
});

/** Holds back the difficulty, and with it everything the widgets show, until the result is called. */
async function holdDifficulty({ app }: LaunchedApp): Promise<() => Promise<void>> {
  type Handler = (event: unknown, ...args: unknown[]) => unknown;
  type Held = { ordTestReleaseDifficulty?: () => void };
  await app.evaluate(({ ipcMain }) => {
    const handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, Handler> })
      ._invokeHandlers;
    const original = handlers.get('ord:invoke')!;
    const released = new Promise<void>((resolve) => {
      (globalThis as Held).ordTestReleaseDifficulty = () => {
        handlers.set('ord:invoke', original);
        resolve();
      };
    });
    handlers.set('ord:invoke', async (event, ...args) => {
      if (args[0] === 'pp.difficulty') await released;
      return original(event, ...args);
    });
  });
  return () => app.evaluate(() => (globalThis as Held).ordTestReleaseDifficulty!());
}

function withTitleOver(timeline: EditTimeline, start: number): EditTimeline {
  const heading = {
    id: 'heading',
    type: 'text' as const,
    styleId: 'builtin:text.plain',
    options: { text: '{title} {grade}' },
    duration: 3000,
  };
  const made = withElementClips({ timeline } as ExportJob, [heading]).timeline;
  made.video.at(-1)!.clips[0]!.start = start;
  return made;
}

/** The saved `picture` is the frame at `at` of an export of the open project's marks, `tight`. */
async function expectExported(
  picture: AssetRef,
  tight: { start: number; comparison: Comparison },
  at: number,
): Promise<void> {
  await comparePreviewWithExport(page, tight.start, tight.comparison);
  const item = (await invoke(page, 'export.queue', {})).items.at(-1)!;
  const saved = await readFile(path.join(launched.dataDir, 'assets', `${picture.sha256}.png`));
  const exported = await exportedPicture(page, item, Math.round((at - tight.start) / FRAME_MS));
  expect(rgba(saved).equals(rgba(exported))).toBe(true);
  expect(render.errors).toEqual([]);
}

describe('a frame saved as a picture', () => {
  it('is the frame the export draws there, and goes on the thumbnail', async () => {
    const { timeline } = (await savedProject(page)).project;
    const from = onFrameGrid(playStart(timeline) + 1000);
    const tight = tightRange(from, {
      span: 2000,
      scenarios: [{ name: 'the saved frame', at: 1000 }],
    });
    await openMarked(tight.start, tight.comparison.span);
    await previewPixels(page, from + 1000);
    await page.keyboard.press('Control+Shift+KeyE');
    const toast = page.locator('.toast', { hasText: 'Frame saved to Media' });
    await toast.waitFor({ timeout: 120_000 });
    expect(await page.locator('dialog[open]').count()).toBe(0);
    await toast.getByText('Use in thumbnail').click();
    await page.waitForSelector('.thumb-insp [data-thumb-pick]');
    const layersOf = (saved: SavedProject) =>
      (saved.project as unknown as { thumbnail: ThumbnailDesign }).thumbnail.layers;
    const kept = await savedProjectWhen(page, (saved) => layersOf(saved).length > 0);
    const picture = (kept.project.media as AssetRef[]).at(-1)!;
    expect(picture.name).toMatch(/^\dm\d\d-\d{3} .+\.png$/);
    expect(layersOf(kept).at(-1)).toMatchObject({ type: 'image', source: picture });
    await page.click('.thumb-insp [data-thumb-pick]');
    await page.waitForSelector(`.menu--pictures [data-item="${picture.sha256}"]`);
    await saveShot(page, 'thumbnail-choose-picture');
    await page.keyboard.press('Escape');
    await page.click('[data-segmented="studio-workspace"] [data-value="video"]');

    await expectExported(picture, tight, from + 1000);
  }, 900_000);

  it('has the values of a text on a card that load after the play was opened', async () => {
    const card = scenesOf((await savedProject(page)).project.timeline).get('playerCard')!;
    const from = onFrameGrid(card.start);
    const at = from + 1000;
    const tight = tightRange(from, { span: 2000, scenarios: [{ name: 'the text', at: 1000 }] });
    const release = await holdDifficulty(launched);
    let before: AssetRef[];
    try {
      await openStudioWith(
        page,
        false,
        () => undefined,
        (project) => {
          project.inOut = { in: tight.start, out: tight.start + tight.comparison.span };
          project.timeline = withTitleOver(project.timeline, card.start);
        },
      );
      await waitForPreview(page, (now) => now.ready, 120_000);
      const index = Math.round(at / FRAME_MS);
      await page.evaluate((frame) => window.__ordTestPreview!.seekFrame(frame), index);
      await waitForPreview(page, (now) => now.frame === index);
      before = (await savedProject(page)).project.media as AssetRef[];
      await page.keyboard.press('Control+Shift+KeyE');
      await page.locator('.toast', { hasText: 'Preparing online data…' }).waitFor();
    } finally {
      await release();
    }
    await page.locator('.toast', { hasText: 'Frame saved to Media' }).waitFor({ timeout: 120_000 });
    const mediaOf = (saved: SavedProject) => saved.project.media as AssetRef[];
    const kept = await savedProjectWhen(page, (now) => mediaOf(now).length > before.length);
    await expectExported(mediaOf(kept).at(-1)!, tight, at);
  }, 900_000);
});

describe('the preview of a frame that is already on show', () => {
  it('shows it as the export draws it after a seek to it, and not the quick picture the seek draws first', async () => {
    const timeline = (await savedProject(page)).project.timeline;
    const from = onFrameGrid(playStart(timeline) + 1000);
    const comparison: Comparison = {
      span: 2000,
      scenarios: [{ name: 'the frame on show', at: 1000 }],
    };
    const tight = tightRange(from, comparison);
    await openMarked(tight.start, tight.comparison.span);
    // The frame is on show, drawn exactly, when the comparison asks the preview for it again: the
    // seek that asks is for the frame the preview already shows.
    await previewPixels(page, from + comparison.scenarios[0]!.at);
    const { unequal } = await comparePreviewWithExport(page, tight.start, tight.comparison);
    expect(unequal).toEqual([]);
    expect(render.errors).toEqual([]);
  }, 900_000);
});

/** Where an added 16:9 picture or video goes (reference pixels): the middle of the frame. */
const BOX = { x: 800, y: 450, width: 320, height: 180 };

/**
 * Adds the picture or video `file` in the studio from the Media tab; resolves to the id of its
 * clip and the project saved with it.
 */
async function addElement(
  file: string,
): Promise<{ id: string; timeline: EditTimeline; sha: string }> {
  const id = await addMediaElement(launched, file);
  const saved = await savedProject(page);
  return {
    id,
    timeline: saved.project.timeline,
    sha: String((await savedElementClip(page, id)).options.file),
  };
}

describeWithFfmpeg('the preview of a video element', () => {
  let from = 0;
  let videoHash = '';
  const comparison: Comparison = {
    span: 2000,
    scenarios: [
      { name: 'video element', at: 500 },
      { name: 'video element later', at: 1250 },
    ],
  };

  it('draws a video as the export does', async () => {
    const videos = path.join(launched.tempDir, 'videos');
    await mkdir(videos, { recursive: true });
    makeVideo(
      path.join(videos, 'Colours.mp4'),
      ['-c:v', 'libx264', '-bf', '2', '-pix_fmt', 'yuv420p'],
      ['-c:a', 'aac'],
    );
    await openStudioWith(
      page,
      false,
      () => undefined,
      () => {},
    );
    const saved = await addElement(path.join(videos, 'Colours.mp4'));
    from = onFrameGrid(playStart(saved.timeline) + 1000);
    videoHash = saved.sha;
    await expectSame(from, comparison);
  }, 900_000);

  it('exports and previews the placeholders of a video and of a picture whose files are missing', async () => {
    const png = path.join(launched.tempDir, 'banner.png');
    await writeFile(png, solidPng(64, 36, [200, 40, 40, 255]));
    // The file is taken out of the library, as when the folder is cleaned outside the application.
    const tight = tightRange(from, comparison);
    await rm(path.join(launched.dataDir, 'assets', `${videoHash}.mp4`));
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    // The page looks at its files again when the window is focused; it has when it no longer lists it.
    await waitForFileGone(videoHash);
    await openStudioWith(
      page,
      false,
      () => undefined,
      (project) => {
        project.inOut = { in: tight.start, out: tight.start + tight.comparison.span };
      },
    );
    await waitForPreview(page, (now) => now.ready && now.exact, 120_000);
    // What is drawn in the video's box is the dark placeholder, not one of the video's colours.
    const pixels = await previewPixels(page, from + comparison.scenarios[0]!.at);
    for (const [x, y] of [
      [830, 480],
      [1090, 600],
    ] as const) {
      const at = (y * 1920 + x) * 4;
      const [red, green, blue] = [pixels[at]!, pixels[at + 1]!, pixels[at + 2]!];
      expect(Math.max(red, green, blue), `(${x}, ${y})`).toBeLessThan(90);
      expect(Math.max(red, green, blue) - Math.min(red, green, blue)).toBeLessThan(30);
    }
    // A picture is added over it and its file goes too: the one export then has both placeholders.
    const added = await addElement(png);
    await rm(path.join(launched.dataDir, 'assets', `${added.sha}.png`));
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await waitForFileGone(added.sha);
    await openStudioWith(
      page,
      false,
      () => undefined,
      (project) => {
        project.inOut = { in: tight.start, out: tight.start + tight.comparison.span };
        // The picture is moved to a corner, so that its placeholder does not cover the video's:
        // the one comparison holds both.
        for (const track of project.timeline.video) {
          for (const clip of track.clips) {
            if (clip.id === added.id && clip.kind === 'element') {
              clip.transform.rect = { x: 100, y: 100, width: 320, height: 180 };
            }
          }
        }
      },
    );
    await waitForPreview(page, (now) => now.ready && now.exact, 120_000);
    // The export is queued (it used to be refused as a malformed request) and draws what the preview does.
    const { unequal } = await comparePreviewWithExport(page, tight.start, tight.comparison);
    expect(unequal).toEqual([]);
    const warnings = (await invoke(page, 'export.queue', {})).items.at(-1)!.warnings;
    expect(warnings.join(' ')).toContain('Colours.mp4');
  }, 900_000);
});

describe('the stacking of tracks', () => {
  it('draws a higher track in front, in the preview and in the export, and a lower one behind', async () => {
    const red = path.join(launched.tempDir, 'stack-red.png');
    const blue = path.join(launched.tempDir, 'stack-blue.png');
    await writeFile(red, solidPng(64, 36, [220, 30, 30, 255]));
    await writeFile(blue, solidPng(64, 36, [30, 30, 220, 255]));
    // Both pictures get the same box, so one covers the other; blue is added last: its track is higher.
    const first = await addElement(red);
    const second = await addElement(blue);
    const from = onFrameGrid(playStart(second.timeline) + 1000);
    const comparison: Comparison = {
      span: 2000,
      scenarios: [{ name: 'stacked pictures', at: 1000 }],
    };
    const tight = tightRange(from, comparison);
    /** The colours at the middle of the box and at a point in its upper left part, both inside the overlap. */
    const samples = (pixels: Buffer): [number, number, number][] => {
      expect(pixels.length, 'the frame is 1920×1080 RGBA').toBe(1920 * 1080 * 4);
      return [
        [BOX.x + BOX.width / 2, BOX.y + BOX.height / 2],
        [BOX.x + BOX.width / 4, BOX.y + BOX.height / 4],
      ].map(([x, y]) => {
        const at = (Math.round(y!) * 1920 + Math.round(x!)) * 4;
        return [pixels[at]!, pixels[at + 1]!, pixels[at + 2]!];
      });
    };
    /** Whether every sample is mostly `colour` (red or blue) and not the other. */
    const isOnTop = (pixels: Buffer, colour: 'red' | 'blue'): boolean =>
      samples(pixels).every(([r, , b]) => (colour === 'blue' ? b! > r! + 100 : r! > b! + 100));
    const trackOf = (project: { timeline: EditTimeline }, id: string) =>
      project.timeline.video.findIndex((track) => track.clips.some((clip) => clip.id === id));
    const show = async (swap: boolean): Promise<void> => {
      await openStudioWith(
        page,
        false,
        () => undefined,
        (project) => {
          if (swap) {
            const a = trackOf(project, first.id);
            const b = trackOf(project, second.id);
            [project.timeline.video[a], project.timeline.video[b]] = [
              project.timeline.video[b]!,
              project.timeline.video[a]!,
            ];
          }
          project.inOut = { in: tight.start, out: tight.start + tight.comparison.span };
        },
      );
      await waitForPreview(page, (now) => now.ready && now.exact, 120_000);
    };
    /**
     * The frame the export wrote at the stacked pictures' moment (a frame of the video file), after
     * the whole frame has been compared with the preview's: a still frame equals the export's,
     * motion blur included.
     */
    const exportedFrame = async (): Promise<Buffer> => {
      const { unequal } = await comparePreviewWithExport(page, tight.start, tight.comparison);
      expect(unequal).toEqual([]);
      const queued = (await invoke(page, 'export.queue', {})).items.at(-1)!;
      const found = (await readdir(launched.tempDir, { recursive: true })).find(
        (name) => path.basename(name) === queued.fileName,
      );
      const frames = exportFramesDir('stacking');
      await mkdir(frames, { recursive: true });
      const png = path.join(frames, 'export.png');
      // ffmpeg gives the first frame at or after the moment it is asked for: a little before the frame's own is that frame.
      const seconds = (tight.comparison.scenarios[0]!.at - 0.4 * FRAME_MS) / 1000;
      extractFrame(path.join(launched.tempDir, found!), seconds, png);
      return rgba(await readFile(png));
    };
    await show(false);
    expect(trackOf((await savedProject(page)).project, second.id)).toBeGreaterThan(
      trackOf((await savedProject(page)).project, first.id),
    );
    expect(isOnTop(await previewPixels(page, from + 1000), 'blue'), 'blue in front, preview').toBe(
      true,
    );
    expect(isOnTop(await exportedFrame(), 'blue'), 'blue in front, export').toBe(true);
    // The two tracks change places: red is in front now.
    await show(true);
    expect(isOnTop(await previewPixels(page, from + 1000), 'red'), 'red in front, preview').toBe(
      true,
    );
    expect(isOnTop(await exportedFrame(), 'red'), 'red in front, export').toBe(true);
  }, 900_000);
});

describe('a track switched off', () => {
  // A switched-off track is saved with the project: left off, it would take its picture out of the
  // preview in every test after these, which then differs from the export for that reason alone.
  afterEach(async () => {
    await openStudioWith(
      page,
      false,
      () => undefined,
      (project) => {
        for (const track of project.timeline.video) track.disabled = false;
      },
    );
  }, 120_000);

  it('is left out of the preview and of the export alike', async () => {
    const timeline = (await savedProject(page)).project.timeline;
    const from = onFrameGrid(playStart(timeline) + 1000);
    const comparison: Comparison = {
      span: 2000,
      scenarios: [{ name: 'play without its widgets', at: 1000 }],
    };
    const tight = tightRange(from, comparison);
    const widgets = timeline.groups.find(
      (group) => group.kind === 'video' && group.name === 'Widgets',
    )!;
    await openStudioWith(
      page,
      false,
      () => undefined,
      (project) => {
        // A group holds no flag: its row switches off every track in it.
        for (const track of project.timeline.video) {
          if (track.group === widgets.id) track.disabled = true;
        }
        project.inOut = { in: tight.start, out: tight.start + tight.comparison.span };
      },
    );
    await waitForPreview(page, (now) => now.ready && now.exact, 120_000);
    const { unequal } = await comparePreviewWithExport(page, tight.start, tight.comparison);
    expect(unequal).toEqual([]);
  }, 900_000);

  it('takes away only the playfield when its track is switched off: the HUD and the background stay', async () => {
    const timeline = (await savedProject(page)).project.timeline;
    const from = onFrameGrid(playStart(timeline) + 1000);
    const comparison: Comparison = {
      span: 2000,
      scenarios: [{ name: 'the HUD without its playfield', at: 1000 }],
    };
    const tight = tightRange(from, comparison);
    await openStudioWith(
      page,
      false,
      () => undefined,
      (project) => {
        project.timeline.video.find((track) => track.id === 'playfield')!.disabled = true;
        project.inOut = { in: tight.start, out: tight.start + tight.comparison.span };
      },
    );
    await waitForPreview(page, (now) => now.ready && now.exact, 120_000);
    // The HUD is drawn: its elements have boxes in the frame on show (by their looks' keys, which
    // start with the type).
    const rects = Object.keys(await page.evaluate(() => window.__ordTestPreview!.rects()));
    for (const type of ['score', 'accuracy', 'combo'])
      expect(
        rects.some((key) => key.startsWith(`["${type}",`)),
        type,
      ).toBe(true);
    // The picture is not black: the beatmap's background is under the HUD.
    expect(await previewLevel(page, from + 1000)).toBeGreaterThan(5);
    await saveShot(page, 'preview-playfield-hidden-hud-stays');
    // The export leaves the playfield out too: the frames are the same.
    const { unequal } = await comparePreviewWithExport(page, tight.start, tight.comparison);
    expect(unequal).toEqual([]);
  }, 900_000);

  it('draws the cards over black when the Background track is switched off', async () => {
    const timeline = (await savedProject(page)).project.timeline;
    const cardAt = 2500;
    const comparison: Comparison = {
      span: 2000,
      scenarios: [{ name: 'a card without its background', at: 1000 }],
    };
    await openStudioWith(
      page,
      false,
      () => undefined,
      (project) => {
        project.timeline.video.find((track) => track.id === 'background')!.disabled = true;
        project.inOut = { in: 1500, out: 1500 + comparison.span };
      },
    );
    await waitForPreview(page, (now) => now.ready && now.exact, 120_000);
    const hiddenLevel = await previewLevel(page, cardAt);
    await saveShot(page, 'preview-background-hidden-card-on-black');
    await openStudioWith(
      page,
      false,
      () => undefined,
      (project) => {
        project.timeline.video.find((track) => track.id === 'background')!.disabled = false;
        project.inOut = { in: 1500, out: 1500 + comparison.span };
      },
    );
    await waitForPreview(page, (now) => now.ready && now.exact, 120_000);
    const shownLevel = await previewLevel(page, cardAt);
    // The card is transparent: with the picture hidden what is left is the card on black.
    expect(hiddenLevel).toBeLessThan(shownLevel);
    expect(timeline.video.find((track) => track.id === 'cards')!.clips.length).toBeGreaterThan(0);
  }, 900_000);
});
