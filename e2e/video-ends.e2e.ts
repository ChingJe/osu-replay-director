// End-to-end check of a results card that lies over the end of the play, in the running studio on
// a long synthetic map, with the export's motion blur on:
//  - End here in the toolbar moves the card to the playhead and ends every unlocked track with it,
//    in one step; it is greyed out there with the reason, and does nothing then;
//  - Behind the card dims and blurs the tracks under the card and no pixel of a picture on a track
//    above it, in the preview as in the export, and another card keeps its picture;
//  - the ruler's menu has both commands for the time under the pointer, and Start video here
//    starts the play there and leaves the intro cards.
// The tests share one launch and go on from the state the one before left.
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { clipEnd } from '@ord/core/edit';
import type { AnyClip, EditTimeline, SceneClip } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import { solidPng } from '../test-support/images.ts';
import { invoke } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import {
  comparePreviewWithExport,
  onFrameGrid,
  playStart,
  previewHash,
  previewPixels,
  tightRange,
  waitForPreview,
} from './preview-rig.ts';
import { launchWithLongMap, openStudioWith } from './preview-setup.ts';
import { savedProject } from './saved.ts';
import { saveShot } from './shots.ts';
import { addMediaElement, clickClip } from './studio-elements.ts';
import { rulerBox, savedTimeline, savedWhen, xOfTime } from './timeline-parts.ts';

let launched: LaunchedApp;
let page: Page;

const START = '.studio-tl__tools [data-studio="start-here"]';
const END = '.studio-tl__tools [data-studio="end-here"]';

const tracksOf = (timeline: EditTimeline): { id: string; clips: readonly AnyClip[] }[] => [
  ...timeline.video,
  ...timeline.audio,
];
const clipsOf = (timeline: EditTimeline): AnyClip[] =>
  tracksOf(timeline).flatMap((track) => track.clips);
/** Where the last clip of `track` ends (the map plays at the normal rate). */
const endOf = (track: { clips: readonly AnyClip[] }): number =>
  Math.max(0, ...track.clips.map((clip) => clipEnd(clip, 1)));
const cardOf = (timeline: EditTimeline, scene: SceneClip['scene']): SceneClip =>
  clipsOf(timeline).find(
    (clip): clip is SceneClip => clip.kind === 'scene' && clip.scene === scene,
  )!;

const settle = (): Promise<unknown> =>
  waitForPreview(page, (now) => now.ready && now.exact, 120_000);

/** Puts the playhead at video time `ms` with a click on the ruler. */
async function goTo(ms: number): Promise<void> {
  const ruler = await rulerBox(page);
  await page.mouse.click(await xOfTime(page, ms), ruler.y + ruler.height / 2);
  await settle();
}

/** Types `value` into the field `name` of the inspector. */
async function type(name: string, value: number): Promise<void> {
  const field = page.locator(`[data-studio="inspector"] [data-field="${name}"]`);
  await field.fill(String(value));
  await field.press('Enter');
}

beforeAll(async () => {
  ({ launched, page } = await launchWithLongMap(async (app) => {
    await invoke(app.page, 'settings.writePortable', {
      settings: { export: { video: { motionBlur: { enabled: true, frames: 4, shutter: 1 } } } },
    });
    await app.page.reload();
    await app.page.waitForSelector('#beatmap-sets, #library', { timeout: 60_000 });
  }));
  await openStudioWith(
    page,
    true,
    () => undefined,
    () => {},
  );
  await page.waitForSelector('.tl-clip');
  await settle();
}, 300_000);

afterAll(async () => {
  await launched?.close();
});

describe('ending the video at the playhead', () => {
  it('sets what is behind the results card in the inspector, on that card alone', async () => {
    const before = await savedTimeline(page);
    const intro = cardOf(before, 'beatmapCard');
    const introAt = onFrameGrid(intro.start + 2400);
    const introShown = await previewHash(page, introAt);
    await clickClip(page, cardOf(before, 'results').id);
    await type('behind-dim', 70);
    await type('behind-blur', 28);
    const after = await savedWhen(page, (t) => cardOf(t, 'results').behind?.blur === 28);
    expect(cardOf(after, 'results').behind).toEqual({ dim: 0.7, blur: 28 });
    expect(cardOf(after, 'beatmapCard')).toEqual(intro);
    expect(await previewHash(page, introAt)).toBe(introShown);
  }, 120_000);

  it('moves the card there and ends every track with it, in one step', async () => {
    const before = await savedTimeline(page);
    const card = cardOf(before, 'results');
    await goTo(playStart(before) + 10_000);
    expect(await page.getAttribute(END, 'aria-disabled')).toBeNull();
    await page.click(END);
    const after = await savedWhen(page, (t) => cardOf(t, 'results').start < card.start - 1000);
    const moved = cardOf(after, 'results');
    expect(moved.start).toBeGreaterThan(playStart(before) + 9000);
    expect(moved.duration).toBe(card.duration);
    const end = clipEnd(moved, after.clockRate);
    // Each track that ran to the end of the play or of the card before does so again.
    const reached = tracksOf(before).filter((track) => endOf(track) > card.start - 1);
    const now = new Map(tracksOf(after).map((track) => [track.id, endOf(track)]));
    expect(reached.length).toBeGreaterThan(5);
    for (const track of reached) expect(now.get(track.id), track.id).toBeCloseTo(end, 3);
    await settle();
    await saveShot(page, 'video-ends-end-here');

    expect(await page.getAttribute(END, 'aria-disabled')).toBe('true');
    expect(await page.getAttribute(END, 'data-tip')).toBe('The video already ends here');
    await page.click(END, { force: true });
    expect(await savedTimeline(page)).toEqual(after);

    await page.locator('[data-studio="timeline"]').focus();
    await page.keyboard.press('Control+z');
    const undone = await savedWhen(page, (t) => cardOf(t, 'results').start === card.start);
    expect(undone).toEqual(before);
    await page.keyboard.press('Control+Shift+z');
    expect(await savedWhen(page, (t) => cardOf(t, 'results').start === moved.start)).toEqual(after);
  }, 120_000);
});

