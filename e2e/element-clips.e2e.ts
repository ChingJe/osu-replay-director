// End-to-end check that an element clip owns its look, on a synthetic map played by Auto: a Score
// clip is split and one half given another style, and the export draws each half in its own style
// at its own times; an element added from the Elements tab is a new track with a clip in the
// type's default place; a picture put on the timeline from Media and then given another file
// changes that clip only; and the look saved as a layout preset comes back in a new project of
// another difficulty. The tests follow each other on one project. Screenshots go to
// test-results/e2e.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { BUILTIN_STYLES, ELEMENT_TYPE_INFO } from '@ord/core';
import type { ExportJob } from '@ord/core';
import { clipEnd, elementClipsOf } from '@ord/core/edit';
import type { EditTimeline, ElementClip } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeZip } from '../test-support/archives.ts';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import { solidPng } from '../test-support/images.ts';
import { drawnFrameHashes, runExport } from './export-run.ts';
import { answerImportDialog, launchApp, until } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { waitForStableLayout } from './layout.ts';
import { putRowOnTimeline } from './media-panel.ts';
import { waitForPlayback } from './player.ts';
import { layoutPresetNamed, savedProject, savedProjectWhen } from './saved.ts';
import { saveShot } from './shots.ts';
import {
  addMediaElement,
  choosePicture,
  playerJob,
  quickJob,
  savedElementClip,
  savedElementClips,
  selectClip,
} from './studio-elements.ts';
import { clickTrackWav, syntheticOsuFile } from './synthetic-map.ts';
import { rulerBox, savedTimeline, savedWhen, xOfTime } from './timeline-parts.ts';
import { startNewProjectsFrom } from './settings-start-rows.ts';

const FIRST = 'Synthetic Artist - Synthetic Song (Test Mapper) [Auto Test].osu';
const SECOND = 'Synthetic Artist - Synthetic Song (Test Mapper) [Second].osu';
const SAVE = 'dialog[data-dialog="layout-preset-save"]';
/** Where the shots of the inspector and the Elements tab for the notes go, when asked for. */
const SHOTS = process.env.ORD_ELEMENT_SHOTS_DIR;

let launched: LaunchedApp;
let page: Page;
let pictures: string;

const shot = (name: string): Promise<unknown> =>
  saveShot(page, name, { stable: ['.playback-stage canvas', '[data-studio="library"]'] });

/** A shot into `SHOTS` (the folder the notes keep), when it is set. */
async function keepShot(name: string): Promise<void> {
  if (SHOTS === undefined) return;
  await mkdir(SHOTS, { recursive: true });
  await waitForStableLayout(page, ['.playback-stage canvas', '[data-studio="library"]']);
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
}

/** What a clip is drawn as, without its id and times: its type, style, options, place and anchor. */
const lookOf = ({ type, styleId, options, transform, anchor }: ElementClip) => ({
  type,
  styleId,
  options,
  transform,
  anchor,
});

/** The element clips of `timeline` of the type `type`, in time order. */
const clipsOfType = (timeline: EditTimeline, type: ElementClip['type']): ElementClip[] =>
  elementClipsOf(timeline)
    .filter((clip) => clip.type === type)
    .sort((a, b) => a.start - b.start);

/** Opens Auto on difficulty `file` in the player, paused, and then the studio. */
async function openStudioOn(file: string): Promise<void> {
  if (await page.isVisible('.playback')) await page.click('[data-tip="Back to the library"]');
  await page.waitForSelector('#beatmap-sets[data-state="ready"]');
  await page.click(`[data-difficulty="${file}"]`);
  await page.click('#play-button');
  await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
  await waitForPlayback(page, (now) => now.playing);
  await page.keyboard.press('Space');
  await waitForPlayback(page, (now) => !now.playing);
  await page.keyboard.press('KeyE');
  await page.waitForSelector('.playback[data-studio]');
  await page.waitForSelector('.playback-stage .preview-canvas', {
    state: 'attached',
    timeout: 30_000,
  });
}

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await page.setViewportSize({ width: 1600, height: 900 });
  pictures = path.join(launched.tempDir, 'pictures');
  await mkdir(pictures, { recursive: true });
  await writeFile(path.join(pictures, 'Red.png'), solidPng(64, 36, [220, 30, 30, 255]));
  await writeFile(path.join(pictures, 'Blue.png'), solidPng(64, 36, [30, 30, 220, 255]));
  const archive = path.join(launched.tempDir, 'picked', 'Synthetic Artist - Synthetic Song.osz');
  await mkdir(path.dirname(archive), { recursive: true });
  await writeFile(
    archive,
    makeZip([
      { name: FIRST, data: syntheticOsuFile('click.wav') },
      { name: SECOND, data: syntheticOsuFile('click.wav', 'Second') },
      { name: 'click.wav', data: clickTrackWav(8000), deflate: true },
    ]),
  );
  await answerImportDialog(launched.app, [archive]);
  await page.waitForSelector('#beatmap-sets[data-state="ready"]');
  await page.click('#import-button');
  await page.click('[data-item="import-files"]');
  await page.waitForSelector('#beatmap-sets[data-count="1"]');
  await openStudioOn(FIRST);
}, 180_000);

