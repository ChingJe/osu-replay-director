import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  ExportJob,
  ExportProgress,
  ExportQueueItem,
  ExportQueueState,
  FfmpegInfo,
  FileNameValues,
} from '@ord/core';
import { FFMPEG_VIDEO_ENCODERS, NO_FFMPEG_MEDIA, hasUnnamedVideo } from '@ord/core';
import { OrdError } from '../src/errors.ts';
import { overlapsAny } from '../src/installs/folder-overlap.ts';
import { OutputFile, UnnamedVideoError } from '../src/export/output-file.ts';
import { INTERRUPTED_MESSAGE, ExportQueue } from '../src/export/queue.ts';
import type { ExportQueueOptions } from '../src/export/queue.ts';
import { queuedJob, sampleExportJob, sampleReplayJob } from '../../../test-support/export-job.ts';
import { makeTempRoot, removeTempRoot } from './helpers.ts';

/** The fake ffmpeg: records what it was given, writes the output when finished. */
const ffmpeg = vi.hoisted(() => ({
  started: [] as Array<Record<string, unknown>>,
  frames: [] as number[],
  cancelled: 0,
  failWrite: null as Error | null,
  /** Run as ffmpeg finishes, given its options. */
  onFinish: null as ((options: Record<string, unknown>) => Promise<void>) | null,
}));

vi.mock('../src/ffmpeg/encoder.ts', async () => {
  const { writeFile: write } = await import('node:fs/promises');
  class FakeEncoder {
    private readonly options: Record<string, unknown>;
    private constructor(options: Record<string, unknown>) {
      this.options = options;
    }
    static async start(options: Record<string, unknown>) {
      ffmpeg.started.push(options);
      return new FakeEncoder(options);
    }
    async write(frames: Uint8Array) {
      if (ffmpeg.failWrite) throw ffmpeg.failWrite;
      ffmpeg.frames.push(frames.length);
    }
    async finish() {
      await ffmpeg.onFinish?.(this.options);
      await write(this.options.outputFile as string, 'mp4 by ffmpeg');
    }
    async cancel() {
      ffmpeg.cancelled++;
    }
  }
  return { FfmpegEncoder: FakeEncoder };
});

const VALUES: FileNameValues = {
  player: 'Auto',
  artist: 'Artist',
  title: 'Song',
  diff: 'Hard',
  mods: 'DT',
  acc: '100.00',
  pp: '',
  date: '2026-10-22',
  range: '',
};

const PROGRESS: ExportProgress = {
  phase: 'video',
  frame: 10,
  frames: 100,
  renderFps: 50,
  etaSeconds: 2,
};

const FOUND_FFMPEG: FfmpegInfo = {
  found: true,
  path: '/usr/bin/ffmpeg',
  userChosen: false,
  version: '7.1',
  encoders: FFMPEG_VIDEO_ENCODERS.map((encoder) => ({
    encoder,
    state: encoder === 'libx264' ? 'available' : encoder === 'h264_nvenc' ? 'untested' : 'missing',
  })),
  aac: true,
  media: NO_FFMPEG_MEDIA,
};

let root: string;
let clock: number;
let changes: ExportQueueState[];
let progress: Array<[string, ExportProgress]>;
let wakes: number;
let ffmpegInfo: FfmpegInfo;
let describeJob: ExportQueueOptions['describe'];
let warnings: string[];
let notes: string[];

function options(): ExportQueueOptions {
  return {
    file: path.join(root, 'settings', 'export-queue.json'),
    defaultFolder: path.join(root, 'Videos', 'osu-replay-director'),
    tempFolder: path.join(root, 'cache', 'export-temp'),
    describe: (job) => describeJob(job),
    ffmpeg: async () => ffmpegInfo,
    onChange: (state) => changes.push(state),
    onProgress: (id, value) => progress.push([id, value]),
    wake: () => {
      wakes++;
    },
    now: () => ++clock,
    warn: (message) => warnings.push(message),
    note: (message) => notes.push(message),
  };
}

const openQueue = () => ExportQueue.open(options());
const videos = () => path.join(root, 'Videos', 'osu-replay-director');

function jobNamed(template: string, folder: string | null = null): ExportJob {
  const job = sampleExportJob();
  job.output = { folder, fileNameTemplate: template, range: null };
  return job;
}

function ffmpegJob(): ExportJob {
  const job = sampleReplayJob();
  job.video = {
    ...job.video,
    encoder: { kind: 'ffmpeg', encoder: 'libx264', audioBitrate: 192_000 },
  };
  return job;
}

/** The states of the items, in the order listed. */
const states = (state: ExportQueueState) => state.items.map((item) => item.state);

beforeEach(async () => {
  root = await makeTempRoot();
  clock = 1000;
  changes = [];
  progress = [];
  wakes = 0;
  ffmpegInfo = FOUND_FFMPEG;
  describeJob = async () => ({ title: 'Artist - Song [Hard]', fileNameValues: VALUES });
  ffmpeg.started = [];
  ffmpeg.frames = [];
  ffmpeg.cancelled = 0;
  ffmpeg.failWrite = null;
  ffmpeg.onFinish = null;
  warnings = [];
  notes = [];
});

afterEach(async () => {
  await removeTempRoot(root);
});

