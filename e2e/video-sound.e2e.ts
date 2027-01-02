// End-to-end check of the timeline's "Add the video's sound": a recording with two sound tracks
// (the local data folder's samples, made by `scripts/make-media-samples.mjs`) is imported with its
// sound unticked and put on the timeline (no sound clip comes with it); the clip's menu then adds
// the sound as clips of the recording's tracks, linked to the video, and the export mixes them
// (a cue for each track). Undo takes the sound away again. The item is there but disabled for a
// video that has its sound already and for one whose file has no sound track.
import { DEFAULT_PRESET_TRACKS } from '../test-support/default-preset-tracks.ts';
import { builtinSceneChoices } from '@ord/core';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import type { AssetInfo, ExportJob } from '@ord/core';
import { DEFAULT_TIMELINE_RULES, buildEditTimeline } from '@ord/core/edit';
import type { EditTimeline, MediaAudioClip, TimelineRules } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { sampleExportJob } from '../test-support/export-job.ts';
import { LOCAL_DIR, LOCAL_FILES, describeWithLocalData } from '../test-support/local-data.ts';
import { soundsOf } from './edit-timeline.ts';
import { difficultyKey, renderWindowOf, runExport, watchRenderWindow } from './export-run.ts';
import { invoke, launchApp } from './launch.ts';
import { untilValue } from './timing.ts';
import type { LaunchedApp } from './launch.ts';
import { PANEL, confirmImportPanel, openImportPanel, putRowOnTimeline } from './media-panel.ts';
import { openAutoStudio, savedElementClips } from './studio-elements.ts';
import { savedTimeline, savedWhen } from './timeline-parts.ts';
import { ffmpeg } from './test-videos.ts';
import { setRenderSwitches } from './render-switches.ts';

const DIFFICULTY = 'Synthetic Artist - Synthetic Song (Test Mapper) [Auto Test].osu';
const ITEM = '[role="menu"] [data-item="video-sound"]';

let launched: LaunchedApp;
let page: Page;
let render: { log: string[]; errors: string[] };

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  render = watchRenderWindow(launched);
  await openAutoStudio(launched);
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.click('[data-tab="media"]');
}, 180_000);

afterAll(async () => {
  await launched?.close();
});

/** The file as the library lists it, once its import has finished. */
async function asset(name: string): Promise<AssetInfo> {
  const found = await untilValue(
    async () => (await invoke(page, 'assets.list', {})).find((entry) => entry.name === name),
    (entry) => entry !== undefined,
    { timeoutMs: 120_000 },
  );
  return found!;
}

/** Imports `file` through the panel, with the sound tracks of `unticked` turned off, and puts it on the timeline. */
async function placeVideo(
  file: string,
  unticked: number[],
): Promise<{ id: string; info: AssetInfo }> {
  await openImportPanel(launched, [file]);
  for (const track of unticked)
    await page.locator(`${PANEL} [data-sound="track-${track}"]`).uncheck();
  await confirmImportPanel(page);
  const info = await asset(path.basename(file));
  await page.click('[data-tab="media"]');
  const had = (await savedElementClips(page)).length;
  await putRowOnTimeline(page, path.basename(file));
  await untilValue(
    async () => (await savedElementClips(page)).length,
    (count) => count > had,
    { timeoutMs: 30_000 },
  );
  const clip = (await savedElementClips(page)).find((entry) => entry.options.file === info.sha256);
  if (clip === undefined) throw new Error('The video is not on the timeline');
  return { id: clip.id, info };
}

/** Opens the menu of the clip `id` on the timeline. */
async function openMenu(id: string): Promise<void> {
  await page.locator(`.tl-clip[data-clip="${id}"]`).click({ button: 'right' });
  await page.waitForSelector('[role="menu"] [data-item="split"]');
}

async function closeMenu(): Promise<void> {
  await page.keyboard.press('Escape');
  await page.waitForSelector('[role="menu"]', { state: 'detached' });
}

const sounds = (timeline: EditTimeline, id: string): MediaAudioClip[] => soundsOf(timeline, id);