afterAll(async () => {
  await launched?.close();
});

describeWithFfmpeg('a split clip', () => {
  let left: ElementClip;
  let right: ElementClip;
  let job: ExportJob;

  it('is two clips with the whole look of the one, and each can be given its own style', async () => {
    const [score] = clipsOfType((await savedProject(page)).project.timeline, 'score');
    expect(score).toBeDefined();
    const original = structuredClone(score!);
    await selectClip(page, original.id);
    // The playhead into the clip, and the cut at it (the clip is selected).
    const middle = original.start + original.duration / 2;
    const ruler = await rulerBox(page);
    await page.mouse.click(await xOfTime(page, middle), ruler.y + ruler.height / 2);
    await page.keyboard.press('Control+KeyK');
    const timeline = await savedWhen(
      page,
      (candidate) => clipsOfType(candidate, 'score').length === 2,
    );
    [left, right] = clipsOfType(timeline, 'score') as [ElementClip, ElementClip];
    // Nothing of the look is shared: each half has all of it.
    expect(lookOf(left)).toEqual(lookOf(original));
    expect(lookOf(right)).toEqual(lookOf(original));
    expect(right.start).toBeCloseTo(left.start + left.duration, 6);
    // The right half (selected by the cut) is given another style: the left stays as it was.
    await selectClip(page, right.id);
    await page.click('[data-style="builtin:score.classic"]');
    await page.waitForSelector('[data-style="builtin:score.classic"][aria-pressed="true"]');
    const changed = await savedWhen(page, (candidate) =>
      clipsOfType(candidate, 'score').some((clip) => clip.styleId === 'builtin:score.classic'),
    );
    const [first, second] = clipsOfType(changed, 'score') as [ElementClip, ElementClip];
    expect(first.styleId).toBe(original.styleId);
    expect(first.id).toBe(left.id);
    expect(second.styleId).toBe('builtin:score.classic');
    expect(lookOf(first)).toEqual(lookOf(original));
    [left, right] = [first, second];
    await keepShot('inspector-hud-clip');
  });

  it('is drawn by the export in the style of each half, at the times of each', async () => {
    job = await playerJob(page);
    const [jobLeft, jobRight] = clipsOfType(job.timeline, 'score');
    expect(jobLeft!.styleId).toBe(left.styleId);
    expect(jobRight!.styleId).toBe('builtin:score.classic');
    // The same job with both halves in the style of the left, and in that of the right: the
    // frames of each half of the job must be the frames of the job with its style all through.
    const withStyles = (of: ElementClip): ExportJob => {
      const copy = structuredClone(job);
      for (const clip of clipsOfType(copy.timeline, 'score')) {
        clip.styleId = of.styleId;
        clip.options = structuredClone(of.options);
      }
      return copy;
    };
    const out = path.join(launched.tempDir, 'out');
    const frames = async (made: ExportJob, name: string): Promise<string[]> => {
      const item = await runExport(page, quickJob(made, out, name));
      expect(item.error).toBeNull();
      return drawnFrameHashes(page, item);
    };
    const mixed = await frames(job, 'mixed');
    const allLeft = await frames(withStyles(jobLeft!), 'all-left-style');
    const allRight = await frames(withStyles(jobRight!), 'all-right-style');
    expect(allLeft.length).toBe(mixed.length);
    // The frame length of the exports (`quickJob` draws at 30 fps).
    const frameMs = 1000 / quickJob(job, out, 'fps').video.fps;
    const cut = jobRight!.start;
    // The frames well inside each half (a frame either side of the cut is left out).
    const leftFrames = range(
      Math.ceil(jobLeft!.start / frameMs) + 1,
      Math.floor(cut / frameMs) - 1,
    );
    const rightFrames = range(
      Math.ceil(cut / frameMs) + 1,
      Math.floor(clipEnd(jobRight!, job.timeline.clockRate) / frameMs) - 1,
    );
    // Every frame asked for was drawn (a missing one would make two lists look equal).
    expect(Math.max(...leftFrames, ...rightFrames)).toBeLessThan(mixed.length);
    expect(leftFrames.length).toBeGreaterThan(20);
    expect(rightFrames.length).toBeGreaterThan(20);
    // Each half is its own style's picture...
    expect(leftFrames.filter((i) => mixed[i] !== allLeft[i])).toEqual([]);
    expect(rightFrames.filter((i) => mixed[i] !== allRight[i])).toEqual([]);
    // ...and the two styles draw other pictures, so it is not the one picture all through.
    expect(leftFrames.filter((i) => mixed[i] !== allRight[i]).length).toBeGreaterThan(
      leftFrames.length / 2,
    );
    expect(rightFrames.filter((i) => mixed[i] !== allLeft[i]).length).toBeGreaterThan(
      rightFrames.length / 2,
    );
  }, 600_000);
});