describeWithFfmpeg('the picture under the card', () => {
  it('is dimmed and blurred, and a track above the card is not', async () => {
    const png = path.join(launched.tempDir, 'above.png');
    await writeFile(png, solidPng(64, 36, [220, 30, 30, 255]));
    const id = await addMediaElement(launched, png);
    const saved = await savedTimeline(page);
    const card = cardOf(saved, 'results');
    const rect = { x: 100, y: 700, width: 320, height: 180 };
    const at = onFrameGrid(card.start + 2500);
    const show = async (behind: SceneClip['behind']): Promise<Buffer> => {
      await openStudioWith(
        page,
        false,
        () => undefined,
        (project) => {
          for (const clip of clipsOf(project.timeline)) {
            if (clip.kind === 'scene' && clip.id === card.id) {
              delete clip.behind;
              if (behind !== undefined) clip.behind = behind;
            }
            if (clip.id === id && clip.kind === 'element') {
              clip.start = card.start;
              clip.duration = card.duration;
              clip.transform.rect = rect;
            }
          }
        },
      );
      await settle();
      return previewPixels(page, at);
    };
    const plain = await show(undefined);
    const dimmed = await show({ dim: 0.7, blur: 28 });
    let above = 0;
    let differ = 0;
    let light = 0;
    for (let i = 0; i < plain.length; i += 4) {
      const [x, y] = [(i / 4) % 1920, Math.floor(i / 4 / 1920)];
      const same = [0, 1, 2].every((c) => plain[i + c] === dimmed[i + c]);
      const inside =
        x > rect.x && x < rect.x + rect.width - 1 && y > rect.y && y < rect.y + rect.height - 1;
      if (inside && !same) above++;
      if (!inside && !same) differ++;
      if (!inside)
        light +=
          dimmed[i]! + dimmed[i + 1]! + dimmed[i + 2]! - plain[i]! - plain[i + 1]! - plain[i + 2]!;
    }
    expect(above).toBe(0);
    expect(differ).toBeGreaterThan(10_000);
    expect(light).toBeLessThan(0);
    await saveShot(page, 'video-ends-behind');
  }, 300_000);

  it('is in the export what it is in the preview', async () => {
    const card = cardOf((await savedProject(page)).project.timeline, 'results');
    const tight = tightRange(onFrameGrid(card.start), {
      span: 4000,
      scenarios: [
        { name: 'coming in', at: 200 },
        { name: 'in full', at: 2500 },
      ],
    });
    await openStudioWith(
      page,
      false,
      () => undefined,
      (project) => {
        project.inOut = { in: tight.start, out: tight.start + tight.comparison.span };
      },
    );
    await settle();
    const { unequal } = await comparePreviewWithExport(page, tight.start, tight.comparison);
    expect(unequal).toEqual([]);
  }, 600_000);
});

describe('the ruler’s menu', () => {
  const item = (name: string): string => `.menu [data-item="${name}"]`;
  const openAt = async (ms: number): Promise<void> => {
    const ruler = await rulerBox(page);
    await page.mouse.click(await xOfTime(page, ms), ruler.y + ruler.height / 2, {
      button: 'right',
    });
    await page.waitForSelector(item('start-here'));
  };

  it('greys out both before the play, with the reason, as the buttons are', async () => {
    const before = await savedTimeline(page);
    await goTo(1000);
    await openAt(1000);
    for (const name of ['start-here', 'end-here']) {
      expect(await page.getAttribute(item(name), 'aria-disabled'), name).toBe('true');
      expect(await page.getAttribute(item(name), 'data-tip'), name).toBe(
        'Move the playhead into the play',
      );
    }
    await page.keyboard.press('Escape');
    for (const button of [START, END]) {
      expect(await page.getAttribute(button, 'data-tip')).toBe('Move the playhead into the play');
    }
    expect(await savedTimeline(page)).toEqual(before);
  });

  it('starts the video at the time under the pointer, and leaves the intro cards', async () => {
    const before = await savedTimeline(page);
    const play = clipsOf(before).find((clip) => clip.kind === 'playfield')!;
    await openAt(play.start + 4000);
    await page.click(item('start-here'));
    const after = await savedWhen(
      page,
      (t) => cardOf(t, 'results').start < cardOf(before, 'results').start - 1000,
    );
    const now = clipsOf(after).find((clip) => clip.id === play.id)!;
    if (play.kind !== 'playfield' || now.kind !== 'playfield') throw new Error('no play');
    expect(now.start).toBe(play.start);
    expect(now.inPoint - play.inPoint).toBeGreaterThan(3500);
    for (const scene of ['playerCard', 'beatmapCard'] as const) {
      expect(cardOf(after, scene)).toEqual(cardOf(before, scene));
    }
  });
});
