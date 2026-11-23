// End-to-end check that what the studio's preview shows of a still frame is what an export of
// the project draws, on more than the plays of `preview.e2e.ts`: the title cards and the results
// card, a video element and one whose file is missing (the offline placeholder), and a track
// switched off with its eye (the preview and the export both leave it out).
// The user's export settings have motion blur on, so every still frame is drawn with it, at the
// export's size, as the export does.
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { PlacedElement } from '@ord/core';
import type { EditTimeline } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import { solidPng } from '../test-support/images.ts';
import { makeVideo } from './test-videos.ts';
import { onHostGpu } from '../test-support/e2e-display.ts';
import { invoke } from './launch.ts';
import { exportFramesDir, extractFrame } from './export-run.ts';
import type { LaunchedApp } from './launch.ts';
import {
  comparePreviewWithExport,
  onFrameGrid,
  playStart,
  rgba,
  previewLevel,
  previewPixels,
  waitForPreview,
} from './preview-rig.ts';
import type { Comparison } from './preview-rig.ts';
import { launchWithLongMap, openStudioWith } from './preview-setup.ts';
import { savedProject, savedProjectWhen } from './saved.ts';
import { saveShot } from './shots.ts';
import { addMediaElement } from './studio-elements.ts';

/** The time the page is given to notice a file that is gone, after its window gets the focus. */
const FOCUS_REFRESH_MS = 2000;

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