/** The integers from `from` to `to`, both included. */
function range(from: number, to: number): number[] {
  return Array.from({ length: Math.max(0, to - from + 1) }, (_, k) => from + k);
}

describe('adding an element from the Elements tab', () => {
  it('makes a new track with a clip over the play, in the type’s default style and place', async () => {
    await page.click('[data-tab="elements"]');
    const rows = await page
      .locator('[data-studio="library"] [data-add]')
      .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-add')!));
    expect(rows.length).toBeGreaterThan(0);
    const type = rows[0] as ElementClip['type'];
    const before = await savedTimeline(page);
    expect(clipsOfType(before, type)).toEqual([]);
    await keepShot('elements-tab');
    await page.dblclick(`[data-add="${type}"]`);
    const after = await savedWhen(page, (timeline) => clipsOfType(timeline, type).length === 1);
    // A new track on the time line, named for the type, with the one clip.
    expect(after.video).toHaveLength(before.video.length + 1);
    const added = after.video.filter(
      (track) => !before.video.some((known) => known.id === track.id),
    );
    expect(added).toHaveLength(1);
    const track = added[0]!;
    expect(track.name).toBe(ELEMENT_TYPE_INFO[type].name);
    expect(track.id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
    expect(track.clips).toHaveLength(1);
    const clip = track.clips[0] as ElementClip;
    // The type's default style, its default options, and the place the style gives it.
    const style = BUILTIN_STYLES.defaultOf(type)!;
    expect(clip.styleId).toBe(style.id);
    expect(clip.transform.rect).toBeNull();
    expect(clip.transform.position.value).toEqual([0, 0]);
    // Over the play under the playhead, reading the replay as the play does.
    const play = after.video
      .flatMap((entry) => entry.clips)
      .find((entry) => entry.kind === 'playfield')!;
    expect(clip.start).toBeCloseTo(play.start, 6);
    expect(Math.abs(clipEnd(clip, after.clockRate) - clipEnd(play, after.clockRate))).toBeLessThan(
      40,
    );
    expect(clip.replay).not.toBeNull();
    // It is no longer offered as one that is not in the video, and one step takes it away.
    await page.waitForSelector(`[data-add="${type}"]`, { state: 'detached' });
    await page.keyboard.press('Control+KeyZ');
    await savedWhen(page, (timeline) => clipsOfType(timeline, type).length === 0);
    await page.waitForSelector(`[data-add="${type}"]`);
    await page.keyboard.press('Control+Shift+KeyZ');
    await savedWhen(page, (timeline) => clipsOfType(timeline, type).length === 1);
  });

  it('makes a text clip from the Text row, which starts at the playhead', async () => {
    await page.click('[data-tab="elements"]');
    const ruler = await rulerBox(page);
    const play = (await savedTimeline(page)).video
      .flatMap((track) => track.clips)
      .find((clip) => clip.kind === 'playfield')!;
    const at = play.start + 2000;
    await page.mouse.click(await xOfTime(page, at), ruler.y + ruler.height / 2);
    const known = new Set((await savedElementClips(page)).map((clip) => clip.id));
    await page.dblclick('[data-add-custom="text"]');
    const made = (
      await until(
        async () => (await savedElementClips(page)).filter((clip) => !known.has(clip.id)),
        (clips) => clips.length === 1,
      )
    )[0]!;
    expect(made.type).toBe('text');
    expect(made.transform.rect).toBeNull();
    // From the playhead (to a frame); its tokens read the replay from there.
    expect(Math.abs(made.start - at)).toBeLessThan(40);
    expect(made.replay).not.toBeNull();
    await selectClip(page, made.id);
    await keepShot('inspector-text-clip');
    // The text is a clip like the others: deleted, it leaves nothing behind.
    await page.keyboard.press('Delete');
    await savedWhen(
      page,
      (timeline) => !elementClipsOf(timeline).some((clip) => clip.id === made.id),
    );
  });
});

describe('a picture put on the timeline from Media', () => {
  it('is replaced by another file for its own clip only', async () => {
    const red = await addMediaElement(launched, path.join(pictures, 'Red.png'));
    // The same file put on the timeline again: a second clip of its own.
    const known = new Set((await savedElementClips(page)).map((clip) => clip.id));
    await page.click('[data-tab="media"]');
    await putRowOnTimeline(page, 'Red.png');
    const twin = (
      await until(
        async () => (await savedElementClips(page)).filter((clip) => !known.has(clip.id)),
        (clips) => clips.length === 1,
      )
    )[0]!;
    const redFile = (await savedElementClip(page, red)).options.file;
    expect(twin.options.file).toBe(redFile);
    const before = await savedTimeline(page);
    await selectClip(page, red);
    await keepShot('inspector-picture-clip');
    await choosePicture(launched.app, page, path.join(pictures, 'Blue.png'), 'Blue.png');
    const after = await savedWhen(
      page,
      (timeline) =>
        elementClipsOf(timeline).find((clip) => clip.id === red)?.options.file !== redFile,
    );
    const changed = elementClipsOf(after).find((clip) => clip.id === red)!;
    expect(changed.options.file).toMatch(/^[0-9a-f]{64}$/);
    // The other clip of the same file keeps it, and nothing else of the time line changed.
    expect(elementClipsOf(after).find((clip) => clip.id === twin.id)!.options.file).toBe(redFile);
    const strip = (timeline: EditTimeline): unknown =>
      JSON.parse(
        JSON.stringify(timeline, (key, value) =>
          key === 'options' && typeof value === 'object' && value?.file === changed.options.file
            ? { ...value, file: redFile }
            : value,
        ),
      );
    expect(strip(after)).toEqual(strip(before));
    expect(await page.textContent('[data-studio="inspector"]')).toContain(
      'Replaced Red.png with Blue.png',
    );
  });
});

describe('a layout preset saved from the project', () => {
  it('starts a new project of another difficulty with the clips’ looks as they were saved', async () => {
    // The look of the project: the score halves in their two styles, the element added, the pictures.
    const saved = elementClipsOf((await savedProject(page)).project.timeline);
    expect(saved.filter((clip) => clip.type === 'score').map((clip) => clip.styleId)).toEqual(
      expect.arrayContaining(['builtin:score.classic']),
    );
    await page.click('[data-tab="layouts"]');
    await page.click('[data-studio="save-layout-preset"]');
    await page.waitForSelector(`${SAVE}[open]`);
    await page.fill(`${SAVE} [data-field="layout-preset-name"]`, 'Own looks');
    await page.click(`${SAVE} [data-action="confirm"]`);
    await page.waitForSelector(SAVE, { state: 'detached' });
    const stored = await layoutPresetNamed(page, 'Own looks');
    // Saving does not choose it: new projects are told to start from it.
    await startNewProjectsFrom(page, `layoutPreset:${stored.id}`);
    const inPreset = stored.layoutPreset.parts
      .tracks!.video.flatMap((track) => ('clips' in track ? track.clips : []))
      .map(({ type, styleId, options }) => ({ type, styleId, options }));
    expect(inPreset).toEqual(
      expect.arrayContaining(
        saved.map(({ type, styleId, options }) => ({ type, styleId, options })),
      ),
    );
    // Another difficulty, never opened: its project starts from the layout preset.
    await openStudioOn(SECOND);
    expect(await page.textContent('[data-studio="status"]')).toContain('Own looks');
    const fresh = elementClipsOf((await savedProject(page)).project.timeline);
    const order = (clips: ElementClip[]): string[] =>
      clips.map((clip) => JSON.stringify(lookOf(clip))).sort();
    expect(order(fresh)).toEqual(order(saved));
    // The halves of the score are as they were: where they start and how long they last.
    const times = (clips: ElementClip[]): [number, number, string][] =>
      clips
        .filter((clip) => clip.type === 'score')
        .map((clip): [number, number, string] => [clip.start, clip.duration, clip.styleId])
        .sort((a, b) => a[0] - b[0]);
    expect(times(fresh)).toEqual(times(saved));
    await savedProjectWhen(page, () => true);
    await shot('element-clips-new-project');
  });
});
