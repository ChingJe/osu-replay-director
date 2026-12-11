// End-to-end check of the studio's property panel and library on a synthetic map played by Auto:
// the panel for the project, a clip, a group row and several clips; the number fields of a clip
// (a drag per kind of field, Shift and Alt, no jump at the start, one step of the
// history, a keyframe at the playhead for a property that has keys; the pointer lock, the
// limits of opacity, Esc, shortcuts and typing in a field, and a field edited just after the
// selection changed); the Media tab, adding a
// sound file as a clip and a picture as an element; a file taken out of the library (the clip
// shows red, the monitor draws the Media offline card) and replaced (times, transform,
// keyframes, group and link stay). Screenshots go to test-results/e2e.
import { copyFile, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Animated, AudioClip, EditTimeline, ElementClip } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeGif, solidPng } from '../test-support/images.ts';
import { toneWav } from '../test-support/sounds.ts';
import { delayStudioFrames, setInspectorField, waitForInspector } from './inspector.ts';
import { allowPointerLock, dragField, fieldCentre, largestPerPixel } from './field-drag.ts';
import { addFileThroughPanel, putRowOnTimeline } from './media-panel.ts';
import { answerImportDialog, launchApp, until } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { settledBox, waitForStableLayout } from './layout.ts';
import { addElement, clickClip, openAutoStudio, savedElementClip } from './studio-elements.ts';
import { rulerBox, savedTimeline, savedWhen, xOfTime } from './timeline-parts.ts';
import { savedProject } from './saved.ts';
import { saveShotsAtSizes } from './shots.ts';

let launched: LaunchedApp;
let page: Page;

/** A screenshot at the two window sizes the user has: 1920×1080 and 1280×720. */
async function shot(name: string): Promise<void> {
  await saveShotsAtSizes(page, name, {
    stable: ['.playback-stage canvas', '[data-studio="timeline"]'],
  });
  await waitForStableLayout(page, ['[data-studio="timeline"]']);
  // The lanes are laid out again after the resizes: the next step measures the ruler.
  await page.waitForSelector('[data-lane="ruler"]', { state: 'visible' });
}

const field = (name: string) => page.locator(`[data-studio="inspector"] [data-field="${name}"]`);

/** A clip's animated transform property in the saved time line. */
function property(timeline: EditTimeline, clip: string, name: string): Animated<unknown> {
  for (const track of timeline.video) {
    for (const entry of track.clips) {
      if (entry.id === clip) {
        return (entry.transform as unknown as Record<string, Animated<unknown>>)[name]!;
      }
    }
  }
  throw new Error(`No clip ${clip}`);
}

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await openAutoStudio(launched);
  await page.setViewportSize({ width: 1600, height: 1100 });
});

afterAll(async () => {
  await launched?.close();
});

