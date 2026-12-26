// Helpers of the end-to-end tests that export real videos: queueing a job from the page, waiting
// for the render window to finish it, and reading the file back with ffprobe and ffmpeg.
import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { isFinishedItem, parseOsr } from '@ord/core';
import type {
  ExportFinishedItem,
  ExportJob,
  ExportQueueItem,
  PlayExtent,
  ReplayInfo,
} from '@ord/core';
import type { Page } from 'playwright';
import { expect } from 'vitest';
import { makeZip } from '../test-support/archives.ts';
import type { ZipEntry } from '../test-support/archives.ts';
import { FFMPEG, FFPROBE } from '../test-support/ffmpeg.ts';
import { answerImportDialog, invoke, screenshotDir } from './launch.ts';
import type { LaunchedApp } from './launch.ts';

/**
 * The folder an export test writes its sample frames to: `ORD_EXPORT_FRAMES_DIR` when set, else
 * `test-results/e2e/<name>`.
 */
export function exportFramesDir(name: string): string {
  const named = process.env.ORD_EXPORT_FRAMES_DIR;
  return named ? path.resolve(named) : path.join(screenshotDir, name);
}

/** The library key of the difficulty named `filename`. */
export async function difficultyKey(
  page: Page,
  filename: string,
): Promise<{ setId: string; md5: string }> {
  const sets = await invoke(page, 'library.listBeatmapSets', {});
  for (const set of sets) {
    const difficulty = set.difficulties.find((d) => d.filename === filename);
    if (difficulty) return { setId: set.id, md5: difficulty.md5 };
  }
  throw new Error(`${filename} is not in the library`);
}

/** Every file of a folder and its subfolders, for an .osz. */
async function folderEntries(folder: string, prefix = ''): Promise<ZipEntry[]> {
  const entries: ZipEntry[] = [];
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    const file = path.join(folder, entry.name);
    const name = prefix + entry.name;
    if (entry.isDirectory()) entries.push(...(await folderEntries(file, `${name}/`)));
    else if (entry.isFile()) entries.push({ name, data: await readFile(file), deflate: true });
  }
  return entries;
}

/** A real replay and the `.osu` file it was played on (in its beatmap set's folder). */
export interface RealPlay {
  readonly replayFile: string;
  readonly beatmapFile: string;
}

/** A real play in the library: its difficulty's key and its replay. */
export interface ImportedPlay {
  readonly beatmap: { setId: string; md5: string };
  readonly replay: ReplayInfo;
}

/**
 * Imports real plays through the import dialog: each beatmap set's folder packed into an .osz
 * (once per folder) and each replay copied under a neutral name, all in the app's temporary
 * folder. Resolves to the plays as the library lists them, in the same order.
 */
export async function importRealPlays(
  launched: LaunchedApp,
  plays: readonly RealPlay[],
): Promise<ImportedPlay[]> {
  const { page } = launched;
  const folders = [...new Set(plays.map((play) => path.dirname(play.beatmapFile)))];
  const picked = path.join(launched.tempDir, 'picked');
  await mkdir(picked, { recursive: true });
  const copies: string[] = [];
  for (const [i, play] of plays.entries()) {
    const osr = path.join(picked, `play-${i}.osr`);
    await writeFile(osr, await readFile(play.replayFile));
    copies.push(osr);
  }
  await importFolders(launched, folders, copies);

  const imported: ImportedPlay[] = [];
  for (const play of plays) {
    const beatmap = await difficultyKey(page, path.basename(play.beatmapFile));
    // Several replays of one difficulty are told apart by their score and combo.
    const header = parseOsr(await readFile(play.replayFile));
    const replays = await invoke(page, 'library.listReplays', {
      beatmapMd5: beatmap.md5,
    });
    const replay =
      replays.length === 1
        ? replays[0]
        : replays.find(
            (candidate) =>
              candidate.score === header.score && candidate.maxCombo === header.maxCombo,
          );
    if (!replay) throw new Error(`The replay ${path.basename(play.replayFile)} was not imported`);
    imported.push({ beatmap, replay });
  }
  return imported;
}