/** The frames of `comparison` in the preview and an export of the range, which must all be equal. */
async function expectSame(from: number, comparison: Comparison): Promise<void> {
  await openMarked(from, comparison.span);
  const { unequal } = await comparePreviewWithExport(page, from, comparison);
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
    // The glow of the rank letter on the results card differs by one level in a few pixels, the
    // same pixels in every run, and in a scene view made anew as in a long-lived one (so it is not
    // the view's state); the glows of the failure stamp differ the same way. All are text drawn
    // with a canvas shadow blur; what causes it is not known. That much is allowed here and
    // nowhere else. A GPU gives more of them than the software renderer does (24 and 16 pixels on
    // the one tried, none more than a level off); the export itself draws the same pixels every
    // time on both.
    await expectSame(onFrameGrid(results.start), {
      span: 4000,
      tolerance: { pixels: process.platform === 'win32' || onHostGpu() ? 100 : 4, worst: 1 },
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

describe('the preview of a frame that is already on show', () => {
  it('shows it as the export draws it after a seek to it, and not the quick picture the seek draws first', async () => {
    const timeline = (await savedProject(page)).project.timeline;
    const from = onFrameGrid(playStart(timeline) + 1000);
    const comparison: Comparison = {
      span: 2000,
      scenarios: [{ name: 'the frame on show', at: 1000 }],
    };
    await openMarked(from, comparison.span);
    // The frame is on show, drawn exactly, when the comparison asks the preview for it again: the
    // seek that asks is for the frame the preview already shows.
    await previewPixels(page, from + comparison.scenarios[0]!.at);
    const { unequal } = await comparePreviewWithExport(page, from, comparison);
    expect(unequal).toEqual([]);
    expect(render.errors).toEqual([]);
  }, 900_000);
});

describe('the preview of a clip that fades', () => {
  it('draws the fade of a clip as the export does, and the picture is dimmer while it fades in', async () => {
    const from = onFrameGrid(playStart((await savedProject(page)).project.timeline));
    await openStudioWith(
      page,
      false,
      () => undefined,
      (project) => {
        const play = project.timeline.video.find((track) => track.id === 'playfield')!;
        play.clips.find((clip) => clip.kind === 'playfield')!.fadeInMs = 1000;
        // The beatmap's picture is a clip of its own and does not fade with the play: it is left
        // out, so that how dim the picture is while it fades is the play's own.
        project.timeline.video.find((track) => track.id === 'background')!.disabled = true;
        // The HUD is a layer of its own and does not fade with the play: it is left out too.
        for (const track of project.timeline.video) {
          if (track.clips.some((clip) => clip.kind === 'element')) track.disabled = true;
        }
        project.inOut = { in: from, out: from + 3000 };
      },
    );
    await waitForPreview(page, (now) => now.ready && now.exact, 120_000);
    const { unequal } = await comparePreviewWithExport(page, from, {
      span: 3000,
      scenarios: [
        { name: 'fading in', at: 300 },
        { name: 'half faded in', at: 500 },
        { name: 'faded in', at: 1500 },
      ],
    });
    expect(unequal).toEqual([]);
    // The fade is drawn: the picture is dimmer 0.3 s into it than once it is over.
    const fading = await previewLevel(page, from + 300);
    const faded = await previewLevel(page, from + 1500);
    expect(fading).toBeGreaterThan(0);
    expect(fading).toBeLessThan(faded * 0.6);
    expect(render.errors).toEqual([]);
    // The tracks left out for the fade are drawn again for the tests after it.
    await openStudioWith(
      page,
      false,
      () => undefined,
      (project) => {
        for (const track of project.timeline.video) track.disabled = false;
      },
    );
  }, 900_000);
});

/** Where the added elements go (reference pixels): the left of the frame, below the health bar. */
const BOX = { x: 0, y: 120, width: 480, height: 270 };

/**
 * Adds the picture or video `file` in the studio from the Media tab and gives its element a box;
 * resolves to its id and the project saved with it.
 */
async function addElement(
  file: string,
): Promise<{ id: string; timeline: EditTimeline; sha: string }> {
  const id = await addMediaElement(launched, file);
  await page.evaluate((box) => {
    for (const [field, value] of [
      ['transform-x', box.x],
      ['transform-y', box.y],
      ['transform-width', box.width],
      ['transform-height', box.height],
    ] as const) {
      const input = document.querySelector(`[data-field="${field}"]`) as HTMLInputElement | null;
      if (input === null) continue;
      input.value = String(value);
      input.dispatchEvent(new Event('change'));
    }
  }, BOX);
  const saved = await savedProjectWhen(page, (project) =>
    project.project.layout.elements.some(
      (element) => element.id === id && JSON.stringify(element).includes('"rect"'),
    ),
  );
  const element = saved.project.layout.elements.find((entry: PlacedElement) => entry.id === id)!;
  return { id, timeline: saved.project.timeline, sha: String(element.options.file) };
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

  it('exports and previews the placeholder of a video whose file is missing', async () => {
    // The file is taken out of the library, as when the folder is cleaned outside the application.
    await rm(path.join(launched.dataDir, 'assets', `${videoHash}.mp4`));
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await page.waitForTimeout(FOCUS_REFRESH_MS);
    await openStudioWith(
      page,
      false,
      () => undefined,
      (project) => {
        project.inOut = { in: from, out: from + comparison.span };
      },
    );
    await waitForPreview(page, (now) => now.ready && now.exact, 120_000);
    // The export is queued (it used to be refused as a malformed request) and draws what the preview does.
    const { unequal } = await comparePreviewWithExport(page, from, comparison);
    expect(unequal).toEqual([]);
    // What is drawn in the video's box is the dark placeholder, not one of the video's colours.
    const pixels = await previewPixels(page, from + comparison.scenarios[0]!.at);
    for (const [x, y] of [
      [60, 150],
      [420, 360],
    ] as const) {
      const at = (y * 1920 + x) * 4;
      const [red, green, blue] = [pixels[at]!, pixels[at + 1]!, pixels[at + 2]!];
      expect(Math.max(red, green, blue), `(${x}, ${y})`).toBeLessThan(90);
      expect(Math.max(red, green, blue) - Math.min(red, green, blue)).toBeLessThan(30);
    }
    const warnings = (await invoke(page, 'export.queue', {})).items.at(-1)!.warnings;
    expect(warnings.join(' ')).toContain('Colours.mp4');
  }, 900_000);

  it('draws the placeholder of a picture whose file is missing as the export does', async () => {
    const png = path.join(launched.tempDir, 'banner.png');
    await writeFile(png, solidPng(64, 36, [200, 40, 40, 255]));
    const added = await addElement(png);
    // The file is taken out of the library, as when the folder is cleaned outside the application.
    await rm(path.join(launched.dataDir, 'assets', `${added.sha}.png`));
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    // The page looks at its files again when the window is focused; nothing shows when it has.
    await page.waitForTimeout(FOCUS_REFRESH_MS);
    await openStudioWith(
      page,
      false,
      () => undefined,
      (project) => {
        project.inOut = { in: from, out: from + comparison.span };
      },
    );
    await waitForPreview(page, (now) => now.ready && now.exact, 120_000);
    const { unequal } = await comparePreviewWithExport(page, from, comparison);
    expect(unequal).toEqual([]);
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
      project.timeline.video.findIndex((track) =>
        track.clips.some((clip) => clip.kind === 'element' && clip.elementId === id),
      );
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
          project.inOut = { in: from, out: from + comparison.span };
        },
      );
      await waitForPreview(page, (now) => now.ready && now.exact, 120_000);
    };
    /**
     * The frame the export wrote one second into its range (a frame of the video file), after the
     * whole frame has been compared with the preview's: a still frame equals the export's, motion
     * blur included.
     */
    const exportedFrame = async (): Promise<Buffer> => {
      const { unequal } = await comparePreviewWithExport(page, from, comparison);
      expect(unequal).toEqual([]);
      const queued = (await invoke(page, 'export.queue', {})).items.at(-1)!;
      const found = (await readdir(launched.tempDir, { recursive: true })).find(
        (name) => path.basename(name) === queued.fileName,
      );
      const frames = exportFramesDir('stacking');
      await mkdir(frames, { recursive: true });
      const png = path.join(frames, 'export.png');
      extractFrame(path.join(launched.tempDir, found!), 1, png);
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
        project.inOut = { in: from, out: from + comparison.span };
      },
    );
    await waitForPreview(page, (now) => now.ready && now.exact, 120_000);
    const { unequal } = await comparePreviewWithExport(page, from, comparison);
    expect(unequal).toEqual([]);
  }, 900_000);

  it('takes away only the playfield when its track is switched off: the HUD and the background stay', async () => {
    const timeline = (await savedProject(page)).project.timeline;
    const from = onFrameGrid(playStart(timeline) + 1000);
    const comparison: Comparison = {
      span: 2000,
      scenarios: [{ name: 'the HUD without its playfield', at: 1000 }],
    };
    await openStudioWith(
      page,
      false,
      () => undefined,
      (project) => {
        project.timeline.video.find((track) => track.id === 'playfield')!.disabled = true;
        project.inOut = { in: from, out: from + comparison.span };
      },
    );
    await waitForPreview(page, (now) => now.ready && now.exact, 120_000);
    // The HUD is drawn: its elements have boxes in the frame on show.
    const rects = await page.evaluate(() => window.__ordTestPreview!.rects());
    for (const id of ['skinScore', 'skinAccuracy', 'skinCombo'])
      expect(rects[id], id).toBeDefined();
    // The picture is not black: the beatmap's background is under the HUD.
    expect(await previewLevel(page, from + 1000)).toBeGreaterThan(5);
    await saveShot(page, 'preview-playfield-hidden-hud-stays');
    // The export leaves the playfield out too: the frames are the same.
    const { unequal } = await comparePreviewWithExport(page, from, comparison);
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