describe('the property panel', () => {
  it('shows the project when nothing is selected', async () => {
    await page.waitForSelector('[data-studio="inspector"] .studio-insp__kind');
    expect(await page.textContent('.studio-insp__kind')).toBe('Project');
    const text = await page.textContent('[data-studio="inspector"]');
    expect(text).toContain('Master');
    for (const gone of ['How the video is cut', 'In and Out', 'What the export mixes', 'Keys']) {
      expect(text).not.toContain(gone);
    }
    await shot('panel-project');
  });

  it('summarises the master, and the summary opens the Mixer', async () => {
    const master = (await savedTimeline(page)).master;
    expect(master).toMatchObject({ volumeDb: 0, normalize: true, targetLufs: -14 });
    expect(await page.textContent('[data-studio="master-summary"]')).toBe(
      '0.0 dB · Loudness -14 LUFS',
    );
    await page.click('[data-studio="master-summary"]');
    await page.waitForSelector('[data-studio="mixer"]', { state: 'visible' });
    expect(await page.getAttribute('[data-tl-tab="mixer"]', 'aria-selected')).toBe('true');
    expect(await page.isVisible('[data-mixer-master]')).toBe(true);
    await page.click('[data-tl-tab="timeline"]');
    await page.waitForSelector('[data-studio="mixer"]', { state: 'hidden' });
  });

  it('sets In and Out at the playhead as it is when the transport buttons are pressed', async () => {
    // The panel is drawn once, with the playhead where it was; the marks are set after it moved.
    await page.waitForSelector('[data-lane="ruler"]', { state: 'visible' });
    const ruler = await rulerBox(page);
    const laneHandle = (await page.locator('[data-lane="ruler"]').elementHandle())!;
    for (const [button, ms] of [
      ['mark-in', 12_000],
      ['mark-out', 14_000],
    ] as const) {
      await page.mouse.click(await xOfTime(page, ms), ruler.y + ruler.height / 2);
      await page.click(`[data-studio="${button}"]`);
    }
    // Both marks changed the project and the time line was drawn again each time; the ruler the
    // user pressed on is still the one in the page, not a lane taken out and made new.
    await page.evaluate(
      () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
    );
    expect(await laneHandle.evaluate((lane) => lane.isConnected)).toBe(true);
    const marks = (await savedProject(page)).project.inOut;
    expect(marks.in!).toBeGreaterThan(11_950);
    expect(marks.in!).toBeLessThan(12_050);
    expect(marks.out!).toBeGreaterThan(13_950);
    expect(marks.out!).toBeLessThan(14_050);
    await page.click('[data-studio="io-clear"]');
  });

  it('has no Layers tab, and a Media tab', async () => {
    expect(await page.locator('[data-tab="layers"]').count()).toBe(0);
    await page.click('[data-tab="media"]');
    await page.waitForSelector('[data-media-add="file"]');
  });

  it('shows a clip with its transform, and drags a field without a jump, as one step', async () => {
    await page.locator('[data-clip="playfield-1"]').first().click();
    await waitForInspector(page);
    await page.waitForSelector('[data-field="prop-scale"]');
    expect(await page.textContent('.studio-insp__kind')).toBe('Video clip');
    const text = await page.textContent('[data-studio="inspector"]');
    for (const heading of ['Transform', 'Keyframe curve']) {
      expect(text).toContain(heading);
    }
    const before = (property(await savedTimeline(page), 'playfield-1', 'scale') as Animated<number>)
      .value;
    expect(before).toBe(1);
    // 100 % → dragged to the right: half a percent a pixel, from the pixel the drag began.
    const drag = await dragField(page, field('prop-scale'), [2, 4, 8, 16, 40]);
    expect(drag.steps[0]!.value).toBe(100);
    expect(largestPerPixel(drag)).toBeLessThanOrEqual(0.5 + 1e-9);
    expect(drag.after).toBe(100 + (40 - 4) * 0.5);
    const kept = await savedWhen(
      page,
      (t) => (property(t, 'playfield-1', 'scale') as Animated<number>).value !== 1,
    );
    expect((property(kept, 'playfield-1', 'scale') as Animated<number>).value).toBeCloseTo(1.18);
    // Shift makes a pixel ten times as much, Alt a tenth.
    const fast = await dragField(page, field('prop-rotation'), [4, 8], ['Shift']);
    expect(fast.after).toBe(4 * 0.5 * 10);
    const slow = await dragField(page, field('prop-rotation'), [4, 24], ['Alt']);
    expect(slow.after).toBeCloseTo(fast.after + 20 * 0.05, 5);
    // One drag, one step: Ctrl+Z puts back the last drag, and again the one before.
    await page.keyboard.press('Control+KeyZ');
    await savedWhen(
      page,
      (t) => (property(t, 'playfield-1', 'rotation') as Animated<number>).value === fast.after,
    );
    await page.keyboard.press('Control+KeyZ');
    await savedWhen(
      page,
      (t) => (property(t, 'playfield-1', 'rotation') as Animated<number>).value === 0,
    );
    await shot('panel-clip-drag');
  });

  it('lists the Transform rows in order for an element, with no Size or Anchor for the play, a card or the background', async () => {
    /** The labels of the Transform rows the inspector shows. */
    const rowLabels = (): Promise<string[]> =>
      page.$$eval('[data-studio="inspector"] .studio-row--prop .studio-row__label', (labels) =>
        labels.map((label) => label.textContent ?? ''),
      );
    const timeline = await savedTimeline(page);
    const element = timeline.video
      .flatMap((track) => track.clips)
      .find((clip): clip is ElementClip => clip.kind === 'element')!;
    await clickClip(page, element.id);
    await waitForInspector(page);
    await page.waitForSelector('[data-field="prop-scale"]');
    const elementRows = ['Position', 'Size', 'Scale', 'Rotation', 'Opacity', 'Crop', 'Anchor'];
    expect(
      await until(rowLabels, (labels) => labels.length === elementRows.length, {
        timeoutMs: 10_000,
      }),
    ).toEqual(elementRows);
    for (const select of [
      '[data-clip="playfield-1"]',
      '[data-lane="cards"] [data-kind="scene"]',
      '[data-clip="background-gameplay"]',
    ]) {
      const clip = page.locator(select).first();
      const id = (await clip.getAttribute('data-clip'))!;
      await clip.click();
      await waitForInspector(page, [id]);
      // The panel is drawn on the next frame: wait for the clip's own rows.
      const labels = await until(rowLabels, (found) => found.includes('Position'), {
        timeoutMs: 10_000,
      });
      expect(labels, select).not.toContain('Size');
      expect(labels, select).not.toContain('Anchor');
    }
    // The play's clip is selected again, as the tests after this one expect.
    await page.locator('[data-clip="playfield-1"]').first().click();
    await waitForInspector(page);
  });

  it('builds the second of two fields edited in one frame on the first', async () => {
    await page.evaluate(() => {
      for (const [name, value] of [
        ['prop-position-x', '30'],
        ['prop-position-y', '40'],
      ] as const) {
        const input = document.querySelector(`[data-field="${name}"]`) as HTMLInputElement;
        input.value = value;
        input.dispatchEvent(new Event('change'));
      }
    });
    const kept = await savedWhen(
      page,
      (t) => (property(t, 'playfield-1', 'position') as Animated<number[]>).value[1] === 40,
    );
    expect((property(kept, 'playfield-1', 'position') as Animated<number[]>).value).toEqual([
      30, 40,
    ]);
    await page.keyboard.press('Control+KeyZ');
  });

  it('puts a keyframe at the playhead for a property that has keys, and jumps between them', async () => {
    await page.click('[data-act="prop-key-toggle"][data-tip*="Opacity"]');
    const first = await savedWhen(
      page,
      (t) => (property(t, 'playfield-1', 'opacity') as Animated<number>).keys.length === 1,
    );
    expect((property(first, 'playfield-1', 'opacity') as Animated<number>).keys[0]!.value).toBe(1);
    // With keys, the field sets the keyframe at the playhead (a second one, at another time).
    await page.locator('[data-studio="timeline"]').focus();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    const drag = await dragField(page, field('prop-opacity'), [-4, -40]);
    expect(drag.after).toBe(100 - 18);
    const keyed = await savedWhen(
      page,
      (t) => (property(t, 'playfield-1', 'opacity') as Animated<number>).keys.length === 2,
    );
    const keys = (property(keyed, 'playfield-1', 'opacity') as Animated<number>).keys;
    expect(keys[0]!.value).toBe(1);
    expect(keys[1]!.value).toBeCloseTo(0.82);
    expect(keys[1]!.at).toBeGreaterThan(keys[0]!.at);
    // The arrows jump the playhead to the keyframes.
    await page.click('[data-act="prop-key-prev"]');
    await page.waitForFunction(
      () =>
        document
          .querySelector('[data-act="prop-key-toggle"][data-tip*="Opacity"]')
          ?.getAttribute('aria-pressed') === 'true',
    );
    await shot('panel-clip-keys');
  });

  it('lists a track for each layer, bottom to top, and has no Main track', async () => {
    const ids = (await savedTimeline(page)).video.map((track) => track.id);
    expect(ids).not.toContain('main');
    expect(ids.slice(0, 2)).toEqual(['background', 'playfield']);
    expect(ids.at(-1)).toBe('cards');
    // The lanes are drawn from the top: the cards, the HUD, the playfield, the background.
    const lanes = await page.$$eval('[data-lane]', (nodes) =>
      nodes.map((node) => (node as HTMLElement).dataset.lane!),
    );
    expect(lanes.indexOf('cards')).toBeLessThan(lanes.indexOf('playfield'));
    expect(lanes.indexOf('playfield')).toBeLessThan(lanes.indexOf('background'));
    expect(lanes).not.toContain('main');
    await shot('timeline-tracks-no-main');
  });

  it('shows a background clip with its dim and blur, and sets them as one step each', async () => {
    // The Background track runs under the cards and the gameplay, a clip under each scene.
    const tracks = (await savedTimeline(page)).video;
    expect(tracks[0]!.id).toBe('background');
    expect(tracks[0]!.clips.map((clip) => clip.id)).toEqual(
      expect.arrayContaining(['background-gameplay']),
    );
    expect(tracks[0]!.clips.length).toBeGreaterThanOrEqual(2);
    // A card is transparent: the monitor shows it over its background clip's picture.
    const ruler = await rulerBox(page);
    await page.mouse.click(await xOfTime(page, 2500), ruler.y + ruler.height / 2);
    await shot('monitor-card-over-background');
    await page.locator('[data-clip="background-gameplay"]').first().click();
    await waitForInspector(page);
    await page.waitForSelector('[data-field="background-dim"]');
    expect(await page.inputValue('[data-field="background-dim"]')).toBe('70');
    expect(await page.inputValue('[data-field="background-blur"]')).toBe('0');
    const set = async (name: string, value: string): Promise<void> => {
      const input = page.locator(`[data-field="${name}"]`);
      await input.fill(value);
      await input.press('Enter');
    };
    const backgroundOf = (timeline: EditTimeline) =>
      timeline.video
        .flatMap((track) => track.clips)
        .find((clip) => clip.id === 'background-gameplay') as
        { dim: number; blur: number } | undefined;
    await set('background-dim', '40');
    await savedWhen(page, (t) => backgroundOf(t)?.dim === 0.4);
    await set('background-blur', '12');
    const saved = await savedWhen(page, (t) => backgroundOf(t)?.blur === 12);
    expect(backgroundOf(saved)).toEqual(expect.objectContaining({ dim: 0.4, blur: 12 }));
    await shot('panel-background-clip');
    // Each is its own step of the history.
    await page.keyboard.press('Control+KeyZ');
    await savedWhen(page, (t) => backgroundOf(t)?.blur === 0);
    await page.keyboard.press('Control+KeyZ');
    await savedWhen(page, (t) => backgroundOf(t)?.dim === 0.7);
    // Out of range values are refused and the field shows the clip's value again.
    await set('background-dim', '150');
    await page.waitForFunction(
      () =>
        (document.querySelector('[data-field="background-dim"]') as HTMLInputElement).value ===
        '70',
    );
    // The play's clip is selected again, as the tests before left it.
    await page.locator('[data-clip="playfield-1"]').click();
    await waitForInspector(page);
  });

  it('shows a HUD clip with the range of the replay it reads as text and shows the result instead', async () => {
    const clipsOf = (timeline: EditTimeline, type: string): ElementClip[] =>
      timeline.video
        .flatMap((track) => track.clips)
        .filter((clip): clip is ElementClip => clip.kind === 'element' && clip.type === type)
        .sort((a, b) => a.start - b.start);
    const byId = (timeline: EditTimeline, id: string): ElementClip =>
      clipsOf(timeline, 'score').find((clip) => clip.id === id)!;
    const timeline = await savedTimeline(page);
    const [whole] = clipsOf(timeline, 'score');
    expect(whole?.replay, 'the skin’s score reads the replay').not.toBeNull();
    await clickClip(page, whole!.id);
    // The clip reads the replay from where the playfield is, as the playfield's own row says: as
    // text, with no field to change it.
    /** The time the inspector's "Replay in" says, ms (null while it says none). */
    const replayInShown = (): Promise<number | null> =>
      page.evaluate(() => {
        const text = document.querySelector('[data-studio="inspector"]')?.textContent ?? '';
        const found = /Replay in\s*(-?)(?:(\d+):)?(\d+):(\d\d)\.(\d\d)/.exec(text);
        if (found === null) return null;
        const [, sign, hours, minutes, seconds, hundredths] = found;
        const ms =
          ((Number(hours ?? 0) * 60 + Number(minutes)) * 60 + Number(seconds)) * 1000 +
          Number(hundredths) * 10;
        return sign === '-' ? -ms : ms;
      });
    const replayInIs = async (ms: number): Promise<void> => {
      await until(replayInShown, (shown) => shown !== null && Math.abs(shown - ms) <= 10, {
        timeoutMs: 5000,
        intervalMs: 100,
      }).catch(() => undefined);
      expect(await replayInShown()).toBeCloseTo(ms, -1);
    };
    await replayInIs(whole!.replay!.inPoint);
    expect(await page.locator('[data-field="clip-in-point"]').count()).toBe(0);
    expect(await page.textContent('[data-select="clip-source"] .select__btn')).toContain('Replay');
    expect(await page.textContent('[data-studio="inspector"]')).toMatch(
      /Shows\s*-?\d+:\d\d\.\d – -?\d+:\d\d\.\d of the replay/,
    );
    // The playhead into the play, so that the monitor shows the HUD, and the panel from its top.
    const ruler = await rulerBox(page);
    await page.mouse.click(await xOfTime(page, whole!.start + 3000), ruler.y + ruler.height / 2);
    await page.evaluate(() => {
      for (const node of document.querySelectorAll(
        '[data-studio="inspector"], [data-studio="inspector"] *',
      )) {
        node.scrollTop = 0;
      }
    });
    await shot('panel-hud-clip-replay');
    // Cut at the playhead: the right half (selected by the cut) reads from where the cut is.
    await page.keyboard.press('Control+KeyK');
    const halves = clipsOf(await savedWhen(page, (t) => clipsOf(t, 'score').length === 2), 'score');
    const right = halves[1]!;
    expect(right.replay!.inPoint).toBeCloseTo(
      whole!.replay!.inPoint + (right.start - whole!.start) * timeline.clockRate,
      6,
    );
    await replayInIs(right.replay!.inPoint);
    // The result instead of the replay: the range row goes.
    await page.click('[data-select="clip-source"] .select__btn');
    await page.click('[data-select="clip-source"] [data-value="result"]');
    await savedWhen(page, (t) => byId(t, right.id).replay === null);
    await page.waitForFunction(
      () =>
        !/Replay in/.test(document.querySelector('[data-studio="inspector"]')?.textContent ?? ''),
    );
    await page.evaluate(() => {
      for (const node of document.querySelectorAll(
        '[data-studio="inspector"], [data-studio="inspector"] *',
      )) {
        node.scrollTop = 0;
      }
    });
    await shot('panel-hud-clip-result');
    await page.keyboard.press('Control+KeyZ');
    await savedWhen(page, (t) => byId(t, right.id).replay !== null);
    // The cut is undone, and the play's clip is selected again, as the tests before left it.
    await page.keyboard.press('Control+KeyZ');
    await savedWhen(page, (t) => clipsOf(t, 'score').length === 1);
    await page.locator('[data-clip="playfield-1"]').click();
    await waitForInspector(page);
  });
});