describeWithLocalData('adding the sound of a video', [LOCAL_FILES.mediaSampleManifest], () => {
  let id: string;
  let info: AssetInfo;
  let added: MediaAudioClip[];

  it('comes without its sound when unticked, and the clip menu adds it, linked, as one step', async () => {
    ({ id, info } = await placeVideo(path.join(LOCAL_DIR, 'media-samples', 'obs-mkv.mkv'), [0, 1]));
    const before = await savedTimeline(page);
    expect(sounds(before, id)).toEqual([]);
    expect(before.links.some((link) => link.clips.includes(id))).toBe(false);

    await openMenu(id);
    expect(await page.locator(ITEM).textContent()).toContain("Add the video's sound");
    expect(await page.locator(ITEM).isDisabled()).toBe(false);
    await page.click(ITEM);
    await page.waitForSelector('[role="menu"]', { state: 'detached' });

    const after = await savedWhen(page, (timeline) => sounds(timeline, id).length === 2);
    added = sounds(after, id).sort((a, b) => a.stream - b.stream);
    const video = (await savedElementClips(page)).find((clip) => clip.id === id)!;
    // One clip for each sound track, as long as the video and starting with it, on tracks of
    // their own, in one link with the video.
    expect(added.map((clip) => clip.stream)).toEqual([0, 1]);
    for (const clip of added) {
      expect([clip.start, clip.duration, clip.inPoint]).toEqual([
        video.start,
        video.duration,
        video.media.inPoint,
      ]);
      expect(clip.source.asset.sha256).toBe(info.sha256);
    }
    const tracks = added.map(
      (clip) => after.audio.find((track) => track.clips.some((c) => c.id === clip.id))!.id,
    );
    expect(new Set(tracks).size).toBe(2);
    const link = after.links.find((entry) => entry.clips.includes(id));
    expect(link?.clips.sort()).toEqual([id, ...added.map((clip) => clip.id)].sort());
  }, 240_000);

  it('has the item disabled once the video has its sound', async () => {
    await openMenu(id);
    expect(await page.locator(ITEM).isDisabled()).toBe(true);
    await closeMenu();
  });

  it('is mixed by the export: a cue for each of the tracks, at the start of the clips', async () => {
    const archive = await difficultyKey(page, DIFFICULTY);
    const base = sampleExportJob();
    if (base.source.kind !== 'auto') throw new Error('The sample job plays Auto');
    const job: ExportJob = structuredClone(base);
    job.source = { ...base.source, beatmap: archive, mods: [] };
    job.video = { ...job.video, width: 1280, height: 720, fps: 30 };
    const rules = structuredClone(DEFAULT_TIMELINE_RULES) as TimelineRules;
    rules.intro.playerCard = { enabled: false, duration: 1500 };
    rules.intro.beatmapCard = { enabled: false, duration: 1500 };
    rules.outro.results = { enabled: false, duration: 1500 };
    job.timeline = buildEditTimeline({
      cards: builtinSceneChoices(),
      rules,
      tracks: DEFAULT_PRESET_TRACKS,
      facts: {
        play: { start: 500, end: 3500, failTime: null, clockRate: 1 },
        previewTime: -1,
        songLength: 8000,
        appears: {},
      },
    });
    job.look.assets = [{ sha256: info.sha256, type: info.type, name: info.name }];
    job.output = {
      ...job.output,
      folder: path.join(launched.tempDir, 'out'),
      fileNameTemplate: 'video-sound',
    };
    // The sound clips the menu made, kept short so that they lie inside the short test video.
    // One track for each, as the menu put them (the clips start together, so one track cannot hold both).
    for (const [n, clip] of added.entries()) {
      job.timeline.audio.push({
        id: `video-sound-${n}`,
        kind: 'audio',
        name: '',
        group: null,
        locked: false,
        muted: false,
        volumeDb: 0,
        clips: [{ ...clip, id: `sound-${n}`, start: 0, duration: 1500 }],
      });
    }
    await setRenderSwitches(page, { ordTestKeepMixPlan: '1' });
    const item = await runExport(page, job);
    await setRenderSwitches(page, { ordTestKeepMixPlan: null });
    expect(item.error).toBeNull();
    const plan = await renderWindowOf(page).evaluate(
      (jobId) => window.__ordTestExports?.exports[jobId]?.mixPlan,
      item.id,
    );
    const cues = (plan as { media: { at: number; sample: string }[] }).media.map((cue) => [
      cue.at,
      cue.sample.endsWith('#1') ? 1 : 0,
    ]);
    expect(cues.sort((a, b) => a[0]! - b[0]! || a[1]! - b[1]!)).toEqual([
      [0, 0],
      [0, 1],
    ]);
    expect(render.errors).toEqual([]);
  }, 300_000);

  it('is taken away by one undo, which gives the item back', async () => {
    await page.keyboard.press('Control+KeyZ');
    const timeline = await savedWhen(page, (t) => sounds(t, id).length === 0);
    expect(timeline.links.some((link) => link.clips.includes(id))).toBe(false);
    await openMenu(id);
    expect(await page.locator(ITEM).isDisabled()).toBe(false);
    await closeMenu();
  }, 120_000);

  it('is disabled for a video whose file has no sound track', async () => {
    const file = path.join(launched.tempDir, 'silent.mp4');
    await mkdir(path.dirname(file), { recursive: true });
    ffmpeg([
      '-f',
      'lavfi',
      '-i',
      'color=c=red:s=160x90:r=10:d=2',
      '-pix_fmt',
      'yuv420p',
      '-c:v',
      'libx264',
      '-an',
      file,
    ]);
    const silent = await placeVideo(file, []);
    expect(sounds(await savedTimeline(page), silent.id)).toEqual([]);
    await openMenu(silent.id);
    expect(await page.locator(ITEM).isDisabled()).toBe(true);
    expect(await page.locator(ITEM).getAttribute('data-tip')).toBe(
      'This video has no sound track.',
    );
    await closeMenu();
    // Nothing was added by trying.
    expect(sounds(await savedTimeline(page), silent.id)).toEqual([]);
    expect(launched.consoleErrors).toEqual([]);
  }, 240_000);
});
