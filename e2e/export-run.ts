// Helpers of the end-to-end tests that export real videos: queueing a job from the page, waiting
// for the render window to finish it, and reading the file back with ffprobe and ffmpeg.
import { spawnSync } from 'node:child_process';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseOsr } from '@ord/core';
import type {
  ExportJob,
  ExportQueueItem,
  ExportQueueState,
  IpcResult,
  ReplayInfo,
} from '@ord/core';
import type { Page } from 'playwright';
import { makeZip } from '../test-support/archives.ts';
import type { ZipEntry } from '../test-support/archives.ts';
import { FFMPEG, FFPROBE } from '../test-support/ffmpeg.ts';
import { answerImportDialog } from './launch.ts';
import type { LaunchedApp } from './launch.ts';

/** Calls a channel from the main window's page. */
export async function invoke<T>(page: Page, channel: string, request: unknown): Promise<T> {
  const result = (await page.evaluate(
    ([name, body]) =>
      (
        window as unknown as {
          ord: { invoke: (channel: string, request: unknown) => Promise<unknown> };
        }
      ).ord.invoke(name as string, body),
    [channel, request] as const,
  )) as IpcResult<T>;
  if (!result.ok) throw new Error(`${channel}: ${result.error.code} ${result.error.message}`);
  return result.value;
}

/** The library key of the difficulty named `filename`. */
export async function difficultyKey(
  page: Page,
  filename: string,
): Promise<{ setId: string; md5: string }> {
  const sets = await invoke<{ id: string; difficulties: { filename: string; md5: string }[] }[]>(
    page,
    'library.listBeatmapSets',
    {},
  );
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
interface RealPlay {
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
  const picked = path.join(launched.tempDir, 'picked');
  await mkdir(picked, { recursive: true });
  const folders = [...new Set(plays.map((play) => path.dirname(play.beatmapFile)))];
  const files: string[] = [];
  for (const [i, folder] of folders.entries()) {
    const osz = path.join(picked, `set-${i}.osz`);
    await writeFile(osz, makeZip(await folderEntries(folder)));
    files.push(osz);
  }
  for (const [i, play] of plays.entries()) {
    const osr = path.join(picked, `play-${i}.osr`);
    await writeFile(osr, await readFile(play.replayFile));
    files.push(osr);
  }
  await answerImportDialog(launched.app, files);
  await page.waitForSelector('#beatmap-sets[data-state="ready"]');
  await page.click('#import-button');
  await page.click('[data-item="import-files"]');
  await page.waitForSelector(`#beatmap-sets[data-count="${folders.length}"]`);

  const imported: ImportedPlay[] = [];
  for (const play of plays) {
    const beatmap = await difficultyKey(page, path.basename(play.beatmapFile));
    // Several replays of one difficulty are told apart by their score and combo.
    const header = parseOsr(await readFile(play.replayFile));
    const replays = await invoke<ReplayInfo[]>(page, 'library.listReplays', {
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
 * Collects the render window's console (it logs `Drew … frames in … s` for each job) and its
 * errors.
 */
export function watchRenderWindow(launched: LaunchedApp): { log: string[]; errors: string[] } {
  const log: string[] = [];
  const errors: string[] = [];
  launched.app.on('window', (window) => {
    window.on('console', (message) => {
      if (!window.url().includes('#export')) return;
      log.push(message.text());
      if (message.type() === 'error') errors.push(message.text());
    });
    window.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  });
  return { log, errors };
}

/** Queues `job` and waits for it to end; resolves to its finished queue item. */
export async function runExport(
  page: Page,
  job: ExportJob,
  timeoutMs = 600_000,
): Promise<ExportQueueItem> {
  const queued = await invoke<ExportQueueItem>(page, 'export.enqueue', { job });
  return exportEnd(page, queued.id, timeoutMs);
}

/** Waits for the queued job `id` to end; resolves to its finished queue item. */
export async function exportEnd(
  page: Page,
  id: string,
  timeoutMs = 600_000,
): Promise<ExportQueueItem> {
  const until = Date.now() + timeoutMs;
  for (;;) {
    const state = await invoke<ExportQueueState>(page, 'export.queue', {});
    const item = state.items.find((candidate) => candidate.id === id);
    if (!item) throw new Error('The job left the queue');
    if (item.state === 'done' || item.state === 'failed' || item.state === 'cancelled') {
      return item;
    }
    if (Date.now() > until) throw new Error(`The export did not end in time (${item.state})`);
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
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
    { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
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
    { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
  );
  if (result.status !== 0) throw new Error(`ffmpeg failed: ${result.stderr}`);
  return result.stdout
    .split('\n')
    .filter((line) => line !== '' && !line.startsWith('#'))
    .map((line) => line.split(',').at(-1)?.trim() ?? '');
}

/** Writes the frame at `seconds` of `file` as a PNG. */
export function extractFrame(file: string, seconds: number, png: string): void {
  const result = spawnSync(
    FFMPEG,
    ['-v', 'error', '-y', '-ss', String(seconds), '-i', file, '-frames:v', '1', png],
    { encoding: 'utf8' },
  );
  if (result.status !== 0) throw new Error(`ffmpeg failed: ${result.stderr}`);
}

/** The file a finished job wrote, in `folder`. */
export function videoFile(folder: string, item: ExportQueueItem): string {
  return path.join(folder, item.fileName);
}