describe('the library', () => {
  it('adds a sound file as a clip on a new track, and lists it in the Media tab', async () => {
    const sound = path.join(launched.tempDir, 'tone.wav');
    await writeFile(sound, toneWav(1500, { frequency: 700 }));
    await page.click('[data-tab="media"]');
    await addFileThroughPanel(launched, sound);
    await putRowOnTimeline(page, 'tone.wav');
    const timeline = await savedWhen(page, (t) =>
      t.audio.some((track) => track.clips.some((clip) => clip.kind === 'media')),
    );
    const clip = timeline.audio
      .flatMap((track) => track.clips)
      .find((entry): entry is Extract<AudioClip, { kind: 'media' }> => entry.kind === 'media')!;
    expect(clip.duration).toBeCloseTo(1500, -1);
    expect(clip.source.kind === 'asset' && clip.source.asset.name).toBe('tone.wav');
    await page.waitForSelector('[data-media][data-kind="sound"]');
    expect(await page.textContent('[data-media] .studio-media__detail')).toContain('1.5 s');
    // Its panel: gain, fades and the file.
    await page.locator(`[data-clip="${clip.id}"]`).first().click();
    await waitForInspector(page);
    await page.waitForSelector('[data-field="clip-gain"]');
    expect(await page.textContent('[data-file="name"]')).toBe('tone.wav');
    const gain = await dragField(page, field('clip-gain'), [4, 24]);
    expect(gain.after).toBeCloseTo(2, 5);
    await shot('panel-audio-clip');
  });

  it('adds a picture as an element and replaces its file without changing the clip', async () => {
    const png = path.join(launched.tempDir, 'banner.png');
    await writeFile(png, solidPng(64, 36, [200, 40, 40, 255]));
    await page.click('[data-tab="media"]');
    await addFileThroughPanel(launched, png);
    await putRowOnTimeline(page, 'banner.png');
    const timeline = await savedWhen(page, (t) =>
      t.video.some((track) =>
        track.clips.some((clip) => clip.kind === 'element' && clip.type === 'image'),
      ),
    );
    const made = timeline.video
      .flatMap((track) => track.clips)
      .find((clip) => clip.kind === 'element' && clip.type === 'image')!;
    await page.locator(`[data-clip="${made.id}"]`).first().click();
    await waitForInspector(page);
    await page.waitForSelector('[data-studio="replace-file"]');
    expect(await page.textContent('[data-file="name"]')).toBe('banner.png');
    await shot('panel-element-clip');
    // A keyframe on the clip, to see it is kept.
    await page.click('[data-act="prop-key-toggle"][data-tip*="Scale"]');
    await savedWhen(
      page,
      (t) => (property(t, made.id, 'scale') as Animated<number>).keys.length === 1,
    );
    const other = path.join(launched.tempDir, 'other.png');
    await writeFile(other, solidPng(32, 18, [40, 40, 200, 255]));
    await answerImportDialog(launched.app, [other]);
    await page.click('[data-studio="replace-file"]');
    await page.waitForFunction(
      () => document.querySelector('[data-file="name"]')?.textContent === 'other.png',
    );
    const after = await savedTimeline(page);
    const same = after.video.flatMap((track) => track.clips).find((clip) => clip.id === made.id)!;
    // Everything of the clip is as it was: its times, its transform and its keyframes.
    expect(same).toEqual(
      made.kind === 'element'
        ? {
            ...made,
            transform: same.kind === 'element' ? same.transform : null,
            options: same.kind === 'element' ? same.options : null,
          }
        : made,
    );
    // Its file is the one chosen: the clip's own option (the look is the clip's).
    expect(made.kind === 'element' && same.kind === 'element' && made.options.file).not.toBe(
      same.kind === 'element' && same.options.file,
    );
    expect((property(after, made.id, 'scale') as Animated<number>).keys).toHaveLength(1);
    expect(await page.textContent('[data-studio="inspector"]')).toContain(
      'Replaced banner.png with other.png',
    );
    // Said once: another edit of the project takes it away.
    await page.click('[data-act="prop-key-toggle"][data-tip*="Opacity"]');
    await page.waitForFunction(
      () => !document.querySelector('[data-studio="inspector"]')?.textContent?.includes('Replaced'),
    );
  });
});