/**
 * Imports beatmap set folders (each packed into an .osz in the app's temporary folder) and the
 * replay files `replays` through the import dialog, and waits until the library lists the sets.
 */
async function importFolders(
  launched: LaunchedApp,
  folders: readonly string[],
  replays: readonly string[] = [],
): Promise<void> {
  const { page } = launched;
  const picked = path.join(launched.tempDir, 'picked');
  await mkdir(picked, { recursive: true });
  const files: string[] = [];
  for (const [i, folder] of folders.entries()) {
    const osz = path.join(picked, `set-${i}.osz`);
    await writeFile(osz, makeZip(await folderEntries(folder)));
    files.push(osz);
  }
  await answerImportDialog(launched.app, [...files, ...replays]);
  await page.waitForSelector('#beatmap-sets[data-state="ready"]');
  await page.click('#import-button');
  await page.click('[data-item="import-files"]');
  await finishImport(page, folders.length);
}

/** The question an import asks when a beatmap set in it has a video. */
const VIDEO_QUESTION = 'dialog[data-dialog="import-videos"]';

/**
 * Waits until the library lists `sets` beatmap sets. An import of a set with a video asks first
 * whether to keep the video; the answer here is "without", which keeps the import small. That
 * branch runs only when an export test imports a real beatmap that has a video (the synthetic
 * maps have none); the app's own question is covered by `import-videos.e2e.ts` and
 * `beatmap-video.e2e.ts`. Fails with a message of its own when the import neither asks nor ends.
 */
async function finishImport(page: Page, sets: number): Promise<void> {
  const done = `#beatmap-sets[data-count="${sets}"]`;
  const timeout = 120_000;
  const first = await Promise.race([
    page.waitForSelector(VIDEO_QUESTION, { timeout }).then(() => 'question' as const),
    page.waitForSelector(done, { timeout }).then(() => 'done' as const),
  ]).catch(() => null);
  if (first === null) {
    throw new Error(
      `The import of ${sets} beatmap set(s) neither asked about videos nor finished within ${timeout / 1000} s`,
    );
  }
  if (first === 'question') {
    await page.click(`${VIDEO_QUESTION} [data-action="without-videos"]`);
    await page.waitForSelector(done, { timeout });
  }
}

/**
 * Waits for the export dialog to take the job its start button was pressed for: the dialog goes
 * away when the job is queued. A project with a missing file asks first (the question opens while
 * the export dialog stays); that is answered with "export anyway", the video drawing "Media
 * offline". Resolves to whether the question was asked. When neither happens in 30 s it resolves
 * all the same, for the caller to say what the dialog shows.
 */
export async function afterExportStart(page: Page): Promise<boolean> {
  const question = 'dialog[data-dialog="offline"][open]';
  await page
    .waitForFunction(
      ([offline, exporting]) =>
        document.querySelector(offline!) !== null || document.querySelector(exporting!) === null,
      [question, 'dialog[data-dialog="export"]'],
      { timeout: 30_000 },
    )
    .catch(() => null);
  const asked = (await page.locator(question).count()) > 0;
  if (asked) await page.click('[data-offline-action="export"]');
  return asked;
}

/**
 * Collects the render window's console (it logs `Drew … frames in … s` for each job) and its
 * errors.
 */
export function watchRenderWindow(launched: LaunchedApp): { log: string[]; errors: string[] } {
  const log: string[] = [];
  const errors: string[] = [];
  launched.app.on('window', (window) => {
    window.on('console', (message) => {
      if (!window.url().includes('/export.html')) return;
      log.push(message.text());
      if (message.type() === 'error') errors.push(message.text());
    });
    window.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  });
  return { log, errors };
}

/**
 * A finished queue item with the job the test queued for it (the queue itself no longer keeps
 * the job of an item that has ended).
 */
