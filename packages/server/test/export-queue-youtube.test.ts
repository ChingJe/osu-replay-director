/** The thumbnail and the text written beside a video, from the moment it is queued. */
import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ExportJob, ExportQueueItem } from '@ord/core';
import { OutputFile } from '../src/export/output-file.ts';
import { ExportQueue } from '../src/export/queue.ts';
import { sampleExportJob } from '../../../test-support/export-job.ts';
import { makeTempRoot, removeTempRoot } from './helpers.ts';

const PNG = new Uint8Array([137, 80, 78, 71]);
const TEXT = 'A title\n\nA description';
const YOUTUBE = { files: { png: PNG, text: TEXT }, warning: null };
const VALUES = {
  player: 'Auto',
  artist: 'Artist',
  title: 'Song',
  diff: 'Hard',
  mods: 'NM',
  acc: '100.00',
  pp: '',
  date: '2026-10-22',
  range: '',
};

let root: string;
let warned: string[];

beforeEach(async () => {
  root = await makeTempRoot();
  warned = [];
});

afterEach(async () => {
  vi.restoreAllMocks();
  await removeTempRoot(root);
});

const openQueue = () =>
  ExportQueue.open({
    file: path.join(root, 'settings', 'export-queue.json'),
    defaultFolder: path.join(root, 'videos'),
    tempFolder: path.join(root, 'temp'),
    describe: async () => ({ title: 'Auto – Song [Hard]', fileNameValues: VALUES }),
    ffmpeg: async () => {
      throw new Error('not used');
    },
    onChange: () => {},
    onProgress: () => {},
    wake: () => {},
    warn: (message) => warned.push(message),
  });

function job(name = '{title}'): ExportJob {
  const made = sampleExportJob();
  made.output = { folder: null, fileNameTemplate: name, range: null };
  return made;
}

const videos = () => readdir(path.join(root, 'videos')).then((names) => names.sort());
const inVideos = (name: string) => path.join(root, 'videos', name);
/** Every file kept in the settings folder but the queue's own. */
async function kept(): Promise<string[]> {
  const files = await readdir(path.join(root, 'settings'), {
    recursive: true,
    withFileTypes: true,
  });
  return files.filter((file) => file.isFile() && !file.name.endsWith('.json')).map((f) => f.name);
}

async function render(queue: ExportQueue, warnings: string[] = []): Promise<ExportQueueItem> {
  const work = await queue.next();
  await queue.writeFile(work!.id, 0, new Uint8Array([1, 2, 3]));
  return queue.finish(work!.id, warnings);
}