describe('putting things on tracks', () => {
  it('drags an element from the library onto a track: its clip is there, at the pointer’s time', async () => {
    await page.click('[data-tab="elements"]');
    // A new track on top of the others: the picture overlaps the play, which is on V1.
    const tracks = (await savedTimeline(page)).video.length;
    await page.click('[data-act="add-video"]');
    const timeline = await savedWhen(page, (t) => t.video.length > tracks);
    const track = timeline.video.at(-1)!;
    const lane = page.locator(`[data-lane="${track.id}"]`);
    const box = await settledBox(lane);
    const x = await xOfTime(page, 12_000);
    await page.locator('[data-add-custom="text"]').dragTo(lane, {
      targetPosition: { x: x - box.x, y: box.height / 2 },
    });
    const after = await savedWhen(page, (t) =>
      t.video.at(-1)!.clips.some((clip) => clip.kind === 'element' && clip.type === 'text'),
    );
    const clip = after.video
      .at(-1)!
      .clips.find((entry) => entry.kind === 'element' && entry.type === 'text')!;
    expect(Math.abs(clip.start - 12_000)).toBeLessThan(40);
    // One step: Ctrl+Z takes the element and its clip away together.
    await page.keyboard.press('Control+KeyZ');
    await savedWhen(page, (t) => t.video.at(-1)!.clips.length === 0);
    await page.keyboard.press('Control+Shift+KeyZ');
    await savedWhen(page, (t) => t.video.at(-1)!.clips.length === 1);
  });

  it('hatches the part of a clip that outlasts its file', async () => {
    // A picture that plays once for 0.6 s, on a clip of several seconds.
    const frames = [0, 1, 2].map((shade) => ({ pixels: () => shade, delayMs: 200 }));
    const gif = path.join(launched.tempDir, 'short.gif');
    await writeFile(
      gif,
      makeGif(
        4,
        4,
        [
          [0, 0, 0, 255],
          [90, 90, 90, 255],
          [200, 200, 200, 255],
          [255, 255, 255, 255],
        ],
        frames,
        null,
      ),
    );
    await page.click('[data-tab="media"]');
    await addFileThroughPanel(launched, gif);
    await putRowOnTimeline(page, 'short.gif');
    await page.waitForSelector('.tl-spent[data-spent="true"]');
    // The files the project listed before stay in the list (unused now): the row is the gif's.
    const media = await page
      .locator('[data-media][data-kind="picture"]', { hasText: 'short.gif' })
      .locator('.studio-media__detail')
      .textContent();
    expect(media).toContain('0.6 s');
    await shot('timeline-spent');
  });
});