export type ExportedItem = ExportFinishedItem & { job: ExportJob };

export { queuedJob } from '../test-support/export-job.ts';

/** The jobs the page was told of, by item id (see `rememberQueuedJobs`). */
interface RememberedJobs {
  __ordRememberedJobs?: Record<string, ExportJob>;
}

/**
 * Makes the page keep the job of every item it is told of from now on, so that a test can have
 * the job of an export that ended before the test could read it (the queue drops the job of an
 * item that ended). Call it before the export is queued.
 */
export async function rememberQueuedJobs(page: Page): Promise<void> {
  await page.evaluate(() => {
    const memory = window as unknown as RememberedJobs;
    if (memory.__ordRememberedJobs !== undefined) return;
    const jobs: Record<string, ExportJob> = {};
    memory.__ordRememberedJobs = jobs;
    window.ord!.on('export.changed', (state) => {
      for (const item of state.items) if ('job' in item) jobs[item.id] = item.job;
    });
  });
}

/** The job of item `id` as `rememberQueuedJobs` kept it. */
export async function rememberedJob(page: Page, id: string): Promise<ExportJob> {
  const job = await page.evaluate(
    (wanted) => (window as unknown as RememberedJobs).__ordRememberedJobs?.[wanted] ?? null,
    id,
  );
  if (job === null) throw new Error(`The page was not told of the job of ${id}`);
  return job;
}

/**
 * Queues `job` and waits for it to end; resolves to its finished queue item, with `job`.
 */
export async function runExport(
  page: Page,
  job: ExportJob,
  timeoutMs = 600_000,
): Promise<ExportedItem> {
  if (process.env.ORD_FINGERPRINT_DIR) {
    // The sound is kept as samples too, for the comparison (the storage the two windows share).
    await page.evaluate(() => localStorage.setItem('ordTestKeepAudio', '1'));
  }
  const queued = await invoke(page, 'export.enqueue', { job });
  return { ...(await exportEnd(page, queued.id, timeoutMs)), job };
}

/**
 * How often the queue is read as well while a job is waited for, ms: only a safety net in case an
 * `export.changed` event is missed; the wait itself follows the events.
 */
const EXPORT_RECHECK_MS = 5000;

/**
 * Waits for the queued job `id` to end; resolves to its finished queue item. The wait runs in the
 * page, on its `export.changed` events: the queue (its other items and their jobs) is not
 * carried to the test again and again, only the finished item of `id` is.
 */
export async function exportEnd(
  page: Page,
  id: string,
  timeoutMs = 600_000,
): Promise<ExportFinishedItem> {
  const item = await page.evaluate(
    ({ wanted, limit, recheck }) =>
      new Promise<ExportQueueItem>((resolve, reject) => {
        const bridge = window.ord!;
        let last = 'queued';
        const stop = (): void => {
          clearTimeout(timer);
          clearInterval(again);
          unsubscribe();
        };
        const look = (items: readonly ExportQueueItem[]): void => {
          const found = items.find((candidate) => candidate.id === wanted);
          if (!found) {
            stop();
            reject(new Error('The job left the queue'));
            return;
          }
          last = found.state;
          if (found.state === 'done' || found.state === 'failed' || found.state === 'cancelled') {
            stop();
            resolve(found);
          }
        };
        const read = async (): Promise<void> => {
          const result = await bridge.invoke('export.queue', {});
          if (result.ok) look(result.value.items);
        };
        const timer = setTimeout(() => {
          stop();
          reject(new Error(`The export did not end in time (${last})`));
        }, limit);
        const unsubscribe = bridge.on('export.changed', (state) => look(state.items));
        const again = setInterval(() => void read(), recheck);
        void read();
      }),
    { wanted: id, limit: timeoutMs, recheck: EXPORT_RECHECK_MS },
  );
  if (!isFinishedItem(item)) throw new Error(`The export ${id} is ${item.state}, not ended`);
  if (item.state === 'done') await keepFingerprint(page, item);
  return item;
}

