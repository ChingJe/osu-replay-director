// End-to-end check of the elements the user adds, on a synthetic map played by Auto: in the
// studio a text with tokens, a picture (a PNG made by the test, chosen through the open dialog,
// which the test answers), an animated GIF and a second text are added, and an SVG is
// refused. The export job the player queues lists the pictures; the render window draws it
// twice with the same pixels in every frame, and the pictures show where they were put; the
// exports write only the first seconds the elements are on show. The look is saved as a layout
// preset, exported with its pictures and imported into a fresh library, where the same job draws
// the same pixels.
// Screenshots go to test-results/e2e.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { ExportJob } from '@ord/core';
import { elementClipsOf } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import { SVG_FILE, makeGif, makePng } from '../test-support/images.ts';
import {
  drawnFrameHashes,
  hashDrawnFrames,
  exportFramesDir,
  extractFrame,
  runExport,
} from './export-run.ts';
import { answerImportDialog, invoke, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import {
  addElement,
  addMediaElement,
  openAutoStudio,
  placeElement,
  frameRange,
  playerJob,
  quickJob,
  savedElementClips,
} from './studio-elements.ts';
import { elementLooksOf, withoutClips } from './edit-timeline.ts';
import { savedProject, savedProjectWhen, layoutPresetNamed } from './saved.ts';
import { saveShot } from './shots.ts';

const framesDir = exportFramesDir('custom-elements');

/** A 96×48 picture: a blue-to-white ramp with a red border. */
const PNG = makePng(96, 48, (x, y) =>
  x < 3 || y < 3 || x > 92 || y > 44 ? [230, 30, 40, 255] : [x * 2, 120 + y, 255, 255],
);
/** Four frames of 120 ms, for ever: a square that walks around a 16×16 picture. */
const GIF = makeGif(
  16,
  16,
  [
    [20, 20, 30, 255],
    [250, 210, 40, 255],
    [40, 220, 120, 255],
    [255, 255, 255, 255],
  ],
  [0, 1, 2, 3].map((n) => ({
    pixels: (x: number, y: number) =>
      Math.floor(x / 8) === n % 2 && Math.floor(y / 8) === Math.floor(n / 2) ? 1 + (n % 3) : 0,
    delayMs: 120,
  })),
);

type JobTransition = ExportJob['timeline']['video'][number]['transitions'][number];

/**
 * The transitions `applied` has on element clips that `saved` does not: each must be the play-side
 * fade (a 500 ms Cross Dissolve on the start or end of an element clip), and `saved` must keep all
 * of its own.
 */
function playSideFades(saved: ExportJob, applied: ExportJob): JobTransition[] {
  const fades: JobTransition[] = [];
  for (const track of applied.timeline.video) {
    const before = saved.timeline.video.find((entry) => entry.id === track.id)!;
    const had = new Set(before.transitions.map((transition) => transition.id));
    expect(track.transitions.map((transition) => transition.id)).toEqual(
      expect.arrayContaining([...had]),
    );
    for (const transition of track.transitions) {
      if (had.has(transition.id)) continue;
      const { at } = transition;
      if (at.edge === 'join') throw new Error('The preset added a join: it should fade an edge');
      const clip = track.clips.find((entry) => entry.id === at.clip);
      expect(clip?.kind).toBe('element');
      expect(transition).toMatchObject({ kind: 'crossDissolve', durationMs: 500 });
      fades.push(transition);
    }
  }
  return fades;
}

/** `job` with the transitions of every video track of `other` (the same tracks, by id). */
function withTransitionsOf(job: ExportJob, other: ExportJob): ExportJob {
  const copy = structuredClone(job);
  for (const track of copy.timeline.video) {
    track.transitions = structuredClone(
      other.timeline.video.find((entry) => entry.id === track.id)!.transitions,
    );
  }
  return copy;
}

/** How much of the video the exports write, ms: the elements' fade-in and a little more. */
const SPAN_MS = 2500;

/**
 * The part of the video the exports of `job` write: from where the user's element clips `ids`
 * start for `SPAN_MS`, where every one of them is on show and the play-side fade of the elements
 * starts.
 */
function elementsRange(job: ExportJob, ids: readonly string[]): { start: number; end: number } {
  const starts = elementClipsOf(job.timeline)
    .filter((clip) => ids.includes(clip.id))
    .map((clip) => clip.start);
  expect(starts).toHaveLength(ids.length);
  const start = Math.min(...starts);
  return frameRange(start, start + SPAN_MS);
}

let launched: LaunchedApp;
let page: Page;
let pictures: string;
/** What the exports write (see `elementsRange`), from the job of the studio's elements. */
let range: { start: number; end: number };

const shot = (name: string, target: Page = page): Promise<unknown> =>
  saveShot(target, name, { stable: ['.playback-stage canvas', '[data-studio="library"]'] });

/** Adds a text element from the Elements tab; resolves to its id. */
const add = (type: 'text'): Promise<string> => addElement(page, type);

/** Offsets the selected clip `id`'s box by (`x`, `y`) from the place its style gives it (see `placeElement`). */
const place = (id: string, x: number, y: number): Promise<void> => placeElement(page, id, x, y);

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await hashDrawnFrames(page);
  pictures = path.join(launched.tempDir, 'pictures');
  await mkdir(pictures, { recursive: true });
  await writeFile(path.join(pictures, 'Banner.png'), PNG);
  await writeFile(path.join(pictures, 'walker.gif'), GIF);
  // An SVG with a script, named as a PNG.
  await writeFile(path.join(pictures, 'sneaky.png'), SVG_FILE);
  await openAutoStudio(launched);
});

