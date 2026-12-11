// End-to-end check of "Add file…" and the import panel, with the real ffmpeg and the samples
// `scripts/make-media-samples.mjs` makes: a file read as it is (copied or linked, the original
// never touched), a phone's HDR movie that has to be converted (the panel says why and what
// it does, and the conversion runs), a file that cannot be imported for lack of ffmpeg (what
// stops it and how to install it, then "check again"), and several files at once, with a file of
// the library that is not media. Screenshots go to test-results/e2e.
import { stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { AssetInfo } from '@ord/core';
import type { Page } from 'playwright';
import { afterAll, afterEach, beforeAll, expect, it } from 'vitest';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import { LOCAL_DIR, LOCAL_FILES, describeWithLocalData } from '../test-support/local-data.ts';
import { answerImportDialog, invoke, launchApp } from './launch.ts';
import { untilValue } from './timing.ts';
import type { LaunchedApp } from './launch.ts';
import { canToneMap, withFfmpegFound, withoutZscale } from './ffmpeg-tools.ts';
import { PANEL, closeOpenDialogs, confirmImportPanel, openImportPanel } from './media-panel.ts';
import { savedProject } from './saved.ts';
import { ffmpeg } from './test-videos.ts';
import { saveShot } from './shots.ts';
import { openAutoStudio } from './studio-elements.ts';
import { waitForStableLayout } from './layout.ts';

let launched: LaunchedApp;
let page: Page;

const sample = (name: string): string => path.join(LOCAL_DIR, 'media-samples', name);
/** A screenshot once the dialog has finished appearing. */
async function shot(name: string): Promise<unknown> {
  await waitForStableLayout(page, ['body']);
  return saveShot(page, `media-import-${name}`);
}

/** The files of the library, by name. */
async function library(): Promise<Map<string, AssetInfo>> {
  return new Map((await invoke(page, 'assets.list', {})).map((asset) => [asset.name, asset]));
}

/** The names of the files in the project's media list. */
async function projectMedia(): Promise<string[]> {
  return ((await savedProject(page)).project.media as { name: string }[]).map(
    (asset) => asset.name,
  );
}

/** Waits until the project's media list names `name`. */
async function listed(name: string, timeoutMs = 60_000): Promise<void> {
  await untilValue(projectMedia, (names) => names.includes(name), { timeoutMs, intervalMs: 200 });
}

/** What the file of the sample is, as the filesystem tells (to show the original was not touched). */
async function untouched(file: string): Promise<{ size: number; mtimeMs: number }> {
  const info = await stat(file);
  return { size: info.size, mtimeMs: info.mtimeMs };
}

/** Starts noting the import events the page gets (the jobs started, and how each ended). */
async function watchImports(): Promise<void> {
  await page.evaluate(() => {
    const note = { jobs: [] as string[], ended: [] as { jobId: string; error: string | null }[] };
    (window as unknown as { __importEvents: typeof note }).__importEvents = note;
    window.ord!.on('media.importProgress', (progress) => {
      if (!note.jobs.includes(progress.jobId)) note.jobs.push(progress.jobId);
    });
    window.ord!.on('media.importDone', (done) => {
      note.ended.push({ jobId: done.jobId, error: done.error?.code ?? null });
    });
  });
}

/** The import events noted since `watchImports`. */
async function watched(): Promise<{
  jobs: string[];
  ended: { jobId: string; error: string | null }[];
}> {
  return page.evaluate(
    () =>
      (
        window as unknown as {
          __importEvents: { jobs: string[]; ended: { jobId: string; error: string | null }[] };
        }
      ).__importEvents,
  );
}

/** Makes ffmpeg unfindable for the app (a program that is not there is what the user chose). */
async function withoutFfmpeg(): Promise<void> {
  await answerImportDialog(launched.app, ['/nonexistent/ffmpeg']);
  const token = await invoke(page, 'dialog.pickExecutable', { title: 'ffmpeg' });
  const info = await invoke(page, 'ffmpeg.configure', { token });
  expect(info.found).toBe(false);
}

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await openAutoStudio(launched);
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.click('[data-tab="media"]');
}, 120_000);

// A test that failed must not leave the import panel over the page, or ffmpeg hidden from the
// app, for the tests after it.
afterEach(async () => {
  if (!page) return;
  try {
    await closeOpenDialogs(page);
  } finally {
    await withFfmpegFound(page);
  }
});