export interface ProbedVideo {
  durationSeconds: number;
  video: { codec: string; width: number; height: number; frames: number; fps: string } | null;
  /** The audio stream; its duration is the stream's own, apart from the file's. */
  audio: { codec: string; sampleRate: number; channels: number; durationSeconds: number } | null;
}

/** What ffprobe says of the file (counting the decoded video frames). */
export function probe(file: string): ProbedVideo {
  const result = spawnSync(
    FFPROBE,
    ['-v', 'error', '-count_frames', '-show_streams', '-show_format', '-of', 'json', file],
    { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, windowsHide: true },
  );
  if (result.status !== 0) throw new Error(`ffprobe failed: ${result.stderr}`);
  const parsed = JSON.parse(result.stdout) as {
    format: { duration: string };
    streams: {
      codec_type: string;
      codec_name: string;
      width?: number;
      height?: number;
      nb_read_frames?: string;
      avg_frame_rate?: string;
      sample_rate?: string;
      channels?: number;
      duration?: string;
    }[];
  };
  const video = parsed.streams.find((stream) => stream.codec_type === 'video');
  const audio = parsed.streams.find((stream) => stream.codec_type === 'audio');
  return {
    durationSeconds: Number(parsed.format.duration),
    video: video
      ? {
          codec: video.codec_name,
          width: video.width ?? 0,
          height: video.height ?? 0,
          frames: Number(video.nb_read_frames),
          fps: video.avg_frame_rate ?? '',
        }
      : null,
    audio: audio
      ? {
          codec: audio.codec_name,
          sampleRate: Number(audio.sample_rate),
          channels: audio.channels ?? 0,
          durationSeconds: Number(audio.duration),
        }
      : null,
  };
}

/** The MD5 of every decoded video frame (ffmpeg's `framemd5`), in order. */
export function frameHashes(file: string): string[] {
  const result = spawnSync(
    FFMPEG,
    ['-v', 'error', '-i', file, '-map', '0:v:0', '-f', 'framemd5', '-'],
    { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, windowsHide: true },
  );
  if (result.status !== 0) throw new Error(`ffmpeg failed: ${result.stderr}`);
  return result.stdout
    .split('\n')
    .filter((line) => line !== '' && !line.startsWith('#'))
    .map((line) => line.split(',').at(-1)?.trim() ?? '');
}

/** The frame at `seconds` of `file` in grey levels (one byte a pixel, rows top first). */
export function greyFrame(file: string, seconds: number): Buffer {
  const result = spawnSync(
    FFMPEG,
    [
      '-v',
      'error',
      '-ss',
      String(seconds),
      '-i',
      file,
      '-frames:v',
      '1',
      '-f',
      'rawvideo',
      '-pix_fmt',
      'gray',
      '-',
    ],
    { maxBuffer: 64 * 1024 * 1024, windowsHide: true },
  );
  if (result.status !== 0) throw new Error(`ffmpeg failed: ${result.stderr.toString()}`);
  return result.stdout;
}

/**
 * The mean difference of two grey frames `width` pixels wide in a rectangle of them (0–255): near
 * 0 where they show the same.
 */
export function regionDifference(
  a: Buffer,
  b: Buffer,
  width: number,
  rect: { x: number; y: number; width: number; height: number },
): number {
  let sum = 0;
  for (let y = rect.y; y < rect.y + rect.height; y++) {
    for (let x = rect.x; x < rect.x + rect.width; x++) {
      sum += Math.abs(a[y * width + x]! - b[y * width + x]!);
    }
  }
  return sum / (rect.width * rect.height);
}

/** Writes the frame at `seconds` of `file` as a PNG. */
export function extractFrame(file: string, seconds: number, png: string): void {
  mkdirSync(path.dirname(png), { recursive: true });
  const result = spawnSync(
    FFMPEG,
    ['-v', 'error', '-y', '-ss', String(seconds), '-i', file, '-frames:v', '1', png],
    { encoding: 'utf8', windowsHide: true },
  );
  if (result.status !== 0) throw new Error(`ffmpeg failed: ${result.stderr}`);
}