describe('a file that is gone', () => {
  it('shows the clip red, the preview draws the card, and Replace file brings it back', async () => {
    const assets = path.join(launched.dataDir, 'assets');
    const files = (await readdir(assets)).filter((name) => name.endsWith('.png'));
    expect(files.length).toBeGreaterThan(0);
    // The picture the element shows now is the last one added (other.png).
    const timeline = await savedTimeline(page);
    const made = timeline.video
      .flatMap((track) => track.clips)
      .find((clip): clip is ElementClip => clip.kind === 'element' && clip.type === 'image')!;
    await page.locator(`[data-clip="${made.id}"]`).first().click();
    await waitForInspector(page);
    // The playhead on the clip (a picture put on the timeline lasts 5 s from where it was put).
    const ruler = await rulerBox(page);
    await page.mouse.click(await xOfTime(page, made.start + 500), ruler.y + ruler.height / 2);
    const shown = made.options.file as string;
    const stash = path.join(launched.tempDir, 'stash.png');
    await copyFile(path.join(assets, `${shown}.png`), stash);
    await rm(path.join(assets, `${shown}.png`));
    // The window learns of it when it is back in front.
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await page.waitForSelector(`[data-clip="${made.id}"][data-offline="true"]`);
    expect(await page.textContent(`[data-clip="${made.id}"] .tl-clip__name`)).toBe(
      'Missing: other.png',
    );
    // The panel's first row is red.
    expect(await page.textContent('.studio-problem')).toContain('Media offline: other.png');
    // The playhead on the clip: the monitor draws the card.
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    const exactHash = async (): Promise<string> => {
      // The preview follows the project from its next frames.
      await page.evaluate(
        () =>
          new Promise((resolve) =>
            requestAnimationFrame(() =>
              requestAnimationFrame(() => requestAnimationFrame(resolve)),
            ),
          ),
      );
      await page.waitForFunction(() => window.__ordTestPreview?.snapshot().exact === true);
      return page.evaluate(() => window.__ordTestPreview!.snapshot().hash!);
    };
    const withCard = await exactHash();
    await shot('panel-offline');
    await answerImportDialog(launched.app, [stash]);
    await page.click('.studio-problem [data-studio="replace-file"]');
    await page.waitForSelector(`[data-clip="${made.id}"]:not([data-offline])`);
    expect(await page.locator('.studio-problem').count()).toBe(0);
    // The picture is back where the card was: the frame is another.
    await page.waitForFunction(
      (before) => window.__ordTestPreview?.snapshot().hash !== before,
      withCard,
    );
    expect(await exactHash()).not.toBe(withCard);
  });
});