afterAll(async () => {
  await launched?.close();
});

describeWithFfmpeg('Add file and the import panel', () => {
  describeWithLocalData('with the media samples', [LOCAL_FILES.mediaSampleManifest], () => {
    it('says a file is ready, copies it or links it, and never writes to the original', async () => {
      const file = sample('aac-48k.mp4');
      const before = await untouched(file);
      await openImportPanel(launched, [file]);
      const card = page.locator(`${PANEL} [data-verdict-card]`);
      expect(await card.getAttribute('data-verdict-card')).toBe('ready');
      expect(await card.textContent()).toContain('Ready to use');
      // The facts, every one with the green dot of a file read as it is.
      expect(
        await page.locator(`${PANEL} [data-part="facts"] [data-verdict="direct"]`).count(),
      ).toBeGreaterThan(4);
      expect(
        await page.locator(`${PANEL} [data-part="facts"] [data-verdict="convert"]`).count(),
      ).toBe(0);
      // A file is linked by default; Copy is a choice, and the button says what it does.
      expect(await page.locator(`${PANEL} [data-store="link"]`).isChecked()).toBe(true);
      expect((await page.textContent(`${PANEL} [data-action="confirm"]`))?.trim()).toBe(
        'Link file',
      );
      await page.locator(`${PANEL} [data-store="copy"]`).check();
      expect((await page.textContent(`${PANEL} [data-action="confirm"]`))?.trim()).toBe(
        'Copy into library',
      );
      await page.locator(`${PANEL} [data-store="link"]`).check();
      await shot('ready');
      await confirmImportPanel(page);
      await listed('aac-48k.mp4');
      const info = (await library()).get('aac-48k.mp4')!;
      expect(info).toMatchObject({ type: 'mp4', linked: true });
      expect(info.sha256).toMatch(/^link-[0-9a-f]{32}$/);
      // The row says how the file is kept.
      await page.waitForSelector(`[data-media="${info.sha256}"] [data-mark="linked"]`);
      expect(await untouched(file)).toEqual(before);
      // Nothing of the file is in the library folder.
      const state = await invoke(page, 'media.status', { keys: [info.sha256] });
      expect(state).toMatchObject([{ state: 'ok', note: null, indexed: true }]);

      // Offered again, the file is in the library: the panel shows a frame of it, not an icon.
      await openImportPanel(launched, [file]);
      await page.waitForSelector(`${PANEL} .ip-head__icon canvas[data-thumb="ready"]`, {
        timeout: 30_000,
      });
      expect(
        await page.locator(`${PANEL} .ip-head__icon canvas`).evaluate((canvas) => {
          const { width, height } = canvas as HTMLCanvasElement;
          return { width, height };
        }),
      ).toMatchObject({ height: 108 });
      await shot('ready-known');
      await page.click(`${PANEL} [data-action="cancel"]`);
      await page.waitForSelector(PANEL, { state: 'detached' });
    });

    it('copies a file into the library when that is chosen', async () => {
      await openImportPanel(launched, [sample('vp9-opus.webm')]);
      await page.locator(`${PANEL} [data-store="copy"]`).check();
      await confirmImportPanel(page);
      await listed('vp9-opus.webm');
      const info = (await library()).get('vp9-opus.webm')!;
      expect(info.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(info.linked).toBeUndefined();
      expect(info.sounds).toEqual({ tracks: [0], mix: false });
      await page.waitForSelector(`[data-media="${info.sha256}"] [data-mark="copied"]`);
    });

    it('picks any of the sound tracks of a video, each as a clip or mixed into one', async () => {
      // Three tracks (440, 660 and 880 Hz); the files differ so that each is a file of its own.
      const make = (name: string, tone: number): string => {
        const file = path.join(launched.tempDir, name);
        ffmpeg([
          ...['-f', 'lavfi', '-i', `testsrc=size=160x90:rate=10:duration=1.${tone}`],
          ...[440, 660, 880].flatMap((hz) => [
            ...['-f', 'lavfi', '-i', `sine=frequency=${hz}:sample_rate=48000:duration=1`],
          ]),
          ...['-map', '0:v', '-map', '1:a', '-map', '2:a', '-map', '3:a'],
          ...['-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', file],
        ]);
        return file;
      };
      const boxes = `${PANEL} .ip-sounds input[type="checkbox"]`;
      await openImportPanel(launched, [make('three-a.mkv', 1)]);
      // One box for each track, all checked, and the mix box unchecked.
      expect(
        await page
          .locator(boxes)
          .evaluateAll((all) => all.map((b) => (b as HTMLInputElement).checked)),
      ).toEqual([true, true, true, false]);
      await page.locator(`${PANEL} [data-sound="track-1"]`).uncheck();
      await shot('tracks-1-and-3');
      await confirmImportPanel(page);
      await listed('three-a.mkv');
      expect((await library()).get('three-a.mkv')!.sounds).toEqual({ tracks: [0, 2], mix: false });

      await openImportPanel(launched, [make('three-b.mkv', 2)]);
      await page.locator(`${PANEL} [data-sound="mix"]`).check();
      await page.locator(`${PANEL} [data-sound="track-0"]`).uncheck();
      // Two tracks are left; the mix applies.
      expect(await page.locator(`${PANEL} [data-sound="mix"]`).isChecked()).toBe(true);
      await confirmImportPanel(page);
      await listed('three-b.mkv');
      expect((await library()).get('three-b.mkv')!.sounds).toEqual({ tracks: [1, 2], mix: true });

      // Mix asked for and then down to one track: the choice is that one track, not mixed.
      await openImportPanel(launched, [make('three-d.mkv', 4)]);
      await page.locator(`${PANEL} [data-sound="mix"]`).check();
      await page.locator(`${PANEL} [data-sound="track-0"]`).uncheck();
      await page.locator(`${PANEL} [data-sound="track-1"]`).uncheck();
      expect(await page.locator(`${PANEL} [data-sound="mix"]`).isDisabled()).toBe(true);
      await confirmImportPanel(page);
      await listed('three-d.mkv');
      expect((await library()).get('three-d.mkv')!.sounds).toEqual({ tracks: [2], mix: false });

      // Nothing checked: no sound.
      await openImportPanel(launched, [make('three-c.mkv', 3)]);
      for (const n of [0, 1, 2]) await page.locator(`${PANEL} [data-sound="track-${n}"]`).uncheck();
      expect(await page.locator(`${PANEL} [data-sound="mix"]`).isDisabled()).toBe(true);
      await confirmImportPanel(page);
      await listed('three-c.mkv');
      expect((await library()).get('three-c.mkv')!.sounds).toEqual({ tracks: [], mix: false });
    });

    it("explains why a phone's HDR movie is converted, and converts it with the choices made", async () => {
      // ORD_E2E_NO_ZSCALE=1 runs this on a build without tone mapping, as on a computer whose
      // ffmpeg lacks zscale.
      const forced = process.env.ORD_E2E_NO_ZSCALE === '1';
      if (forced) {
        expect(await withoutZscale(launched, path.join(launched.tempDir, 'no-zscale'))).toBe(true);
      }
      const toneMaps = await canToneMap(page);
      if (forced) expect(toneMaps).toBe(false);
      await openImportPanel(launched, [sample('iphone-hlg.mov')]);
      const card = page.locator(`${PANEL} [data-verdict-card]`);
      expect(await card.getAttribute('data-verdict-card')).toBe('convert');
      const text = (await card.textContent()) ?? '';
      expect(text).toContain('Needs conversion');
      expect(text).toContain('HEVC');
      // The card says what this ffmpeg can do with the colors of an HDR movie.
      if (toneMaps) expect(text).toContain('tone mapped');
      else expect(text).toContain('cannot tone map HDR');
      expect(text).toContain('Rotation applied');
      expect(text).toContain('Frame rate made constant');
      expect(text).toContain('H.264 SDR MP4');
      // Only a copy can be kept: the link is off, and the main button converts.
      expect(await page.locator(`${PANEL} [data-store="link"]`).isDisabled()).toBe(true);
      expect((await page.textContent(`${PANEL} [data-action="confirm"]`))?.trim()).toBe(
        'Convert & import',
      );
      await page.click(`${PANEL} [data-segmented="import-quality"] [data-value="high"]`);
      await page.click(`${PANEL} [data-segmented="import-size"] [data-value="half"]`);
      await shot('convert');
      await confirmImportPanel(page);
      await listed('iphone-hlg.mp4');
      const info = (await library()).get('iphone-hlg.mp4')!;
      expect(info).toMatchObject({ type: 'mp4' });
      expect(info.converted).toContain('HEVC');
      expect(info.converted).toContain('H.264');
      await page.waitForSelector(`[data-media="${info.sha256}"] [data-mark="converted"]`);
      await page.waitForSelector(`[data-media="${info.sha256}"] [data-mark="copied"]`);
    });

    it.skipIf(process.platform === 'win32')(
      'warns that the colors will look washed out when this ffmpeg cannot tone map',
      async () => {
        expect(
          await withoutZscale(launched, path.join(launched.tempDir, 'no-zscale-warning')),
        ).toBe(true);
        try {
          await openImportPanel(launched, [sample('hevc-pq.mp4')]);
          const card = page.locator(`${PANEL} [data-verdict-card]`);
          expect(await card.getAttribute('data-verdict-card')).toBe('convert');
          expect(await card.textContent()).toContain(
            'This ffmpeg cannot tone map HDR, so the colors will look washed out after the conversion.',
          );
        } finally {
          await closeOpenDialogs(page);
        }
      },
    );

    it('says what stops a file that has to be converted when there is no ffmpeg, and checks again', async () => {
      await withoutFfmpeg();
      await openImportPanel(launched, [sample('prores-pcm.mov')]);
      const card = page.locator(`${PANEL} [data-verdict-card]`);
      expect(await card.getAttribute('data-verdict-card')).toBe('blocked');
      const text = (await card.textContent()) ?? '';
      expect(text).toContain('Cannot import this file yet');
      expect(text).toContain('converting it needs ffmpeg, which was not found');
      expect(text).toContain('winget install Gyan.FFmpeg');
      expect(text).toContain('Settings › Video export › ffmpeg');
      expect(await page.locator(`${PANEL} [data-action="confirm"]`).isDisabled()).toBe(true);
      expect(
        await page.locator(`${PANEL} [data-part="facts"] [data-verdict="blocked"]`).count(),
      ).toBeGreaterThan(0);
      await shot('cannot-import');
      // The user installs it, and checks again: the card turns into the conversion's.
      await withFfmpegFound(page);
      await page.click(`${PANEL} [data-action="recheck"]`);
      await page.waitForSelector(`${PANEL} [data-verdict-card="convert"]`);
      expect(await page.locator(`${PANEL} [data-action="confirm"]`).isDisabled()).toBe(false);
      await page.click(`${PANEL} [data-action="cancel"]`);
      await page.waitForSelector(PANEL, { state: 'detached' });
      expect(await projectMedia()).not.toContain('prores-pcm.mp4');
    });

    it('has ffmpeg read a file the app cannot: converts what it reads, and does not call it damaged', async () => {
      // A NUT file: the app does not read the format, ffmpeg does (it is in every build).
      const nut = path.join(launched.tempDir, 'clip.nut');
      ffmpeg([
        '-f',
        'lavfi',
        '-i',
        'testsrc=size=160x120:rate=10:duration=1',
        '-c:v',
        'mpeg4',
        nut,
      ]);
      await openImportPanel(launched, [nut]);
      const card = page.locator(`${PANEL} [data-verdict-card]`);
      expect(await card.getAttribute('data-verdict-card')).toBe('convert');
      expect(await card.textContent()).not.toMatch(/damaged|cannot be read/i);
      expect((await page.textContent(`${PANEL} [data-action="confirm"]`))?.trim()).toBe(
        'Convert & import',
      );
      await closeOpenDialogs(page);
      // Neither the app nor ffmpeg reads this: it may be damaged, and ffmpeg says why.
      const broken = path.join(launched.tempDir, 'broken.mov');
      await writeFile(
        broken,
        Buffer.from([0, 0, 0, 20, ...Buffer.from('ftypqt  '), 1, 2, 3, 4, 5]),
      );
      await openImportPanel(launched, [broken]);
      const refused = page.locator(`${PANEL} [data-verdict-card]`);
      expect(await refused.getAttribute('data-verdict-card')).toBe('refused');
      expect(await refused.textContent()).toContain(
        'The file may be damaged or incomplete (ffmpeg says:',
      );
    });

    it('lists several files, converts and copies what can be imported, and leaves what cannot', async () => {
      const replay = path.join(launched.tempDir, 'Someone - Some Song.osr');
      await writeFile(replay, 'not a replay');
      const notes = path.join(launched.tempDir, 'notes.txt');
      await writeFile(notes, 'nothing to see');
      await openImportPanel(launched, [
        sample('obs-mkv.mkv'),
        sample('hevc-pq.mp4'),
        sample('mono.m4a'),
        replay,
        notes,
      ]);
      const outcomes = await page
        .locator(`${PANEL} [data-file]`)
        .evaluateAll((rows) => rows.map((row) => row.getAttribute('data-outcome')));
      expect(outcomes).toEqual(['ready', 'convert', 'ready', 'refused', 'refused']);
      const results = await page
        .locator(`${PANEL} [data-result]`)
        .evaluateAll((badges) => badges.map((badge) => badge.getAttribute('data-result')));
      expect(results).toEqual(['ready', 'convert', 'ready', 'blocked', 'library']);
      expect(await page.textContent(`${PANEL} [data-part="summary"]`)).toMatch(
        /^2 ready · 1 to convert · 1 cannot be imported · 1 not media$/,
      );
      expect((await page.textContent(`${PANEL} [data-action="confirm"]`))?.trim()).toBe(
        'Import all (3)',
      );
      // Details open the facts of one file.
      await page.locator(`${PANEL} [data-file] [data-action="details"]`).first().click();
      await page.waitForSelector(`${PANEL} .ip-row__details [data-part="facts"]`);
      await shot('several');
      await confirmImportPanel(page);
      await listed('obs-mkv.mkv');
      await listed('mono.m4a');
      await listed('hevc-pq.mp4');
      const names = await projectMedia();
      expect(names).toEqual(expect.arrayContaining(['obs-mkv.mkv', 'mono.m4a', 'hevc-pq.mp4']));
      expect(names).not.toContain('notes.txt');
    });

    it('cancels a conversion under way and adds nothing', async () => {
      await watchImports();
      await openImportPanel(launched, [sample('long-90min.wav')]);
      expect((await page.textContent(`${PANEL} [data-action="confirm"]`))?.trim()).toBe(
        'Convert & import',
      );
      await confirmImportPanel(page);
      // The job has its row, with its bar and a Cancel.
      const job = page.locator('[data-job]');
      await job.waitFor({ timeout: 20_000 });
      await untilValue(
        async () => (await job.locator('[data-job-text]').textContent()) ?? '',
        (text) => text.startsWith('Converting'),
        { timeoutMs: 20_000 },
      );
      await shot('progress');
      const jobId = await job.getAttribute('data-job');
      await job.locator('[data-media-cancel]').click();
      const ended = await untilValue(
        async () => watched(),
        (started) => started.ended.length > 0,
        { timeoutMs: 30_000 },
      );
      expect(ended.ended).toEqual([{ jobId, error: 'CANCELLED' }]);
      await page.waitForSelector('[data-job]', { state: 'detached' });
      expect(await projectMedia()).not.toContain('long-90min.m4a');
    });

    it('starts from what the settings say: the size from which files are linked, and the quality', async () => {
      // The default is All files: a file is linked, however small.
      const big = sample('long-2h.mkv');
      await openImportPanel(launched, [big]);
      expect(await page.locator(`${PANEL} [data-store="link"]`).isChecked()).toBe(true);
      await page.click(`${PANEL} [data-action="cancel"]`);
      await page.waitForSelector(PANEL, { state: 'detached' });
      // Never linking makes it a copy by default, and High is the quality offered.
      await page.click('#player-settings-button');
      await page.waitForSelector('.settings');
      await page.click('[data-category="media"]');
      await page.waitForSelector('.settings__page[data-category="media"]');
      await page.click('[data-select="media-link-above"] .select__btn');
      await page.click('[data-select="media-link-above"] [data-value="never"]');
      await page.click('[data-segmented="media-quality"] [data-value="high"]');
      await page.click('[data-segmented="media-sounds"] [data-value="mixed"]');
      await shot('settings');
      await page.click('[data-settings="close"]');
      await page.waitForSelector('.settings', { state: 'detached' });
      await openImportPanel(launched, [big, sample('obs-mkv.mkv')]);
      const rows = page.locator(`${PANEL} [data-file]`);
      expect(
        await rows
          .nth(0)
          .locator('[data-segmented="import-store"] [aria-checked="true"]')
          .textContent(),
      ).toBe('Copy');
      expect(
        await rows
          .nth(1)
          .locator('[data-segmented="import-sound"] [aria-checked="true"]')
          .textContent(),
      ).toBe('Mixed');
      await page.click(`${PANEL} [data-action="cancel"]`);
      await page.waitForSelector(PANEL, { state: 'detached' });
    });
  });
});