describe('ExportQueue: queueing and rendering', () => {
  it('queues a job, hands it to the worker and finishes its file', async () => {
    const queue = await openQueue();
    const item = await queue.enqueue(jobNamed('{player} {title}'));
    expect(item).toMatchObject({
      state: 'queued',
      title: 'Artist - Song [Hard]',
      fileName: 'Auto Song.mp4',
      progress: null,
      error: null,
      queuedAt: 1002,
      startedAt: null,
      bytes: null,
    });
    expect(wakes).toBe(1);
    expect(states(changes.at(-1)!)).toEqual(['queued']);

    const work = await queue.next();
    expect(work).toEqual({ id: item.id, job: queuedJob(item), fileName: 'Auto Song.mp4' });
    expect(await readdir(videos())).toEqual(['Auto Song.mp4.part']);
    expect(await queue.next()).toBeNull();

    expect(queue.progress(item.id, PROGRESS)).toEqual({ cancelled: false });
    expect(progress).toEqual([[item.id, PROGRESS]]);
    await queue.writeFile(item.id, 0, new Uint8Array([1, 2, 3]));
    await queue.writeFile(item.id, 3, new Uint8Array([4]));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const done = await queue.finish(item.id, ['The pp style builtin:pp.neon is not drawn.'], {
      reachedLufs: -21.9,
      targetLufs: -14,
    });
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
    expect(done).toMatchObject({ state: 'done', bytes: 4, progress: PROGRESS, error: null });
    expect(done.warnings).toEqual(['The pp style builtin:pp.neon is not drawn.']);
    expect(done.peakLimited).toEqual({ reachedLufs: -21.9, targetLufs: -14 });
    expect(item.warnings).toEqual([]);
    expect(item.peakLimited).toBeNull();
    expect(done.finishedAt).toBeGreaterThan(done.startedAt!);
    expect(await readdir(videos())).toEqual(['Auto Song.mp4']);
    expect(await queue.outputPath(item.id)).toBe(path.join(videos(), 'Auto Song.mp4'));
    expect(queue.progress(item.id, PROGRESS)).toEqual({ cancelled: true });
  });

  it('refuses a folder inside an osu! folder or holding one, when queued and when started', async () => {
    const osu = path.join(root, 'osu');
    await mkdir(path.join(osu, 'Songs'), { recursive: true });
    const queue = await ExportQueue.open({
      ...options(),
      overlapsOsu: (folder) => overlapsAny([osu], folder),
    });
    for (const folder of [path.join(osu, 'Songs'), osu, root]) {
      await expect(queue.enqueue(jobNamed('x', folder))).rejects.toMatchObject({
        code: 'BAD_REQUEST',
        message: expect.stringMatching(/inside an osu! folder/),
      });
    }
    expect(states(await queue.state())).toEqual([]);
    expect(await readdir(path.join(osu, 'Songs'))).toEqual([]);
    const named = await ExportQueue.open({
      ...options(),
      file: path.join(root, 'settings', 'named.json'),
      overlapsOsu: async () => true,
      knownSongsAt: async () => osu,
    });
    await expect(named.enqueue(jobNamed('x', osu))).rejects.toThrow(`inside ${osu}, an osu! Songs`);

    // Queued before the folder was known to be one: failed at its start, nothing written.
    const elsewhere = path.join(root, 'elsewhere');
    let folders: string[] = [];
    const late = await ExportQueue.open({
      ...options(),
      file: path.join(root, 'settings', 'late.json'),
      overlapsOsu: (folder) => overlapsAny(folders, folder),
    });
    await late.enqueue(jobNamed('y', elsewhere));
    folders = [elsewhere];
    expect(await late.next()).toBeNull();
    expect(late.state().items[0]).toMatchObject({
      state: 'failed',
      error: expect.stringMatching(/inside an osu! folder/),
    });
    await expect(readdir(elsewhere)).rejects.toMatchObject({ code: 'ENOENT' });

    // Elsewhere is fine.
    const fine = await ExportQueue.open({
      ...options(),
      file: path.join(root, 'settings', 'fine.json'),
      overlapsOsu: (folder) => overlapsAny([osu], folder),
    });
    await expect(fine.enqueue(jobNamed('z', path.join(root, 'fine')))).resolves.toMatchObject({
      state: 'queued',
    });
  });

  it('settles the name when the job starts and never overwrites a file', async () => {
    const folder = path.join(root, 'out');
    await mkdir(folder);
    await writeFile(path.join(folder, 'Song.mp4'), 'older video');
    const queue = await openQueue();
    const first = await queue.enqueue(jobNamed('{title}', folder));
    const second = await queue.enqueue(jobNamed('{title}', folder));
    expect(first.fileName).toBe('Song.mp4');

    expect((await queue.next())!.fileName).toBe('Song (2).mp4');
    await queue.writeFile(first.id, 0, new Uint8Array(1));
    await queue.finish(first.id);
    expect((await queue.next())!.fileName).toBe('Song (3).mp4');
    await queue.writeFile(second.id, 0, new Uint8Array(1));
    await queue.finish(second.id);
    expect((await readdir(folder)).sort()).toEqual(['Song (2).mp4', 'Song (3).mp4', 'Song.mp4']);
    expect(await readFile(path.join(folder, 'Song.mp4'), 'utf8')).toBe('older video');
  });

  it('lists finished items first, then the running one, then the queued in order', async () => {
    const queue = await openQueue();
    const a = await queue.enqueue(jobNamed('a'));
    const b = await queue.enqueue(jobNamed('b'));
    const c = await queue.enqueue(jobNamed('c'));
    const d = await queue.enqueue(jobNamed('d'));
    await queue.cancel(c.id);
    await queue.next();
    const state = await queue.move(d.id, 0);
    expect(state.items.map((item) => [item.id, item.state])).toEqual([
      [c.id, 'cancelled'],
      [a.id, 'running'],
      [d.id, 'queued'],
      [b.id, 'queued'],
    ]);
    // An index past the end moves to the end.
    expect((await queue.move(d.id, 99)).items.at(-1)!.id).toBe(d.id);
    await expect(queue.move(a.id, 0)).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await expect(queue.move('nope', 0)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('gives nothing while paused and wakes the worker when resumed', async () => {
    const queue = await openQueue();
    await queue.setPaused(true);
    await queue.enqueue(jobNamed('a'));
    expect(wakes).toBe(0);
    expect(await queue.next()).toBeNull();
    expect((await queue.setPaused(false)).paused).toBe(false);
    expect(wakes).toBe(1);
    expect(await queue.next()).not.toBeNull();
  });

  it('removes finished items only, keeping their videos', async () => {
    const queue = await openQueue();
    const a = await queue.enqueue(jobNamed('a'));
    const b = await queue.enqueue(jobNamed('b'));
    await queue.next();
    await queue.writeFile(a.id, 0, new Uint8Array(2));
    await queue.finish(a.id);
    await expect(queue.remove([a.id, b.id])).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    const state = await queue.remove([a.id, 'unknown']);
    expect(state.items.map((item) => item.id)).toEqual([b.id]);
    expect(await readdir(videos())).toEqual(['a.mp4']);
  });

  it('rejects a job whose beatmap is not in the library, and fails one gone by its start', async () => {
    const queue = await openQueue();
    describeJob = async () => {
      throw new OrdError('NOT_FOUND', 'The beatmap is not in the library.');
    };
    await expect(queue.enqueue(jobNamed('a'))).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(queue.state().items).toEqual([]);

    describeJob = async (job) => ({ title: job.output.fileNameTemplate, fileNameValues: VALUES });
    const gone = await queue.enqueue(jobNamed('gone'));
    const kept = await queue.enqueue(jobNamed('kept'));
    describeJob = async (job) => {
      if (job.output.fileNameTemplate === 'gone') throw new OrdError('NOT_FOUND', 'Deleted.');
      return { title: 'kept', fileNameValues: VALUES };
    };
    expect((await queue.next())!.id).toBe(kept.id);
    expect(queue.state().items[0]).toMatchObject({
      id: gone.id,
      state: 'failed',
      error: 'Deleted.',
    });
  });
});

describe('ExportQueue: a listener that throws', () => {
  it('stops no export, and is logged once', async () => {
    const thrower = (): never => {
      throw new Error('no window');
    };
    const queue = await ExportQueue.open({
      ...options(),
      onChange: thrower,
      onProgress: thrower,
    });
    const first = await queue.enqueue(jobNamed('{title} 1'));
    const second = await queue.enqueue(jobNamed('{title} 2'));
    expect(wakes).toBe(2);
    expect((await queue.next())?.id).toBe(first.id);
    expect(queue.progress(first.id, PROGRESS)).toEqual({ cancelled: false });
    expect(queue.progress(first.id, PROGRESS)).toEqual({ cancelled: false });
    await queue.fail(first.id, 'The disk is full.');
    expect(states(queue.state())).toEqual(['failed', 'queued']);
    expect((await queue.next())?.id).toBe(second.id);
    expect(warnings).toEqual([
      'A change of the export queue could not be told.',
      'The progress of an export could not be told.',
    ]);
  });
});

describe('ExportQueue: a render window that cannot be made', () => {
  /** A queue whose `wake` throws while `broken` is on. */
  async function open() {
    const window = { broken: true };
    const queue = await ExportQueue.open({
      ...options(),
      wake: () => {
        if (window.broken) throw new Error('no window');
      },
    });
    return { queue, window };
  }

  it('is told to who queued the export or resumed the queue, and the page has the change', async () => {
    const { queue } = await open();
    await expect(queue.enqueue(jobNamed('{title}'))).rejects.toThrow('no window');
    expect(states(changes.at(-1)!)).toEqual(['queued']);
    await queue.setPaused(true);
    await expect(queue.setPaused(false)).rejects.toThrow('no window');
    expect(changes.at(-1)!.paused).toBe(false);
  });

  it('is only logged when an export ends and the next is due', async () => {
    const { queue, window } = await open();
    window.broken = false;
    const { id } = await queue.enqueue(jobNamed('{title} 1'));
    await queue.enqueue(jobNamed('{title} 2'));
    await queue.next();
    window.broken = true;
    await queue.fail(id, 'The disk is full.');
    expect(states(queue.state())).toEqual(['failed', 'queued']);
    expect(warnings).toEqual(['The render window could not be told of an export that is due.']);
  });
});

describe('ExportQueue: cancelling and failing', () => {
  it('sends and saves an item without its job once it has ended, and the others with it', async () => {
    const queue = await openQueue();
    const finished = await queue.enqueue(jobNamed('finished'));
    const failed = await queue.enqueue(jobNamed('failed'));
    const cancelled = await queue.enqueue(jobNamed('cancelled'));
    const running = await queue.enqueue(jobNamed('running'));
    const waiting = await queue.enqueue(jobNamed('waiting'));
    await queue.cancel(cancelled.id);
    await queue.next();
    await queue.writeFile(finished.id, 0, new Uint8Array([1]));
    expect((await queue.finish(finished.id)).state).toBe('done');
    await queue.next();
    await queue.fail(failed.id, 'The GPU stopped answering.');
    await queue.next();
    expect(running.id).not.toBe(finished.id);

    const hasJob = (list: ExportQueueState) =>
      list.items.map((item) => [item.id, item.state, 'job' in item]);
    const expected = [
      [cancelled.id, 'cancelled', false],
      [finished.id, 'done', false],
      [failed.id, 'failed', false],
      [running.id, 'running', true],
      [waiting.id, 'queued', true],
    ];
    expect(hasJob(queue.state())).toEqual(expect.arrayContaining(expected));
    expect(queue.state().items).toHaveLength(5);
    // What the window is told on every change.
    expect(hasJob(changes.at(-1)!)).toEqual(expect.arrayContaining(expected));
    // What the file keeps: no job in the items that ended (nor anything else under their keys).
    const saved = JSON.parse(await readFile(options().file, 'utf8')) as {
      entries: { item: { id: string; state: string; job?: unknown } }[];
    };
    expect(saved.entries.map(({ item }) => [item.id, item.state, 'job' in item])).toEqual(
      expect.arrayContaining(expected),
    );
    // And it reads back as it was: the rows of the ended items are the same, with no job (the
    // running one is a failed one after a restart).
    const rows = ({ id, state, title, fileName, bytes, error }: ExportQueueItem) => ({
      id,
      state,
      title,
      fileName,
      bytes,
      error,
    });
    const again = await ExportQueue.open(options());
    expect(again.state().items.slice(0, 3).map(rows)).toEqual(
      queue.state().items.slice(0, 3).map(rows),
    );
  });

  it('cancels a queued job at once', async () => {
    const queue = await openQueue();
    const a = await queue.enqueue(jobNamed('a'));
    const state = await queue.cancel(a.id);
    expect(state.items[0]).toMatchObject({ state: 'cancelled', finishedAt: 1003 });
    expect(await queue.next()).toBeNull();
    await expect(queue.cancel('missing')).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('cancels a running job through the worker and deletes its file', async () => {
    const queue = await openQueue();
    const a = await queue.enqueue(jobNamed('a'));
    const b = await queue.enqueue(jobNamed('b'));
    await queue.next();
    await queue.writeFile(a.id, 0, new Uint8Array(8));
    expect(states(await queue.cancel(a.id))).toEqual(['cancelling', 'queued']);
    expect(queue.progress(a.id, PROGRESS)).toEqual({ cancelled: true });
    await expect(queue.writeFile(a.id, 8, new Uint8Array(1))).rejects.toMatchObject({
      code: 'CANCELLED',
    });
    const before = wakes;
    await queue.fail(a.id, 'Cancelled.');
    expect(queue.state().items[0]).toMatchObject({ id: a.id, state: 'cancelled', error: null });
    expect(await readdir(videos())).toEqual([]);
    expect(wakes).toBe(before + 1);
    expect((await queue.next())!.id).toBe(b.id);
  });

  it('keeps the worker’s message when a job fails, and deletes its files', async () => {
    const queue = await openQueue();
    const a = await queue.enqueue(jobNamed('a'));
    await queue.next();
    await queue.writeFile(a.id, 0, new Uint8Array(8));
    await queue.fail(a.id, 'The GPU stopped answering.');
    expect(queue.state().items[0]).toMatchObject({
      state: 'failed',
      error: 'The GPU stopped answering.',
    });
    expect(await readdir(videos())).toEqual([]);
    // A finished job is left as it is.
    await queue.fail(a.id, 'again');
    expect((await queue.cancel(a.id)).items[0]!.state).toBe('failed');
  });

  it('fails the next queued job without starting it, unless one runs or it is paused', async () => {
    const queue = await openQueue();
    const a = await queue.enqueue(jobNamed('a'));
    const b = await queue.enqueue(jobNamed('b'));
    await queue.failNextQueued('The renderer could not start.');
    expect(queue.state().items[0]).toMatchObject({
      id: a.id,
      state: 'failed',
      error: 'The renderer could not start.',
      startedAt: null,
    });
    expect(await readdir(videos()).catch(() => [])).toEqual([]);
    await queue.setPaused(true);
    await queue.failNextQueued('paused');
    expect(states(queue.state())).toEqual(['failed', 'queued']);
    await queue.setPaused(false);
    expect((await queue.next())!.id).toBe(b.id);
    await queue.enqueue(jobNamed('c'));
    await queue.failNextQueued('running');
    expect(states(queue.state())).toEqual(['failed', 'running', 'queued']);
  });

  it('rejects a write once the job is not running', async () => {
    const queue = await openQueue();
    const a = await queue.enqueue(jobNamed('a'));
    await expect(queue.writeFile(a.id, 0, new Uint8Array(1))).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
  });

  it('cancels the running job when the application closes', async () => {
    const queue = await openQueue();
    const a = await queue.enqueue(jobNamed('a'));
    await queue.next();
    await queue.close();
    expect(queue.state().items[0]).toMatchObject({ id: a.id, state: 'cancelled' });
    expect(await readdir(videos())).toEqual([]);
    await expect(queue.enqueue(jobNamed('b'))).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });
});

describe('ExportQueue: a queue file that cannot be written', () => {
  const settings = () => path.join(root, 'settings');
  /** Puts a file where the folder of the queue file was, so that nothing can be written there. */
  async function block(): Promise<void> {
    await rename(settings(), `${settings()}-away`);
    await writeFile(settings(), 'not a folder');
  }
  async function unblock(): Promise<void> {
    await rm(settings());
    await rename(`${settings()}-away`, settings());
  }

  it('does not keep a job from starting, being cancelled and making room for the next', async () => {
    const queue = await openQueue();
    const a = await queue.enqueue(jobNamed('a'));
    const b = await queue.enqueue(jobNamed('b'));
    await block();
    expect((await queue.next())?.id).toBe(a.id);
    expect(states(changes.at(-1)!)).toEqual(['running', 'queued']);
    expect(warnings).toEqual(['The export queue could not be saved.']);
    expect(states(await queue.cancel(a.id))).toEqual(['cancelling', 'queued']);
    await queue.fail(a.id, 'The export was cancelled.');
    expect(states(queue.state())).toEqual(['cancelled', 'queued']);
    expect((await queue.next())?.id).toBe(b.id);
    // The next change that can be written saves the whole queue.
    await unblock();
    await queue.fail(b.id, 'No GPU.');
    expect(states((await openQueue()).state())).toEqual(['cancelled', 'failed']);
  });

  it('refuses a new job, and leaves none behind', async () => {
    const queue = await openQueue();
    const seen = changes.length;
    await block();
    const refused = queue.enqueue(jobNamed('a'));
    await expect(refused).rejects.toBeInstanceOf(OrdError);
    // Windows says that the folder is not there, other systems that it is no folder.
    await expect(refused).rejects.toThrow(/the video (could not be|was not) queued\./i);
    expect(queue.state().items).toEqual([]);
    expect(changes).toHaveLength(seen);
    expect(wakes).toBe(0);
    await unblock();
    await queue.enqueue(jobNamed('a'));
    expect(states(queue.state())).toEqual(['queued']);
  });

  it('finishes the job whose video is there, tells of it and wakes the next', async () => {
    const queue = await openQueue();
    const a = await queue.enqueue(jobNamed('a'));
    await queue.enqueue(jobNamed('b'));
    await queue.next();
    await queue.writeFile(a.id, 0, new Uint8Array(3));
    const before = wakes;
    await block();
    await expect(queue.finish(a.id)).resolves.toMatchObject({ state: 'done', bytes: 3 });
    expect(await readdir(videos())).toEqual(['a.mp4']);
    expect(states(changes.at(-1)!)).toEqual(['done', 'queued']);
    expect(wakes).toBe(before + 1);
    await queue.close();
    await unblock();
  });
});

describe('ExportQueue: a complete video that cannot be renamed', () => {
  afterEach(() => vi.restoreAllMocks());

  /** Job `a`, its video complete in the `.part` file and its renaming refused. */
  async function unnamed() {
    const queue = await openQueue();
    const a = await queue.enqueue(jobNamed('a'));
    await queue.next();
    await queue.writeFile(a.id, 0, new Uint8Array(4));
    const part = path.join(videos(), 'a.mp4.part');
    vi.spyOn(OutputFile.prototype, 'finish').mockRejectedValueOnce(
      new UnnamedVideoError('a.mp4', part, 4, new Error('refused')),
    );
    await expect(queue.finish(a.id)).rejects.toMatchObject({ code: 'WRITE_FAILED' });
    return { queue, id: a.id };
  }

  it('fails the job, says where the video is and keeps it', async () => {
    const { queue, id } = await unnamed();
    const [item] = queue.state().items;
    expect(item).toMatchObject({ id, state: 'failed' });
    expect(item!.error).toContain('"a.mp4.part"');
    expect(await readdir(videos())).toEqual(['a.mp4.part']);
    expect(hasUnnamedVideo(item!)).toBe(true);
  });

  it('is no temporary file, also after a restart', async () => {
    const { queue, id } = await unnamed();
    expect(await queue.tempUsage()).toBe(0);
    await queue.clearTemp();
    await queue.close();
    const reopened = await openQueue();
    expect(hasUnnamedVideo(reopened.state().items[0]!)).toBe(true);
    expect(await reopened.tempUsage()).toBe(0);
    await reopened.clearTemp();
    expect(await readdir(videos())).toEqual(['a.mp4.part']);
    // The queue still knows it: it goes with its own row.
    await reopened.remove([id]);
    expect(await readdir(videos())).toEqual([]);
  });

  it('is not deleted with an earlier export whose video had the same temporary name', async () => {
    const { queue, id } = await unnamed();
    await rename(path.join(videos(), 'a.mp4.part'), path.join(videos(), 'mine.mp4'));
    const second = await queue.enqueue(jobNamed('a'));
    await queue.next();
    vi.spyOn(OutputFile.prototype, 'finish').mockRejectedValueOnce(
      new UnnamedVideoError('a.mp4', path.join(videos(), 'a.mp4.part'), 0, new Error('refused')),
    );
    await expect(queue.finish(second.id)).rejects.toMatchObject({ code: 'WRITE_FAILED' });
    await queue.remove([id]);
    expect((await readdir(videos())).sort()).toEqual(['a.mp4.part', 'mine.mp4']);
  });

  it('deletes the video with the job, unless the user has renamed it', async () => {
    const { queue, id } = await unnamed();
    await queue.remove([id]);
    expect(await readdir(videos())).toEqual([]);

    const again = await unnamed();
    await rename(path.join(videos(), 'a.mp4.part'), path.join(videos(), 'mine.mp4'));
    await again.queue.remove([again.id]);
    expect(await readdir(videos())).toEqual(['mine.mp4']);
  });
});

describe('ExportQueue: ending while the file is completed', () => {
  /**
   * Finishes job `a` while `end` is waiting behind a slow change (a queued job's description),
   * so that `end` lands after the file was renamed but before the queue took the finish in.
   */
  async function finishWhile(end: (queue: ExportQueue, id: string) => Promise<void>) {
    const queue = await openQueue();
    const a = await queue.enqueue(jobNamed('a'));
    await queue.next();
    await queue.writeFile(a.id, 0, new Uint8Array(4));
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    describeJob = async () => {
      await held;
      return { title: 'b', fileNameValues: VALUES };
    };
    const blocker = queue.enqueue(jobNamed('b'));
    const finished = queue.finish(a.id);
    const ended = end(queue, a.id);
    await vi.waitFor(async () => expect(await readdir(videos())).toContain('a.mp4'));
    release();
    await blocker;
    await ended;
    return { queue, id: a.id, finished };
  }

  it('keeps a job failed meanwhile failed, and deletes its video', async () => {
    const { queue, id, finished } = await finishWhile((queue, id) =>
      queue.fail(id, 'The GPU stopped answering.'),
    );
    await expect(finished).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    expect(queue.state().items.find((item) => item.id === id)).toMatchObject({
      state: 'failed',
      error: 'The GPU stopped answering.',
    });
    expect(await queue.outputPath(id)).toBeNull();
    expect(await readdir(videos())).toEqual([]);
  });

  it('keeps a job cancelled by closing cancelled', async () => {
    const { queue, id, finished } = await finishWhile((queue) => queue.close());
    await expect(finished).rejects.toMatchObject({ code: 'CANCELLED' });
    expect(queue.state().items.find((item) => item.id === id)!.state).toBe('cancelled');
    expect(await readdir(videos())).toEqual([]);
  });
});

describe('ExportQueue: across restarts', () => {
  it('keeps the items, fails the interrupted one and opens paused', async () => {
    const queue = await openQueue();
    const a = await queue.enqueue(jobNamed('a'));
    const b = await queue.enqueue(jobNamed('b'));
    await queue.next();
    await queue.writeFile(a.id, 0, new Uint8Array(8));
    // The application ends without closing the queue (a crash).

    const reopened = await openQueue();
    const state = reopened.state();
    expect(state.paused).toBe(true);
    expect(state.items).toMatchObject([
      { id: a.id, state: 'failed', error: INTERRUPTED_MESSAGE },
      { id: b.id, state: 'queued' },
    ]);
    expect(await readdir(videos())).toEqual([]);
    expect(await reopened.next()).toBeNull();
    await reopened.setPaused(false);
    expect((await reopened.next())!.id).toBe(b.id);
    // The first queue stood for the one that crashed; its output file is closed now, not left to
    // the garbage collector.
    await queue.close();
  });

  it('opens unpaused when nothing waits', async () => {
    const queue = await openQueue();
    const a = await queue.enqueue(jobNamed('a'));
    await queue.next();
    await queue.writeFile(a.id, 0, new Uint8Array(1));
    await queue.finish(a.id);
    const reopened = await openQueue();
    expect(reopened.state()).toEqual({ paused: false, items: queue.state().items });
    expect(await reopened.outputPath(a.id)).toBe(path.join(videos(), 'a.mp4'));
  });

  it('starts empty from a missing or damaged file, and drops invalid items', async () => {
    expect((await openQueue()).state()).toEqual({ items: [], paused: false });
    const file = options().file;
    await writeFile(file, '{ not json');
    expect((await openQueue()).state()).toMatchObject({ items: [], paused: false });

    const queue = await openQueue();
    await queue.enqueue(jobNamed('kept'));
    const saved = JSON.parse(await readFile(file, 'utf8'));
    const broken = structuredClone(saved.entries[0]);
    broken.item.id = 'other';
    broken.item.job.version = 99;
    saved.entries.push(broken, { item: { id: 'x' } }, 'nonsense');
    await writeFile(file, JSON.stringify(saved));
    expect((await openQueue()).state().items.map((item) => item.fileName)).toEqual(['kept.mp4']);
  });

  it('deletes no file a crafted queue file names but the queue’s own', async () => {
    const queue = await openQueue();
    await queue.enqueue(jobNamed('template'));
    const file = options().file;
    const saved = JSON.parse(await readFile(file, 'utf8'));
    const template = saved.entries[0];
    const temp = options().tempFolder;
    await mkdir(temp, { recursive: true });
    await mkdir(videos(), { recursive: true });
    const victims = [
      path.join(root, 'notes.txt'),
      path.join(root, 'secret.f32'),
      path.join(videos(), 'kept.mp4'),
    ] as const;
    for (const victim of victims) await writeFile(victim, 'keep me');
    // The queue's own leftovers of the `running` entry, which are deleted.
    const ownPart = path.join(videos(), 'own.mp4.part');
    const ownAudio = path.join(temp, 'running.f32');
    await writeFile(ownPart, 'partial');
    await writeFile(ownAudio, 'audio');
    const entry = (id: string, state: string, partFile: string | null, audioFile: string) => ({
      ...structuredClone(template),
      item: { ...structuredClone(template.item), id, state, finishedAt: 1 },
      partFile,
      audioFile,
    });
    saved.entries = [
      entry('running', 'running', ownPart, ownAudio),
      entry('failed', 'failed', victims[0], victims[1]),
      entry('relative', 'failed', 'kept.mp4.part', path.join(temp, '..', '..', 'secret.f32')),
      entry('cancelled', 'cancelled', victims[2], path.join(temp, 'cancelled.f32.txt')),
    ];
    await writeFile(file, JSON.stringify(saved));

    const reopened = await openQueue();
    const states = Object.fromEntries(reopened.state().items.map((item) => [item.id, item.state]));
    expect(states).toEqual({
      running: 'failed',
      failed: 'failed',
      relative: 'failed',
      cancelled: 'cancelled',
    });
    expect(await reopened.tempUsage()).toBe(0);
    await reopened.clearTemp();
    await reopened.remove(['running', 'failed', 'relative', 'cancelled']);
    for (const victim of victims) expect(await readFile(victim, 'utf8')).toBe('keep me');
    expect(await readdir(videos())).toEqual(['kept.mp4']);
  });
});

describe('ExportQueue: ffmpeg', () => {
  const format = { width: 1920, height: 1080, fps: 60, pixelFormat: 'rgba' } as const;
  const frameBytes = 1920 * 1080 * 4;

  it('refuses a job when no ffmpeg works or it lacks the encoder', async () => {
    const queue = await openQueue();
    ffmpegInfo = { ...FOUND_FFMPEG, found: false, path: null };
    await expect(queue.enqueue(ffmpegJob())).rejects.toMatchObject({ code: 'FFMPEG_UNAVAILABLE' });
    ffmpegInfo = FOUND_FFMPEG;
    const job = ffmpegJob();
    job.video.encoder = { kind: 'ffmpeg', encoder: 'av1_amf', audioBitrate: 192_000 };
    await expect(queue.enqueue(job)).rejects.toMatchObject({ code: 'FFMPEG_UNAVAILABLE' });
    // Built-in encoder jobs never ask for ffmpeg.
    ffmpegInfo = { ...FOUND_FFMPEG, found: false, path: null };
    await expect(queue.enqueue(jobNamed('a'))).resolves.toMatchObject({ state: 'queued' });
  });

  it('writes the audio, feeds ffmpeg whole frames and names its file', async () => {
    const queue = await openQueue();
    const item = await queue.enqueue(ffmpegJob());
    await queue.next();
    await expect(queue.writeFile(item.id, 0, new Uint8Array(1))).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
    await queue.writeAudio(item.id, 0, new Uint8Array([1, 2, 3, 4]));
    await queue.writeAudio(item.id, 4, new Uint8Array([5, 6, 7, 8]));
    expect(await queue.tempUsage()).toBe(0);
    await expect(
      queue.startFfmpeg(item.id, { ...format, width: 1280, height: 720 }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await queue.startFfmpeg(item.id, format, 4);

    const started = ffmpeg.started[0]!;
    expect(started).toMatchObject({
      executable: '/usr/bin/ffmpeg',
      encoder: 'libx264',
      quality: 'high',
      frame: format,
      audioBitrate: 192_000,
      threads: 4,
    });
    expect([...(await readFile(started.audioFile as string))]).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    await expect(queue.writeAudio(item.id, 8, new Uint8Array(4))).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
    await expect(queue.writeFrames(item.id, new Uint8Array(frameBytes + 1))).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
    await queue.writeFrames(item.id, new Uint8Array(frameBytes * 2));
    expect(ffmpeg.frames).toEqual([frameBytes * 2]);

    const done = await queue.finish(item.id);
    expect(done).toMatchObject({ state: 'done', bytes: 'mp4 by ffmpeg'.length });
    expect(started.outputFile).toBe(path.join(videos(), `${done.fileName}.part`));
    expect(await readdir(options().tempFolder)).toEqual([]);
  });

  it('starts the built-in encoder’s file again, and refuses it for an ffmpeg job', async () => {
    const queue = await openQueue();
    const builtIn = await queue.enqueue(jobNamed('a'));
    await queue.next();
    await queue.writeFile(builtIn.id, 0, new Uint8Array(32));
    await queue.restartFile(builtIn.id);
    await queue.writeFile(builtIn.id, 0, new Uint8Array([1, 2]));
    expect(await queue.finish(builtIn.id)).toMatchObject({ state: 'done', bytes: 2 });

    const item = await queue.enqueue(ffmpegJob());
    await queue.next();
    await expect(queue.restartFile(item.id)).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    // A refused call does not fail the job.
    expect(queue.state().items.at(-1)).toMatchObject({ state: 'running' });
  });

  it('hands frames to ffmpeg in the order the calls were made, however many are on their way', async () => {
    const queue = await openQueue();
    const item = await queue.enqueue(ffmpegJob());
    await queue.next();
    await queue.writeAudio(item.id, 0, new Uint8Array(4));
    await queue.startFfmpeg(item.id, format);
    // Three calls without waiting for an answer (the render window sends up to three), told
    // apart by their sizes.
    const calls = [1, 2, 3].map((frames) =>
      queue.writeFrames(item.id, new Uint8Array(frameBytes * frames)),
    );
    await Promise.all(calls);
    expect(ffmpeg.frames).toEqual([frameBytes, frameBytes * 2, frameBytes * 3]);
  });

  it('fails the job with ffmpeg’s error and rejects the write with it', async () => {
    const queue = await openQueue();
    const item = await queue.enqueue(ffmpegJob());
    await queue.next();
    await queue.writeAudio(item.id, 0, new Uint8Array(4));
    await queue.startFfmpeg(item.id, format);
    ffmpeg.failWrite = new OrdError('ENCODER_UNAVAILABLE', 'ffmpeg stopped: out of memory');
    await expect(queue.writeFrames(item.id, new Uint8Array(frameBytes))).rejects.toMatchObject({
      code: 'ENCODER_UNAVAILABLE',
    });
    expect(queue.state().items[0]).toMatchObject({
      state: 'failed',
      error: 'ffmpeg stopped: out of memory',
    });
    expect(ffmpeg.cancelled).toBe(1);
    expect(await readdir(videos())).toEqual([]);
    expect(await readdir(options().tempFolder)).toEqual([]);
    // The worker's own fail afterwards changes nothing.
    await queue.fail(item.id, 'Rendering stopped.');
    expect(queue.state().items[0]!.error).toBe('ffmpeg stopped: out of memory');
  });

  it('finishes the job when its audio cannot be deleted, and logs that', async () => {
    const queue = await openQueue();
    const item = await queue.enqueue(ffmpegJob());
    await queue.next();
    await queue.writeAudio(item.id, 0, new Uint8Array(4));
    await queue.startFfmpeg(item.id, format);
    // The audio's path turns into a folder that is not empty: deleting it fails.
    ffmpeg.onFinish = async (started) => {
      const audio = started.audioFile as string;
      await rm(audio);
      await mkdir(audio);
      await writeFile(path.join(audio, 'held'), '');
    };
    expect(await queue.finish(item.id)).toMatchObject({ state: 'done' });
    expect(warnings).toEqual(['The temporary audio of an export could not be deleted.']);
  });

  it('kills ffmpeg at once when cancelled', async () => {
    const queue = await openQueue();
    const item = await queue.enqueue(ffmpegJob());
    await queue.next();
    await queue.startFfmpeg(item.id, format);
    await queue.cancel(item.id);
    expect(ffmpeg.cancelled).toBe(1);
    await queue.fail(item.id, 'Cancelled.');
    expect(queue.state().items[0]!.state).toBe('cancelled');
  });
});

describe('ExportQueue: temporary files', () => {
  it('counts and clears leftovers, never the running job’s', async () => {
    const queue = await openQueue();
    const temp = options().tempFolder;
    await mkdir(temp, { recursive: true });
    await writeFile(path.join(temp, 'old.f32'), new Uint8Array(100));
    const item = await queue.enqueue(ffmpegJob());
    await queue.next();
    await queue.writeAudio(item.id, 0, new Uint8Array(40));
    expect(await queue.tempUsage()).toBe(100);
    await queue.clearTemp();
    expect(await queue.tempUsage()).toBe(0);
    expect(await readdir(temp)).toEqual([`${item.id}.f32`]);
    await queue.close();
  });

  it('never takes the running job’s .part file for an old job’s leftover', async () => {
    // An old failed job recorded `a.mp4.part`; the file went away, so the name was free again
    // when the next job named `a` started.
    const first = await openQueue();
    const old = await first.enqueue(jobNamed('a'));
    await first.next();
    const file = options().file;
    const saved = JSON.parse(await readFile(file, 'utf8'));
    Object.assign(saved.entries[0].item, { state: 'failed', error: 'Old.', finishedAt: 1 });
    await writeFile(file, JSON.stringify(saved));
    await rm(path.join(videos(), 'a.mp4.part'));

    const queue = await openQueue();
    const item = await queue.enqueue(jobNamed('a'));
    expect((await queue.next())!.fileName).toBe('a.mp4');
    await queue.writeFile(item.id, 0, new Uint8Array(30));
    expect(await queue.tempUsage()).toBe(0);
    await queue.clearTemp();
    await queue.remove([old.id]);
    expect(await readdir(videos())).toEqual(['a.mp4.part']);
    expect((await queue.finish(item.id)).bytes).toBe(30);
  });
});

describe('ExportQueue: measuring mode', () => {
  const format = { width: 1920, height: 1080, fps: 60, pixelFormat: 'rgba' } as const;
  const frameBytes = 1920 * 1080 * 4;

  it('flags the work and writes the profile with the exact counters when the job finishes', async () => {
    const infos: string[] = [];
    const logs = path.join(root, 'logs');
    const queue = await ExportQueue.open({
      ...options(),
      profile: { folder: logs, info: (message) => infos.push(message) },
    });
    const item = await queue.enqueue(ffmpegJob());
    expect(await queue.next()).toMatchObject({ id: item.id, profile: true });
    await queue.writeAudio(item.id, 0, new Uint8Array(4));
    await queue.startFfmpeg(item.id, format);
    const epoch = performance.timeOrigin + performance.now();
    await queue.writeFrames(item.id, new Uint8Array(frameBytes), epoch - 5);
    await queue.writeFrames(item.id, new Uint8Array(frameBytes), epoch - 5);
    await queue.writeFrames(item.id, new Uint8Array(frameBytes), epoch - 5);
    queue.setRenderProfile(item.id, {
      series: { draw: [1, 2, 3] },
      counters: { frames: 3, maxInFlight: 1 },
    });
    await queue.finish(item.id);

    const summary = await readFile(path.join(logs, `export-profile-${item.id}.txt`), 'utf8');
    expect(summary).toContain('frames: 3');
    expect(summary).toMatch(/bytes: 24883200\b/);
    expect(summary).toContain('maxInFlight: 1');
    expect(summary).toMatch(/arrive\s+\d/);
    expect(infos.join('\n')).toContain(summary);
    const rows = (await readFile(path.join(logs, `export-profile-${item.id}.csv`), 'utf8'))
      .trimEnd()
      .split('\n');
    expect(rows[0]).toBe('frame,render.draw,main.arrive_by_call,main.pipe_by_call');
    expect(rows).toHaveLength(4);
    // The calls were made 5 ms (at least) before they arrived.
    expect(Number(rows[1]!.split(',')[2])).toBeGreaterThanOrEqual(5);
  });

  it('refuses the render window’s profile when the mode is off', async () => {
    const queue = await openQueue();
    const item = await queue.enqueue(ffmpegJob());
    await queue.next();
    expect(() => queue.setRenderProfile(item.id, { series: {}, counters: {} })).toThrow(
      expect.objectContaining({ code: 'BAD_REQUEST' }),
    );
  });

  it('does not flag the work or write anything without the mode', async () => {
    const queue = await openQueue();
    const item = await queue.enqueue(ffmpegJob());
    expect(await queue.next()).not.toHaveProperty('profile');
    await queue.writeAudio(item.id, 0, new Uint8Array(4));
    await queue.startFfmpeg(item.id, format);
    await queue.writeFrames(item.id, new Uint8Array(frameBytes));
    await queue.finish(item.id);
    await expect(readdir(path.join(root, 'logs'))).rejects.toMatchObject({ code: 'ENOENT' });
  });
});

describe('ExportQueue: the log', () => {
  const shortId = (id: string) => id.slice(0, 8);

  it('writes one line per step of a job, never one per frame or one with a name', async () => {
    const queue = await openQueue();
    const item = await queue.enqueue(jobNamed('{player} {title}'));
    const id = shortId(item.id);
    expect(notes).toEqual([
      `Export ${id}: queued: 1920x1080, 60 fps, quality high, no motion blur, built-in H.264, hardware auto, whole video`,
      `Export ${id}: online data: none`,
    ]);
    await queue.next();
    queue.progress(item.id, PROGRESS);
    queue.note(item.id, 'loaded: 10 frames');
    await queue.writeFile(item.id, 0, new Uint8Array([1, 2, 3]));
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await queue.finish(item.id, ['a warning']);
    expect(notes.slice(2)).toEqual([
      `Export ${id}: started`,
      `Export ${id}: loaded: 10 frames`,
      `Export ${id}: finished: 3 bytes, 1 warnings, 0.0 s`,
    ]);
    // Neither the title nor the file name (they hold the player's name) is in any line.
    expect(notes.join('\n')).not.toMatch(/Artist|Song|Auto/);
  });

  it('gives the code of the system for a file that cannot be made or written, and no name', async () => {
    const queue = await openQueue();
    await writeFile(path.join(root, 'file'), '');
    await queue.enqueue(jobNamed('{player} {title}', path.join(root, 'file', 'videos')));
    expect(await queue.next()).toBeNull();
    expect(notes.at(-1)).toMatch(/failed to start: .* \(ENOTDIR\)$/);

    const item = await queue.enqueue(jobNamed('{player} {title}'));
    await queue.next();
    vi.spyOn(OutputFile.prototype, 'writeAt').mockRejectedValueOnce(
      Object.assign(new Error('ENOSPC: Auto Song.mp4.part'), { code: 'ENOSPC' }),
    );
    await expect(queue.writeFile(item.id, 0, new Uint8Array(1))).rejects.toThrow('ran out of');
    expect(notes.at(-2)).toMatch(/a write failed: .* \(ENOSPC\)$/);
    expect(notes.join('\n')).not.toMatch(/Artist|Song|Auto/);
  });

  it('writes the notes a job is queued with, after the lines of its queueing', async () => {
    const queue = await openQueue();
    const item = await queue.enqueue(jobNamed('a'), ['The beatmap’s video could not be used.']);
    const id = shortId(item.id);
    expect(notes.slice(2)).toEqual([`Export ${id}: note: The beatmap’s video could not be used.`]);
  });

  it('writes what a failed, cancelled or never started job ends with', async () => {
    const queue = await openQueue();
    const failing = await queue.enqueue(jobNamed('a'));
    const cancelling = await queue.enqueue(jobNamed('b'));
    const waiting = await queue.enqueue(jobNamed('c'));
    notes.length = 0;
    await queue.next();
    await queue.fail(failing.id, 'The encoder stopped.');
    await queue.next();
    await queue.cancel(cancelling.id);
    await queue.fail(cancelling.id, 'Cancelled.');
    await queue.cancel(waiting.id);
    expect(notes.map((line) => line.replace(/^Export [0-9a-f]{8}: /, ''))).toEqual([
      'started',
      'failed: The encoder stopped.',
      'started',
      'cancelled',
      'cancelled before it started',
    ]);
  });

  it('ignores a line about a job that is not running', async () => {
    const queue = await openQueue();
    const item = await queue.enqueue(jobNamed('a'));
    notes.length = 0;
    queue.note(item.id, 'waiting job');
    queue.note('no-such-job', 'unknown job');
    await queue.next();
    await queue.fail(item.id, 'x');
    queue.note(item.id, 'finished job');
    expect(notes.filter((line) => /waiting job|unknown job|finished job/.test(line))).toEqual([]);
  });

  it('writes the ffmpeg step with its encoder and input, without a path', async () => {
    const queue = await openQueue();
    const item = await queue.enqueue(ffmpegJob());
    await queue.next();
    await queue.writeAudio(item.id, 0, new Uint8Array(4));
    await queue.startFfmpeg(
      item.id,
      { width: 1920, height: 1080, fps: 60, pixelFormat: 'nv12' },
      0,
    );
    const line = notes.find((candidate) => candidate.includes('starting ffmpeg'));
    expect(line).toBe(
      `Export ${shortId(item.id)}: starting ffmpeg: libx264, input nv12 1920x1080 at 60 fps, automatic threads`,
    );
    expect(line).not.toContain('/');
  });
});