afterAll(async () => {
  await launched?.close();
});

describeWithFfmpeg('elements of the user', () => {
  let job: ExportJob;
  let drawn: string[];
  let ids: { text: string; banner: string; walker: string; label: string };

  it('add a text with tokens, pictures and a second text in the studio', async () => {
    const text = await add('text');
    // From the added box (760, 440) to (760, 300).
    await place(text, 0, -140);
    await page.fill('[data-field="option-text"]', 'Played by {player} · {acc}%');
    await page.locator('[data-field="option-text"]').blur();
    await savedProjectWhen(page, (saved) =>
      JSON.stringify(saved.project).includes('Played by {player}'),
    );
    await shot('custom-text');

    const banner = await addMediaElement(launched, path.join(pictures, 'Banner.png'));
    // Below the text, out of its way: from the added box (760, 440) to (1100, 720).
    await place(banner, 340, 280);
    await shot('custom-image');

    const walker = await addMediaElement(launched, path.join(pictures, 'walker.gif'));
    // Bottom left, out of the others' way.
    await place(walker, -519, 301);

    // An SVG is refused, whatever its name says, and nothing changes.
    await answerImportDialog(launched.app, [path.join(pictures, 'sneaky.png')]);
    await page.click('[data-studio="replace-file"]');
    // The earlier toast ("added to the library") may still be on screen: wait for this one.
    await page
      .locator('.toast', { hasText: 'not a PNG, JPEG, WebP or GIF' })
      .waitFor({ timeout: 10_000 });
    expect(await page.textContent('[data-file="name"]')).toBe('walker.gif');

    const label = await add('text');
    // To the bottom right corner.
    await place(label, 760, 360);
    // Typing in a field while the inspector is about to be drawn again (a change just committed
    // from another field, drawn on the next frame) keeps what was typed, and the focus.
    const typed = await page.evaluate(async () => {
      const field = document.querySelector('[data-field="prop-position-x"]') as HTMLInputElement;
      field.value = '700';
      field.dispatchEvent(new Event('change'));
      const channel = document.querySelector('[data-field="option-text"]') as HTMLInputElement;
      channel.focus();
      channel.value = 'Typed before the redraw';
      channel.dispatchEvent(new Event('input', { bubbles: true }));
      for (let frame = 0; frame < 3; frame++) {
        await new Promise((resolve) => requestAnimationFrame(resolve));
      }
      const now = document.querySelector('[data-field="option-text"]') as HTMLInputElement;
      return { value: now.value, focused: document.activeElement === now };
    });
    expect(typed).toEqual({ value: 'Typed before the redraw', focused: true });
    // Committed as it would have been without the redraw.
    await page.locator('[data-field="option-text"]').blur();
    await savedProjectWhen(page, (saved) =>
      JSON.stringify(saved.project).includes('Typed before the redraw'),
    );
    await page.fill('[data-field="option-text"]', 'Synthetic Channel');
    await page.locator('[data-field="option-text"]').blur();
    await savedProjectWhen(page, (saved) =>
      JSON.stringify(saved.project).includes('Synthetic Channel'),
    );
    await shot('custom-label');

    ids = { text, banner, walker, label };
    const elements = await savedElementClips(page);
    const of = (id: string) => elements.find((clip) => clip.id === id)!;
    expect(of(text)).toMatchObject({ type: 'text', styleId: 'builtin:text.plain' });
    expect(of(banner).options.file).toMatch(/^[0-9a-f]{64}$/);
    expect(of(walker).options.file).toMatch(/^[0-9a-f]{64}$/);
    expect(of(walker).transform.position.value).toEqual([-519, 301]);
    expect(of(label).options).toMatchObject({ text: 'Synthetic Channel' });
    // The timeline has a clip for each, and undo takes the second text back.
    for (const id of [text, banner, walker, label]) {
      await page.waitForSelector(`[data-clip="${id}"]`);
    }
    // Its names, its size, its place and its adding are undone one step at a time, and redone.
    let undone = 0;
    // Counted by the project kept (the timeline is drawn on the next frame).
    while ((await savedElementClips(page)).some((clip) => clip.id === label)) {
      expect(undone).toBeLessThan(10);
      const before = JSON.stringify((await savedProject(page)).project);
      await page.keyboard.press('Control+KeyZ');
      await savedProjectWhen(page, (saved) => JSON.stringify(saved.project) !== before);
      undone++;
    }
    expect(undone).toBe(6);
    await page.waitForSelector(`[data-clip="${label}"]`, { state: 'detached' });
    for (let step = 0; step < undone; step++) await page.keyboard.press('Control+Shift+KeyZ');
    await page.waitForSelector(`[data-clip="${label}"]`);
    await savedProjectWhen(page, (saved) =>
      JSON.stringify(saved.project).includes('Synthetic Channel'),
    );
    expect(launched.consoleErrors).toEqual([]);
  });

  it('are listed by the export job and drawn the same in every export', async () => {
    job = await playerJob(page);
    range = elementsRange(job, Object.values(ids));
    expect(job.look.assets.map((asset) => asset.name).sort()).toEqual(['Banner.png', 'walker.gif']);
    expect(job.look.assets.map((asset) => asset.type).sort()).toEqual(['gif', 'png']);
    const out = path.join(launched.tempDir, 'out');
    const first = await runExport(page, quickJob(job, out, 'first', range));
    expect(first.error).toBeNull();
    const second = await runExport(page, quickJob(job, out, 'second', range));
    expect(second.error).toBeNull();
    drawn = await drawnFrameHashes(page, first);
    expect(await drawnFrameHashes(page, second)).toEqual(drawn);
    // The animation moves: frames of the gameplay differ from one another.
    expect(new Set(drawn).size).toBeGreaterThan(drawn.length / 2);
    // A frame of the gameplay, for the eye.
    const gameplay = job.timeline.video.some((track) =>
      track.clips.some((clip) => clip.kind === 'playfield'),
    );
    expect(gameplay).toBe(true);
    await mkdir(framesDir, { recursive: true });
    const seconds = (first.progress?.frames ?? 0) / 30 / 2;
    extractFrame(path.join(out, first.fileName), seconds, path.join(framesDir, 'gameplay.png'));
    expect((await readFile(path.join(framesDir, 'gameplay.png'))).length).toBeGreaterThan(1000);
  });

  it('show where they were put: without them the frames differ', async () => {
    const plain = withoutClips(job, new Set(Object.values(ids)));
    plain.look.assets = [];
    const item = await runExport(
      page,
      quickJob(plain, path.join(launched.tempDir, 'out'), 'plain', range),
    );
    expect(item.error).toBeNull();
    const without = await drawnFrameHashes(page, item);
    expect(without.length).toBe(drawn.length);
    const differing = without.filter((hash, index) => hash !== drawn[index]).length;
    // Every frame of the gameplay (most of the video) shows them.
    expect(differing).toBeGreaterThan(drawn.length / 4);
  });

  it('draw a placeholder for a picture that is no longer in the library, and say so', async () => {
    // The studio's own job (its asset list is the studio's): a picture whose file is gone.
    const gone = structuredClone(job);
    const missing = 'c'.repeat(64);
    const element = elementClipsOf(gone.timeline).find((entry) => entry.id === ids.banner)!;
    const had = element.options.file;
    element.options = { ...element.options, file: missing };
    gone.look.assets = gone.look.assets.map((asset) =>
      asset.sha256 === had ? { sha256: missing, type: 'png', name: 'Gone.png' } : asset,
    );
    const item = await runExport(
      page,
      quickJob(gone, path.join(launched.tempDir, 'out'), 'gone', range),
    );
    expect(item.error).toBeNull();
    expect(item.state).toBe('done');
    expect(item.warnings.join('\n')).toContain('Gone.png');
  });

  it('travel with a layout preset into another library and draw the same there', async () => {
    await page.click('[data-tab="layouts"]');
    await page.click('[data-studio="save-layout-preset"]');
    await page.waitForSelector('dialog[data-dialog="layout-preset-save"][open]');
    await page.fill('[data-field="layout-preset-name"]', 'With pictures');
    await page.click('dialog[data-dialog="layout-preset-save"] [data-action="confirm"]');
    await page.waitForSelector('dialog[data-dialog="layout-preset-save"]', { state: 'detached' });
    // The layout preset is saved once the dialog has closed (after the files it packs are listed).
    const stored = await layoutPresetNamed(page, 'With pictures');
    expect(stored.layoutPreset.assets.map((asset) => asset.name).sort()).toEqual([
      'Banner.png',
      'walker.gif',
    ]);
    const file = path.join(launched.tempDir, 'shared', 'With pictures.ordlayout');
    await mkdir(path.dirname(file), { recursive: true });
    await launched.app.evaluate(({ dialog }, target) => {
      dialog.showSaveDialog = (async () => ({
        canceled: false,
        filePath: target,
      })) as unknown as typeof dialog.showSaveDialog;
    }, file);
    await invoke(page, 'layoutPresets.exportFile', {
      id: stored.id,
      parts: ['tracks', 'scenes', 'timeline', 'skin', 'cursor', 'export'],
      author: '',
    });

    const other = await launchApp();
    await hashDrawnFrames(other.page);
    try {
      await openAutoStudio(other);
      await answerImportDialog(other.app, [file]);
      await other.page.click('[data-tab="layouts"]');
      await other.page.click('[data-studio="import-layout-preset"]');
      await other.page.waitForSelector('dialog[data-dialog="layout-preset-import"][open]');
      expect(await other.page.textContent('dialog[data-dialog="layout-preset-import"]')).toContain(
        'Banner.png',
      );
      await other.page.check('[data-field="import-apply"]');
      await other.page.click('dialog[data-dialog="layout-preset-import"] [data-action="confirm"]');
      await other.page.waitForSelector('dialog[data-dialog="layout-preset-import"]', {
        state: 'detached',
      });
      await other.page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
      await shot('custom-imported', other.page);
      const theirs = await playerJob(other.page);
      // The same element clips, as they were saved: the look of each (ids aside).
      expect(elementLooksOf(theirs)).toEqual(elementLooksOf(job));
      expect(theirs.look.assets).toEqual(job.look.assets);
      // Applying the layout preset also gave the play-side fade (a Cross Dissolve of the cards'
      // 500 ms) to the added elements whose clips start or end with the play; the project the
      // preset was saved from has none, the elements having been added after it was made. The
      // video of the first library with those fades, and only those, is what must be drawn here.
      const fades = playSideFades(job, theirs);
      expect(fades.length).toBeGreaterThan(0);
      // The part of the video where the elements start, and the last second of each clip whose
      // end fades: every fade that was found is in a part that is written.
      const ends = new Set(fades.flatMap(({ at }) => (at.edge === 'end' ? [at.clip] : [])));
      const parts = [
        range,
        ...elementClipsOf(job.timeline)
          .filter((clip) => ends.has(clip.id))
          .map((clip) => frameRange(clip.start + clip.duration - 1000, clip.start + clip.duration)),
      ];
      // Every clip whose end fades was found among the first library's clips (the ids are the
      // same in both): none is left out of the parts that are written.
      expect(parts.length - 1).toBe(ends.size);
      const withFades = withTransitionsOf(job, theirs);
      for (const [index, part] of parts.entries()) {
        const item = await runExport(
          other.page,
          quickJob(theirs, path.join(other.tempDir, 'out'), `first-${index}`, part),
        );
        expect(item.error).toBeNull();
        const faded = await runExport(
          page,
          quickJob(withFades, path.join(launched.tempDir, 'out'), `faded-${index}`, part),
        );
        expect(faded.error).toBeNull();
        expect(await drawnFrameHashes(other.page, item)).toEqual(
          await drawnFrameHashes(page, faded),
        );
      }
    } finally {
      await other.close();
    }
  });
});

describe('the files of the elements', () => {
  it('are kept in the library under their hashes', async () => {
    const files = await invoke(page, 'assets.list', {});
    expect(files.map((file) => file.name).sort()).toEqual(['Banner.png', 'walker.gif']);
  });
});