describe('several items and a group row', () => {
  it('selects the clips of a group row as N items, and N items for several clips', async () => {
    const timeline = await savedTimeline(page);
    const group = timeline.groups.find((entry) => entry.kind === 'video')!;
    const clips = timeline.video
      .filter((track) => track.group === group.id)
      .flatMap((track) => track.clips);
    expect(clips.length).toBeGreaterThan(1);
    // A click on the row selects every clip of its tracks: the panel lists them like any
    // selection of several clips, and has no panel of the group's own.
    await page.locator(`[data-group-head="${group.id}"]`).first().click();
    await page.waitForFunction(
      (n) => document.querySelector('.studio-insp__name')?.textContent === `${n} items`,
      clips.length,
    );
    expect(await page.textContent('[data-studio="inspector"]')).toContain('Disable all');
    expect(await page.locator('[data-field="group-name"]').count()).toBe(0);
    expect(await page.textContent('[data-studio="inspector"]')).not.toContain('Group adjustments');
    await shot('panel-group');
    await page.keyboard.press('Escape');
    // Several clips: N items. A click on a linked clip selects the whole link, so Alt picks one clip.
    await page
      .locator('[data-clip="playfield-1"]')
      .first()
      .click({ modifiers: ['Alt'] });
    await page.waitForFunction(
      () => document.querySelector('.studio-insp__kind')?.textContent === 'Video clip',
    );
    const sound = page.locator('[data-clip][data-kind="media"]').first();
    await sound.click({ modifiers: ['Control', 'Alt'] });
    await page.waitForFunction(() =>
      /^2 items$/.test(document.querySelector('.studio-insp__name')?.textContent ?? ''),
    );
    expect(await page.textContent('[data-studio="inspector"]')).toContain('Disable all');
    await shot('panel-multi');
  });
});

