// End-to-end check of the studio on a synthetic map of about 40 s with a break, played by Auto:
// E opens it around the picture (library, inspector, timeline) and closes it again; an element
// is selected and moved on the monitor (Esc takes a drag back), nudged with the arrows, given
// another style and option in the inspector; a preset is applied and marked edited after a
// change; S splits the gameplay clip at the playhead, a clip edge is trimmed, a transition is
// chosen, a clip deleted; Ctrl+Z / Ctrl+Shift+Z undo and redo; the whole video is previewed and
// stopped with Esc; the Showcase preset is applied with every element in its own style and its
// key trail selected, and the map info bar, hidden, is added back from the elements. Every step
// is checked in the export job the player queues (the render window is stood in for, as in
// export.e2e.ts), so that what the studio shows is what is exported.
// Screenshots of each state go to test-results/e2e (and ORD_STUDIO_SHOTS, when set).
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { ExportJob, ExportWork, IpcResult, PlacedElement, VideoLayout } from '@ord/core';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeZip } from '../test-support/archives.ts';
import { osuFile } from '../test-support/osu-file.ts';
import { answerImportDialog, launchApp, screenshotDir } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { waitForStableLayout } from './layout.ts';
import { waitForPlayback } from './player.ts';
import type { PlaybackSnapshot } from './player.ts';
import { clickTrackWav } from './synthetic-map.ts';

let launched: LaunchedApp;
let page: Page;
let range: PlaybackSnapshot['range'];

/** Circles every 400 ms from 1 s to 40 s, with a break from 18 s to 24 s. */
function longOsuFile(): string {
  const hitObjects: string[] = [];
  for (let time = 1000; time <= 40_000; time += 400) {
    if (time > 17_000 && time < 24_000) continue;
    const k = hitObjects.length;
    hitObjects.push(`${80 + ((k * 97) % 350)},${80 + ((k * 61) % 220)},${time},1,0`);
  }
  return osuFile({
    general: { AudioFilename: 'click.wav', AudioLeadIn: 0, Mode: 0 },
    metadata: {
      Title: 'Studio Song',
      Artist: 'Synthetic Artist',
      Creator: 'Test Mapper',
      Version: 'Long',
    },
    difficulty: { HPDrainRate: 4, CircleSize: 4, OverallDifficulty: 6, ApproachRate: 8 },
    events: ['2,18000,24000'],
    timingPoints: ['0,500,4,1,0,70,1,0'],
    hitObjects,
  });
}

async function shot(name: string): Promise<void> {
  await waitForStableLayout(page, ['.playback-stage canvas', '[data-studio="timeline"]']);
  await page.screenshot({ path: path.join(screenshotDir, `${name}.png`) });
  const extra = process.env.ORD_STUDIO_SHOTS;
  if (extra) {
    await mkdir(extra, { recursive: true });
    await page.screenshot({ path: path.join(extra, `${name}.png`) });
  }
}

/** The project the page keeps for the play (its storage), as the studio last saved it. */
async function savedProject(): Promise<{
  layout: VideoLayout;
  timeline: ExportJob['timeline'];
  presetId: string | null;
  edited: boolean;
  scenes: ExportJob['look']['scenes'];
}> {
  return page.evaluate(() => {
    const stored = JSON.parse(localStorage.getItem('ord.projects') ?? '{}') as {
      projects: [string, never][];
    };
    return stored.projects.at(-1)![1];
  });
}

function elementOf(layout: VideoLayout, id: string): PlacedElement {
  return layout.elements.find((element) => element.id === id)!;
}

/** Calls a render window channel from the main process, as the render window would. */
async function worker<T>(channel: string, request: Record<string, unknown>): Promise<T> {
  const result = (await launched.app.evaluate(
    (_electron, [name, body]) =>
      (
        globalThis as unknown as {
          ordTestExportWorker: (channel: string, request: unknown) => Promise<unknown>;
        }
      ).ordTestExportWorker(name, body),
    [channel, request] as const,
  )) as IpcResult<T>;
  if (!result.ok) throw new Error(`${channel}: ${result.error.code} ${result.error.message}`);
  return result.value;
}