/** The hidden render window that draws the exports of `page`'s app. */
export function renderWindowOf(page: Page): Page {
  const renderWindow = page
    .context()
    .pages()
    .find((candidate) => candidate.url().includes('/export.html'));
  if (!renderWindow) throw new Error('The render window is gone');
  return renderWindow;
}

/**
 * A hash of the audio the render window mixed for the export `item` (its float PCM, before it was
 * encoded; the test build's hook): the same mix gives the same hash, whatever the encoder does.
 */
export async function mixedAudioHash(page: Page, item: ExportQueueItem): Promise<string> {
  const renderWindow = renderWindowOf(page);
  const hash = await renderWindow.evaluate(
    (id) => window.__ordTestExports?.exports[id]?.audio.mix?.hash ?? null,
    item.id,
  );
  if (hash === null)
    throw new Error('The test hook has no audio of the export (not a test build?)');
  return hash;
}

/**
 * Has the render window hash the pixels of the frames `which` (places among those the next jobs
 * draw) for `drawnFrameHashes`; it hashes none unless asked, as that takes longer than drawing one.
 */
export async function hashDrawnFrames(
  page: Page,
  which: 'all' | readonly number[] = 'all',
): Promise<void> {
  const wanted = process.env.ORD_FINGERPRINT_DIR ? 'all' : which;
  await page.evaluate(
    (asked) => localStorage.setItem('ordTestHashFrames', asked),
    wanted === 'all' ? wanted : JSON.stringify(wanted),
  );
}

/**
 * `hashes` (by frame) once every frame of `which` has one, out of the `frameCount` an export drew.
 * The list `hashDrawnFrames` made stays in the page's storage: an export that a test did not ask
 * anything for has the hashes of the last list only, and two such exports would compare equal.
 */
export function everyHash(
  hashes: readonly (string | null | undefined)[],
  frameCount: number,
  which: 'all' | readonly number[],
): string[] {
  const wanted = which === 'all' ? Array.from({ length: frameCount }, (_, index) => index) : which;
  const missing = wanted.filter((index) => typeof hashes[index] !== 'string');
  if (wanted.length === 0 || missing.length > 0) {
    throw new Error(
      `${missing.length} of ${wanted.length} frames of the export were not hashed (${missing.slice(0, 5).join(', ')}): call hashDrawnFrames for them before it`,
    );
  }
  return hashes as string[];
}

/**
 * The hashes of the pixels the render window drew for the export `item`, by frame, read
 * back before they were encoded (the test build's hook). Unlike `frameHashes`, they do not
 * depend on the encoder: WebCodecs and x264 with a peak bitrate (VBV) on several threads may
 * encode the same pictures differently from run to run. Call `hashDrawnFrames` before the export,
 * with the same `which`; it throws when one of them has no hash.
 */
export async function drawnFrameHashes(
  page: Page,
  item: ExportQueueItem,
  which: 'all' | readonly number[] = 'all',
): Promise<string[]> {
  const drawn = await renderWindowOf(page).evaluate((id) => {
    const found = window.__ordTestExports?.exports[id];
    return found ? { hashes: found.frameHashes, frameCount: found.frameCount } : null;
  }, item.id);
  if (drawn === null)
    throw new Error('The test hook has nothing of the export (not a test build?)');
  return everyHash(drawn.hashes, drawn.frameCount, which);
}

/**
 * The extent of the play export `item` drew (the render window's test hook): where it starts and
 * ends, when it fails, its speed.
 */
export async function exportedExtent(page: Page, item: ExportQueueItem): Promise<PlayExtent> {
  const renderWindow = renderWindowOf(page);
  const extent = await renderWindow.evaluate(
    (id) => window.__ordTestExports?.exports[id]?.extent ?? null,
    item.id,
  );
  if (extent === null)
    throw new Error('The test hook has nothing of the export (not a test build?)');
  return extent;
}