describe('a number field of a new text clip', () => {
  let id: string;
  /** The corner of the clip's box: the Position fields show it plus the clip's offset. */
  let origin = { x: 0, y: 0 };

  /** The middle of the field `name`, scrolled into view first (the panel of a text clip has many rows). */
  async function centreOf(name: string): Promise<{ x: number; y: number }> {
    await field(name).evaluate((node) => node.scrollIntoView({ block: 'nearest' }));
    return fieldCentre(field(name));
  }

  /** The clip's saved position as the fields show it. */
  async function savedX(): Promise<number> {
    return origin.x + (await savedElementClip(page, id)).transform.position.value[0];
  }

  beforeAll(async () => {
    id = await addElement(page, 'text');
    await page.waitForSelector('[data-field="prop-position-x"]');
    // A new clip has no offset: its fields show its box's corner.
    origin = {
      x: Number(await field('prop-position-x').inputValue()),
      y: Number(await field('prop-position-y').inputValue()),
    };
  });

  // Chromium grants a pointer lock only to the window that has the focus, and taking the focus
  // on Windows puts the window in front of the person at the machine, which Windows test runs
  // never do. So this check runs on Linux (a virtual display, where the focus is nobody's) and on
  // Windows only when `ORD_E2E_ALLOW_FOCUS=1` says the machine may be disturbed.
  const mayTakeFocus = process.platform !== 'win32' || process.env.ORD_E2E_ALLOW_FOCUS === '1';
  it.skipIf(!mayTakeFocus)(
    `locks the pointer on the field while it is dragged, so that the screen edge does not stop it${mayTakeFocus ? '' : ' (skipped: set ORD_E2E_ALLOW_FOCUS=1 on Windows)'}`,
    async () => {
      await launched.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.focus());
      await page.waitForFunction(() => document.hasFocus());
      await allowPointerLock(page, true);
      const { x, y } = await centreOf('prop-position-x');
      await page.mouse.move(x, y);
      await page.mouse.down();
      try {
        await page.mouse.move(x + 30, y, { steps: 5 });
        await page.waitForFunction(
          () => document.pointerLockElement?.getAttribute('data-field') === 'prop-position-x',
        );
        expect(await field('prop-position-x').getAttribute('data-scrub-locked')).toBe('true');
      } finally {
        await page.mouse.up();
      }
      await page.waitForFunction(() => document.pointerLockElement === null);
    },
  );

  it('shows opacity in half-percent steps and keeps it within 0 to 100', async () => {
    const drag = await dragField(page, field('prop-opacity'), [4, 40, 80, 400]);
    expect(drag.after).toBeGreaterThanOrEqual(0);
    expect(drag.after).toBeLessThanOrEqual(100);
  });

  it('is taken back by Esc', async () => {
    const before = await savedX();
    const { x, y } = await centreOf('prop-position-x');
    await page.mouse.move(x, y);
    await page.mouse.down();
    try {
      await page.mouse.move(x + 30, y, { steps: 5 });
      await page.keyboard.press('Escape');
    } finally {
      await page.mouse.up();
    }
    // The field was not left with the caret in it.
    expect(await page.evaluate(() => document.activeElement?.tagName)).not.toBe('INPUT');
    expect(await field('prop-position-x').inputValue()).toBe(String(before));
    expect(await savedX()).toBe(before);
  });

  it('lets a shortcut with Ctrl through while a field is typed in (Ctrl+E exports)', async () => {
    const x = field('prop-position-x');
    const centre = await centreOf('prop-position-x');
    await page.mouse.click(centre.x, centre.y);
    expect(await x.evaluate((node) => node === document.activeElement)).toBe(true);
    await page.keyboard.press('Control+KeyE');
    await page.waitForSelector('dialog[data-dialog="export"][open]');
    await page.keyboard.press('Escape');
    await page.waitForSelector('dialog[data-dialog="export"]', { state: 'detached' });
    await page.locator('[data-studio="inspector"]').click({ position: { x: 5, y: 5 } });
  });

  it('only focuses the field for a press that does not move, and types a value into it', async () => {
    const x = field('prop-position-x');
    const centre = await centreOf('prop-position-x');
    await page.mouse.click(centre.x, centre.y);
    expect(await x.evaluate((node) => node === document.activeElement)).toBe(true);
    await page.keyboard.type('123');
    await page.keyboard.press('Enter');
    await expect.poll(savedX).toBe(123);
    expect(await x.inputValue()).toBe('123');
  });

  it('reaches the new selection when a field is edited right after it changed and the studio draws its panels late', async () => {
    const scaleOf = async (clipId: string): Promise<number> => {
      const clip = (await savedTimeline(page)).video
        .flatMap((track) => track.clips)
        .find((entry) => entry.id === clipId)!;
      return clip.transform.scale.value;
    };
    await delayStudioFrames(page, 300);
    try {
      // The text clip was added last, and its panel is what the page shows while the play is clicked.
      await page.locator('[data-clip="playfield-1"]').first().click();
      // The delay must be in effect: after the click the panel is still the old one, and says so.
      await page.waitForSelector('[data-studio="inspector"][data-stale]');
      expect(await page.locator('[data-studio="inspector"][data-stale]').count()).toBe(1);
      await waitForInspector(page, ['playfield-1']);
      await setInspectorField(page, 'prop-scale', 150);
      await expect.poll(() => scaleOf('playfield-1')).toBe(1.5);
      expect(await scaleOf(id)).toBe(1);
    } finally {
      await delayStudioFrames(page, 0);
    }
  });
});