/** Queues an export of what the player shows and returns the job the render window would get. */
async function exportedJob(): Promise<ExportJob> {
  await page.keyboard.press('Control+KeyE');
  await page.waitForSelector('dialog[data-dialog="export"][open]');
  await page.click('#export-start');
  await page.waitForSelector('dialog[data-dialog="export"]', { state: 'detached' });
  const work = await worker<ExportWork | null>('exportWorker.next', {});
  expect(work).not.toBeNull();
  await worker('exportWorker.fail', { id: work!.id, message: 'Stopped by the test.' });
  return work!.job;
}

/** Selects the element `id` from the layers. */
async function selectLayer(id: string): Promise<void> {
  await page.click('[data-tab="layers"]');
  await page.click(`[data-layer="${id}"] .studio-layer__name`);
  await page.waitForSelector('[data-studio="selection"]:not([hidden])');
}

/** The x of beatmap time `time` on the timeline's ruler, and its middle y. */
async function rulerPoint(time: number): Promise<{ x: number; y: number }> {
  const lanes = await page.locator('[data-studio="lanes"]').boundingBox();
  const ruler = await page.locator('[data-lane="ruler"]').boundingBox();
  const fraction = await page.evaluate(
    ([at, start, end]) => {
      // Where the play's part of the axis is: between the intro and the results clips.
      const program = document.querySelector('[data-lane="program"]')!.getBoundingClientRect();
      const intro = document.querySelector('[data-clip="beatmap-card"]')!.getBoundingClientRect();
      const results = document.querySelector('[data-clip="results"]')!.getBoundingClientRect();
      const left = intro.right - program.left;
      const width = results.left - intro.right;
      return (left + (width * (at! - start!)) / (end! - start!)) / program.width;
    },
    [time, range.start, range.end] as const,
  );
  return { x: lanes!.x + lanes!.width * fraction, y: ruler!.y + ruler!.height / 2 };
}

/** Moves the playhead to `time` with a click on the ruler; the playback pauses there. */
async function seek(time: number): Promise<void> {
  const point = await rulerPoint(time);
  await page.mouse.click(point.x, point.y);
  await waitForPlayback(page, (state) => !state.playing && Math.abs(state.time - time) < 150);
}

beforeAll(async () => {
  launched = await launchApp(undefined, () => ({ ORD_TEST_EXPORT_WORKER: '1' }));
  page = launched.page;
  await page.setViewportSize({ width: 1600, height: 900 });
  await mkdir(screenshotDir, { recursive: true });
  const archive = path.join(launched.tempDir, 'picked', 'Synthetic Artist - Studio Song.osz');
  await mkdir(path.dirname(archive), { recursive: true });
  await writeFile(
    archive,
    makeZip([
      { name: 'Synthetic Artist - Studio Song (Test Mapper) [Long].osu', data: longOsuFile() },
      { name: 'click.wav', data: clickTrackWav(46_000), deflate: true },
    ]),
  );
  await answerImportDialog(launched.app, [archive]);
  await page.waitForSelector('#beatmap-sets[data-state="ready"]');
  await page.click('#import-button');
  await page.click('[data-item="import-files"]');
  await page.waitForSelector('#beatmap-sets[data-count="1"]');
  await page.click('#play-button');
  await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
  const state = await waitForPlayback(page, (now) => now.playing);
  range = state.range;
  await page.keyboard.press('Space');
  await waitForPlayback(page, (now) => !now.playing);
});

afterAll(async () => {
  await launched?.close();
});