/** The names a finished export's fingerprint files were given, by their base name (to number repeats). */
const fingerprintNames = new Map<string, number>();

/** A stage name (`mix`, `media:<hash>`) as part of a file name. */
const slug = (stage: string): string => stage.replace(/[^A-Za-z0-9._-]/g, '-');

/**
 * With `ORD_FINGERPRINT_DIR` set, writes a fingerprint of every finished export to the folder, so
 * that two builds can be compared (`scripts/compare-fingerprints.mjs`): `<test file>--<export
 * file>.json` holds the hash of every drawn frame's pixels (read back before they were encoded)
 * and, for each sound the export mixed (`mix`, and `media:<hash>` for each media file's sound),
 * its hash, format and a file `<same name>.<stage>.f32` of its samples (planar 32-bit floats,
 * little-endian, channel after channel).
 */
async function keepFingerprint(page: Page, item: ExportQueueItem): Promise<void> {
  const folder = process.env.ORD_FINGERPRINT_DIR;
  if (!folder) return;
  await mkdir(folder, { recursive: true });
  const frames = await drawnFrameHashes(page, item);
  const taken = await renderWindowOf(page).evaluate((id) => {
    const found = window.__ordTestExports?.exports[id];
    const kept: Record<string, string> = {};
    for (const [stage, sound] of Object.entries(found?.audioPcm ?? {})) {
      const total = sound.channels.reduce((sum, channel) => sum + channel.length, 0);
      const bytes = new Uint8Array(total * 4);
      let at = 0;
      for (const channel of sound.channels) {
        bytes.set(new Uint8Array(channel.buffer, channel.byteOffset, channel.byteLength), at);
        at += channel.byteLength;
      }
      let text = '';
      for (let i = 0; i < bytes.length; i += 0x8000) {
        text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      }
      kept[stage] = btoa(text);
    }
    return { audio: found?.audio ?? {}, kept };
  }, item.id);
  const base = `${path.basename(expect.getState().testPath ?? 'test').replace(/\.e2e\.ts$/, '')}--${item.fileName}`;
  const repeat = (fingerprintNames.get(base) ?? 0) + 1;
  fingerprintNames.set(base, repeat);
  const name = repeat === 1 ? base : `${base}~${repeat}`;
  const audio: Record<string, unknown> = {};
  for (const [stage, facts] of Object.entries(taken.audio)) {
    const data = taken.kept[stage];
    const file = data === undefined ? null : `${name}.${slug(stage)}.f32`;
    if (data !== undefined) await writeFile(path.join(folder, file!), Buffer.from(data, 'base64'));
    audio[stage] = { ...facts, file };
  }
  const text = JSON.stringify({ format: 'osu-replay-director/fingerprint', frames, audio });
  await writeFile(path.join(folder, `${name}.json`), `${text}\n`);
}

/**
 * Has the render window keep the pictures of the frames `indexes` (places among those the next
 * jobs draw): the list goes in the storage the two windows share.
 */
export async function keepExportFrames(page: Page, indexes: readonly number[]): Promise<void> {
  await page.evaluate((list) => {
    localStorage.setItem('ordTestKeepFrames', JSON.stringify(list));
  }, indexes);
}

/** The picture of frame `index` of the export `item`, as PNG bytes (see `keepExportFrames`). */
export async function exportedPicture(
  page: Page,
  item: ExportQueueItem,
  index: number,
): Promise<Buffer> {
  const url = await renderWindowOf(page).evaluate(
    ([id, at]) => window.__ordTestExports?.exports[id as string]?.pictures?.[at as number] ?? null,
    [item.id, index] as const,
  );
  if (url === null) throw new Error(`The export kept no picture of frame ${index}`);
  return Buffer.from(url.split(',')[1]!, 'base64');
}

/** The file a finished job wrote, in `folder`. */
export function videoFile(folder: string, item: ExportQueueItem): string {
  return path.join(folder, item.fileName);
}