describe('the thumbnail and the text beside a video', () => {
  it('are written under the video’s name once it is done, and not before', async () => {
    const queue = await openQueue();
    const item = await queue.enqueue(job(), [], YOUTUBE);
    expect(item.youtubeFiles).toBe('both');
    const work = await queue.next();
    await queue.writeFile(work!.id, 0, new Uint8Array([1]));
    expect(await videos()).toEqual(['Song.mp4.part']);
    const done = await queue.finish(work!.id);
    expect(done).toMatchObject({ state: 'done', fileName: 'Song.mp4', youtubeFiles: 'both' });
    expect(done.warnings).toEqual([]);
    expect(await videos()).toEqual(['Song.mp4', 'Song.png', 'Song.txt']);
    expect([...(await readFile(inVideos('Song.png')))]).toEqual([...PNG]);
    expect(await readFile(inVideos('Song.txt'), 'utf8')).toBe(TEXT);
    expect(await kept()).toEqual([]);
  });

  it.each(['Song.png', 'Song.txt', 'Song.mp4'])(
    'take (2) all together when %s is there',
    async (taken) => {
      await mkdir(path.join(root, 'videos'));
      await writeFile(inVideos(taken), 'mine');
      const queue = await openQueue();
      await queue.enqueue(job(), [], YOUTUBE);
      expect((await render(queue)).fileName).toBe('Song (2).mp4');
      expect(await videos()).toEqual(
        ['Song (2).mp4', 'Song (2).png', 'Song (2).txt', taken].sort(),
      );
      expect(await readFile(inVideos(taken), 'utf8')).toBe('mine');
    },
  );

  it('take the next name together when one is taken while the video is made', async () => {
    const queue = await openQueue();
    await queue.enqueue(job(), [], YOUTUBE);
    const work = await queue.next();
    await writeFile(inVideos('Song.txt'), 'mine');
    await queue.writeFile(work!.id, 0, new Uint8Array([1]));
    expect((await queue.finish(work!.id)).fileName).toBe('Song (2).mp4');
    expect(await videos()).toEqual(['Song (2).mp4', 'Song (2).png', 'Song (2).txt', 'Song.txt']);
  });

  it('are not looked at for a video without them', async () => {
    await mkdir(path.join(root, 'videos'));
    await writeFile(inVideos('Song.png'), 'mine');
    const queue = await openQueue();
    const item = await queue.enqueue(job());
    expect(item).not.toHaveProperty('youtubeFiles');
    await render(queue);
    expect(await videos()).toEqual(['Song.mp4', 'Song.png']);
  });

  it('leave nothing after a cancelled or failed export', async () => {
    const queue = await openQueue();
    const waiting = await queue.enqueue(job('waiting'), [], YOUTUBE);
    expect((await kept()).length).toBe(2);
    await queue.cancel(waiting.id);
    expect(await kept()).toEqual([]);

    await queue.enqueue(job('cancelled'), [], YOUTUBE);
    const cancelled = await queue.next();
    await queue.cancel(cancelled!.id);
    await queue.fail(cancelled!.id, 'Cancelled.');

    await queue.enqueue(job('failed'), [], YOUTUBE);
    const failed = await queue.next();
    await queue.fail(failed!.id, 'It failed.');
    expect(await kept()).toEqual([]);
    expect(await videos()).toEqual([]);
  });

  it('are kept for the exports that wait across a restart, and no longer', async () => {
    const first = await openQueue();
    await first.enqueue(job('interrupted'), [], YOUTUBE);
    await first.enqueue(job('waiting'), [], YOUTUBE);
    await first.next();
    const second = await openQueue();
    expect((await kept()).length).toBe(2);
    await second.setPaused(false);
    expect(await render(second)).toMatchObject({ fileName: 'waiting.mp4', youtubeFiles: 'both' });
    expect(await videos()).toEqual(['waiting.mp4', 'waiting.png', 'waiting.txt']);
  });

  it('are deleted at the start when no export of the queue has them', async () => {
    const first = await openQueue();
    await first.enqueue(job(), [], YOUTUBE);
    await rm(path.join(root, 'settings', 'export-queue.json'));
    await openQueue();
    expect(await kept()).toEqual([]);
  });

  it('stay as long as a damaged queue is kept, through every start', async () => {
    const file = path.join(root, 'settings', 'export-queue.json');
    const first = await openQueue();
    const { id } = await first.enqueue(job(), [], YOUTUBE);
    await writeFile(file, (await readFile(file, 'utf8')).slice(0, -5));
    const waiting = [`${id}.png`, `${id}.txt`];
    for (let start = 0; start < 2; start++) {
      const queue = await openQueue();
      expect(queue.state().items).toEqual([]);
      expect((await kept()).sort()).toEqual([...waiting, 'export-queue.json.damaged'].sort());
    }
    await mkdir(path.join(root, 'elsewhere'));
    await rename(`${file}.damaged`, path.join(root, 'elsewhere', 'export-queue.json.damaged'));
    await openQueue();
    expect(await kept()).toEqual([]);
  });

  it('are deleted at the start when they are left over beside a queue that is fine', async () => {
    const first = await openQueue();
    const { id } = await first.enqueue(job(), [], YOUTUBE);
    const folder = path.join(root, 'settings', 'export-youtube');
    await writeFile(path.join(folder, 'gone.png'), PNG);
    await writeFile(path.join(folder, 'gone.txt'), TEXT);
    await openQueue();
    expect((await kept()).sort()).toEqual([`${id}.png`, `${id}.txt`]);
  });

  it('say so when they cannot be written, and the video is done', async () => {
    const queue = await openQueue();
    await queue.enqueue(job(), [], YOUTUBE);
    for (const name of await readdir(path.join(root, 'settings'), { withFileTypes: true })) {
      if (name.isDirectory()) await rm(path.join(root, 'settings', name.name), { recursive: true });
    }
    const done = await render(queue, ['Another.']);
    expect(done).toMatchObject({ state: 'done', error: null });
    expect(done).not.toHaveProperty('youtubeFiles');
    expect(done.warnings).toEqual([
      'The thumbnail and the text could not be saved beside the video.',
      'Another.',
    ]);
    expect(await videos()).toEqual(['Song.mp4']);
    expect(warned.length).toBe(1);
  });

  it('count what a long list of warnings leaves out, with what the export left out', async () => {
    const queue = await openQueue();
    await queue.enqueue(job(), [], YOUTUBE);
    for (const name of await readdir(path.join(root, 'settings'), { withFileTypes: true })) {
      if (name.isDirectory()) await rm(path.join(root, 'settings', name.name), { recursive: true });
    }
    // Twenty lines of an export that had 23 warnings, and one of the files beside the video.
    const lines = Array.from({ length: 19 }, (_, k) => `Warning ${k + 1}.`);
    const done = await render(queue, [...lines, 'and 4 more']);
    expect(done.warnings).toHaveLength(20);
    expect(done.warnings.slice(1, 19)).toEqual(lines.slice(0, 18));
    expect(done.warnings.at(-1)).toBe('and 5 more');
  });

  it.each([
    ['ENOSPC', 'The drive ran out of space; the thumbnail and the text were not saved.'],
    ['EBADF', 'The thumbnail and the text could not be saved beside the video.'],
  ])('say why they cannot be written (%s)', async (code, message) => {
    vi.spyOn(OutputFile.prototype, 'putBeside').mockRejectedValue(
      Object.assign(new Error('no'), { code }),
    );
    const queue = await openQueue();
    await queue.enqueue(job(), [], YOUTUBE);
    expect((await render(queue)).warnings).toEqual([message]);
  });

  it('are the text alone when the thumbnail could not be drawn', async () => {
    const queue = await openQueue();
    const item = await queue.enqueue(job(), [], {
      files: { ...YOUTUBE.files, png: null },
      warning: 'It could not be drawn.',
    });
    expect(item.youtubeFiles).toBe('text');
    expect((await kept()).length).toBe(1);
    await mkdir(path.join(root, 'videos'));
    await writeFile(inVideos('Song.png'), 'mine');
    const again = await openQueue();
    await again.setPaused(false);
    expect(await render(again)).toMatchObject({
      fileName: 'Song.mp4',
      youtubeFiles: 'text',
      warnings: ['It could not be drawn.'],
    });
    expect(await videos()).toEqual(['Song.mp4', 'Song.png', 'Song.txt']);
    expect(await kept()).toEqual([]);
  });

  it('carry what is to be told of them to the finished video, across a restart too', async () => {
    const queue = await openQueue();
    await queue.enqueue(job('one'), [], { ...YOUTUBE, warning: 'It lacks its values.' });
    expect(queue.state().items[0]!.warnings).toEqual([]);
    const again = await openQueue();
    await again.setPaused(false);
    expect((await render(again)).warnings).toEqual(['It lacks its values.']);
    expect(await videos()).toEqual(['one.mp4', 'one.png', 'one.txt']);
  });

  it('are not queued without their files', async () => {
    await mkdir(path.join(root, 'settings'), { recursive: true });
    const queue = await openQueue();
    // A file where the folder of the files goes.
    await writeFile(path.join(root, 'settings', 'export-youtube'), '');
    await expect(queue.enqueue(job(), [], YOUTUBE)).rejects.toMatchObject({
      message: expect.stringMatching(/not queued|could not be queued/),
    });
    expect(queue.state().items).toEqual([]);
  });
});