describe('the studio', () => {
  it('opens with E around the picture and closes with the Player view button', async () => {
    await page.keyboard.press('KeyE');
    await page.waitForSelector('.playback[data-studio]');
    expect(await page.textContent('[data-player="studio"]')).toBe('Player view');
    for (const part of ['library', 'inspector', 'timeline', 'monitor']) {
      expect(await page.isVisible(`[data-studio="${part}"]`)).toBe(true);
    }
    // The picture sits between the library and the inspector, above the timeline.
    const view = (await page.locator('.playback-view').boundingBox())!;
    const library = (await page.locator('.studio-lib').boundingBox())!;
    const inspector = (await page.locator('.studio-insp').boundingBox())!;
    const timeline = (await page.locator('[data-studio="timeline"]').boundingBox())!;
    expect(view.x).toBeGreaterThanOrEqual(library.x + library.width);
    expect(inspector.x).toBeGreaterThanOrEqual(view.x + view.width);
    expect(timeline.y).toBeGreaterThanOrEqual(view.y + view.height);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    // The program: the intro cards, the whole play and the results.
    expect(await page.locator('[data-lane="program"] [data-kind="gameplay"]').count()).toBe(1);
    expect(await page.locator('[data-lane="program"] [data-kind="scene"]').count()).toBe(3);
    await shot('studio-open');
    await page.click('[data-player="studio"]');
    await page.waitForSelector('.playback:not([data-studio])');
    expect(await page.isVisible('[data-studio="timeline"]')).toBe(false);
    await page.keyboard.press('KeyE');
    await page.waitForSelector('.playback[data-studio]');
  });

  it('selects and moves an element on the monitor; Esc takes a drag back', async () => {
    await selectLayer('pp');
    expect(await page.textContent('.studio-insp__name')).toBe('pp counter');
    const before = elementOf(
      (await savedProject().catch(() => null))?.layout ?? { elements: [] },
      'pp',
    );
    const box = (await page.locator('[data-studio="selection"]').boundingBox())!;
    const from = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    // A drag taken back with Esc changes nothing.
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x - 60, from.y + 40, { steps: 5 });
    await page.keyboard.press('Escape');
    await page.mouse.up();
    expect(await page.isVisible('[data-studio="selection"]')).toBe(true);
    // A real move, without snapping (Alt).
    await page.keyboard.down('Alt');
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x - 150, from.y + 100, { steps: 8 });
    await page.mouse.up();
    await page.keyboard.up('Alt');
    const moved = elementOf((await savedProject()).layout, 'pp');
    expect(before?.rect ?? null).toBeNull();
    expect(moved.rect).not.toBeNull();
    // 150 CSS px of a monitor narrower than 1920 is more than 150 reference px.
    expect(moved.rect!.x).toBeLessThan(1710 - 150);
    expect(moved.rect!.y).toBeGreaterThan(134 + 100);
    // The arrows move it by 1 px, Shift by 10.
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Shift+ArrowDown');
    const nudged = elementOf((await savedProject()).layout, 'pp');
    expect(nudged.rect!.x).toBeCloseTo(moved.rect!.x + 1);
    expect(nudged.rect!.y).toBeCloseTo(moved.rect!.y + 10);
    // The safe areas show over the picture while their button is on.
    await page.click('[data-studio="safe"]');
    expect(await page.isVisible('[data-studio="safe-areas"]')).toBe(true);
    await shot('studio-moved');
    await page.click('[data-studio="safe"]');
    expect(await page.isVisible('[data-studio="safe-areas"]')).toBe(false);
  });

  it('changes an element’s style and option in the inspector', async () => {
    await selectLayer('skinScore');
    await page.click('[data-style="builtin:score.classic"]');
    await page.waitForSelector('[data-style="builtin:score.classic"][aria-pressed="true"]');
    expect(elementOf((await savedProject()).layout, 'skinScore').styleId).toBe(
      'builtin:score.classic',
    );
    await selectLayer('leaderboard');
    await page.fill('[data-field="option-rows"]', '8');
    await page.press('[data-field="option-rows"]', 'Enter');
    await page.waitForFunction(() =>
      (
        JSON.parse(localStorage.getItem('ord.projects')!) as {
          projects: [string, VideoLayout & { layout: VideoLayout }][];
        }
      ).projects
        .at(-1)![1]
        .layout.elements.some(
          (element) => element.id === 'leaderboard' && element.options.rows === 8,
        ),
    );
    await shot('studio-inspector');
    const job = await exportedJob();
    expect(elementOf(job.look.layout, 'skinScore').styleId).toBe('builtin:score.classic');
    expect(elementOf(job.look.layout, 'leaderboard').options.rows).toBe(8);
    expect(elementOf(job.look.layout, 'pp').rect).toEqual(
      elementOf((await savedProject()).layout, 'pp').rect,
    );
  });

  it('applies a preset, and marks it edited after a change', async () => {
    await page.click('[data-tab="presets"]');
    await page.click('[data-preset="builtin:no-hud"]');
    await page.waitForSelector('[data-preset="builtin:no-hud"][aria-pressed="true"]');
    let project = await savedProject();
    expect(project.presetId).toBe('builtin:no-hud');
    expect(project.edited).toBe(false);
    expect(project.layout.elements.some((element) => element.id === 'leaderboard')).toBe(false);
    expect(await page.textContent('[data-studio="status"]')).toBe('Preset No HUD');
    await shot('studio-presets');
    // The leaderboard and the pp counter come back from the elements, and the preset shows as
    // edited.
    await page.click('[data-tab="elements"]');
    await page.click('[data-add="leaderboard"]');
    await page.click('[data-add="pp"]');
    project = await savedProject();
    expect(project.edited).toBe(true);
    await page.waitForSelector('[data-studio="status"] .studio-edited');
    const job = await exportedJob();
    expect(job.look.layout.elements.map((element) => element.id)).toEqual(
      project.layout.elements.map((element) => element.id),
    );
  });

  it("shows a scene clip's scene on the monitor and changes its style", async () => {
    const canvas = '.playback-stage canvas';
    await page.click('[data-clip="results"]');
    await page.waitForSelector('[data-studio="scene-styles"]');
    // The scene renderer draws the results in place of the gameplay.
    await page.waitForSelector(`${canvas}[data-covered="true"]`);
    await page.waitForSelector('[data-studio="monitor"][data-scene="Results"]');
    await shot('studio-scene-results');
    const pressed = (style: string) =>
      `[data-studio="scene-styles"] [data-style="${style}"][aria-pressed="true"]`;
    await page.waitForSelector(pressed('builtin:results.classic'));
    await page.click('[data-studio="scene-styles"] [data-style="builtin:results.showcase"]');
    await page.waitForSelector(pressed('builtin:results.showcase'));
    // Its options are a form made from the style's schema.
    await page.click('[data-studio="inspector"] [data-switch="option-strain"]');
    const project = await savedProject();
    expect(project.scenes.results).toEqual({
      styleId: 'builtin:results.showcase',
      options: { strain: false, ranking: true, corners: true, ppSource: true },
    });
    expect(project.edited).toBe(true);
    await page.waitForSelector(`${canvas}[data-covered="true"]`);
    await shot('studio-scene-showcase');
    // Back to the gameplay: the monitor shows it again.
    await page.keyboard.press('Escape');
    await page.waitForSelector(`${canvas}[data-covered="false"]`);
    // The export takes the scenes as the studio left them.
    const job = await exportedJob();
    expect(job.look.scenes.results.styleId).toBe('builtin:results.showcase');
    expect(job.look.scenes.results.options.strain).toBe(false);
    expect(job.look.scenes.results.template.id).toBe('results-showcase');
  });

  it('splits at the playhead with S, trims, picks a transition and deletes a clip', async () => {
    // Esc drops the selection; with nothing left to cancel it keeps the studio open.
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    expect(await page.isVisible('.playback[data-studio]')).toBe(true);
    expect(await page.isVisible('[data-studio="selection"]')).toBe(false);
    await seek(10_000);
    await page.keyboard.press('KeyS');
    await page.waitForFunction(
      () => document.querySelectorAll('[data-lane="program"] [data-kind="gameplay"]').length === 2,
    );
    await seek(30_000);
    await page.keyboard.press('KeyS');
    await page.waitForFunction(
      () => document.querySelectorAll('[data-lane="program"] [data-kind="gameplay"]').length === 3,
    );
    // Trim the middle clip's start to the break's end, from its edge on the timeline.
    const middle = page.locator('[data-lane="program"] [data-kind="gameplay"]').nth(1);
    const edge = (await middle.locator('[data-edge="start"]').boundingBox())!;
    const to = await rulerPoint(24_000);
    await page.mouse.move(edge.x + edge.width / 2, edge.y + edge.height / 2);
    await page.mouse.down();
    await page.mouse.move(to.x, edge.y + edge.height / 2, { steps: 8 });
    await page.mouse.up();
    let clips = (await savedProject()).timeline.clips.filter((clip) => clip.kind === 'gameplay');
    expect(clips.map((clip) => (clip.kind === 'gameplay' ? clip.start : 0))[1]).toBeCloseTo(
      24_000,
      -3,
    );
    // A transition: the chip selects it, the inspector sets its kind.
    await page.click('[data-lane="program"] [data-kind="transition"] >> nth=0');
    await page.click('[data-select="clip-transition"] .select__btn');
    await page.click('[data-select="clip-transition"] [role="option"][data-value="fade"]');
    await page.waitForSelector('[data-lane="program"] [data-kind="transition"][title^="Fade"]');
    // The last clip, deleted.
    await page.click('[data-lane="program"] [data-kind="gameplay"] >> nth=2');
    await page.keyboard.press('Delete');
    await page.waitForFunction(
      () => document.querySelectorAll('[data-lane="program"] [data-kind="gameplay"]').length === 2,
    );
    clips = (await savedProject()).timeline.clips.filter((clip) => clip.kind === 'gameplay');
    expect(clips).toHaveLength(2);
    // The pp counter's out point in the first clip, from the end of its bar on its track.
    const bar = page.locator('[data-lane="pp"] .studio-bar').first();
    const out = (await bar.locator('[data-edge="end"]').boundingBox())!;
    const until = await rulerPoint(6000);
    await page.mouse.move(out.x + out.width / 2, out.y + out.height / 2);
    await page.mouse.down();
    await page.mouse.move(until.x, out.y + out.height / 2, { steps: 8 });
    await page.mouse.up();
    const spans = (await savedProject()).timeline.spans.filter((span) => span.elementId === 'pp');
    expect(spans.map((span) => span.clipId)).toEqual(['gameplay-1', 'gameplay-2']);
    expect(spans[0]!.end).toBeCloseTo(6000, -3);
    expect(spans[1]).toMatchObject({ start: null, end: null });
    await shot('studio-timeline');
    const job = await exportedJob();
    const gameplay = job.timeline.clips.filter((clip) => clip.kind === 'gameplay');
    expect(gameplay).toHaveLength(2);
    const transition = job.timeline.clips.find((clip) => clip.kind === 'transition');
    expect(transition?.kind === 'transition' && transition.transition.kind).toBe('fade');
    expect(job.timeline.spans).toEqual((await savedProject()).timeline.spans);
  });

  it('undoes and redoes with Ctrl+Z and Ctrl+Shift+Z, and the export follows', async () => {
    // The out point, then the delete.
    await page.keyboard.press('Control+KeyZ');
    await page.keyboard.press('Control+KeyZ');
    await page.waitForFunction(
      () => document.querySelectorAll('[data-lane="program"] [data-kind="gameplay"]').length === 3,
    );
    await page.keyboard.press('Control+Shift+KeyZ');
    await page.waitForFunction(
      () => document.querySelectorAll('[data-lane="program"] [data-kind="gameplay"]').length === 2,
    );
    // Back past the delete, the transition, the trim and both splits (the out point stays
    // undone).
    for (let i = 0; i < 5; i++) await page.keyboard.press('Control+KeyZ');
    await page.waitForFunction(
      () => document.querySelectorAll('[data-lane="program"] [data-kind="gameplay"]').length === 1,
    );
    const job = await exportedJob();
    expect(job.timeline.clips.filter((clip) => clip.kind === 'gameplay')).toEqual([
      { kind: 'gameplay', id: 'gameplay-1', start: null, end: null },
    ]);
  });

  it('previews the whole video with P and stops with Esc where it was', async () => {
    await seek(5000);
    await page.keyboard.press('KeyP');
    await page.waitForSelector('[data-segments="preview-tag"]:not([hidden])');
    await page.keyboard.press('Escape');
    await page.waitForSelector('[data-segments="preview-tag"]', { state: 'hidden' });
    await waitForPlayback(page, (state) => Math.abs(state.time - 5000) < 150);
    expect(await page.isVisible('.playback[data-studio]')).toBe(true);
  });

  it('applies Showcase with every element in its own style, and offers the map info bar', async () => {
    await page.click('[data-tab="presets"]');
    await page.click('[data-preset="builtin:showcase"]');
    await page.waitForSelector('[data-preset="builtin:showcase"][aria-pressed="true"]');
    await seek(6000);
    await selectLayer('keys');
    await page.waitForSelector('[data-style="builtin:keys.trail"][aria-pressed="true"]');
    await page.waitForSelector('[data-field="option-speed"]');
    await shot('studio-showcase-trail');
    let job = await exportedJob();
    const preset = (await savedProject()).layout;
    expect(job.look.layout.elements.map((element) => element.styleId)).toEqual(
      preset.elements.map((element) => element.styleId),
    );
    expect(elementOf(job.look.layout, 'mapInfo').styleId).toBe('builtin:mapInfo.broadcast');
    // Hidden, the bar is offered by the elements and comes back where it was.
    await page.click('[data-tab="layers"]');
    await page.click('[data-layer="mapInfo"] [data-toggle="visible"]');
    await page.waitForSelector('[data-layer="mapInfo"][data-hidden="true"]');
    await page.click('[data-tab="elements"]');
    await page.click('[data-add-type="mapInfo"]');
    job = await exportedJob();
    expect(elementOf(job.look.layout, 'mapInfo')).toMatchObject({ visible: true });
  });
});
