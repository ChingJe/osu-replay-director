/** The export queue with what this version cannot read: jobs of a newer version, and a file that is locked or damaged. */
import { chmod, lstat, mkdir, readFile, readdir, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { EXPORT_JOB_VERSION, NEWEST_EXPORT_JOB_VERSION } from '@ord/core';
import { ExportQueue } from '../src/export/queue.ts';
import { sampleExportJob } from '../../../test-support/export-job.ts';
import { sampleTwoPlayJob } from '../../../test-support/two-play-job.ts';
import { makeTempRoot, removeTempRoot } from './helpers.ts';

const LATER = NEWEST_EXPORT_JOB_VERSION + 1;

let root: string;
let file: string;
let warnings: string[];

const open = () =>
  ExportQueue.open({
    file,
    defaultFolder: path.join(root, 'videos'),
    tempFolder: path.join(root, 'temp'),
    describe: async () => ({
      title: 'Song',
      fileNameValues: {
        player: 'Auto',
        artist: 'Artist',
        title: 'Song',
        diff: 'Hard',
        mods: '',
        acc: '',
        pp: '',
        date: '',
        range: '',
      },
    }),
    ffmpeg: async () => ({ found: false }) as never,
    onChange: () => {},
    onProgress: () => {},
    wake: () => {},
    warn: (message) => warnings.push(message),
  });

function entryOf(id: string, version: number = EXPORT_JOB_VERSION, state = 'queued') {
  const item = {
    id,
    job: { ...sampleExportJob(), version },
    title: id,
    state,
    progress: null,
    fileName: `${id}.mp4`,
    error: null,
    queuedAt: 1,
    startedAt: null,
    finishedAt: null,
    bytes: null,
    warnings: [],
    peakLimited: null,
  };
  return { item, folder: null, partFile: null, audioFile: null };
}

const queueOf = (entries: unknown[], version = 1) =>
  JSON.stringify({ version, paused: false, entries });

const idsOf = (queue: ExportQueue) => queue.state().items.map((item) => item.id);

async function idsIn(name: string): Promise<string[]> {
  const text = await readFile(path.join(root, name), 'utf8');
  const { entries } = JSON.parse(text) as { entries: { item: { id: string } }[] };
  return entries.map((entry) => entry.item.id);
}

/** Makes this version the newer one: the jobs of the copy become ones it reads. */
async function update(name = 'queue.json.newer'): Promise<void> {
  const text = await readFile(path.join(root, name), 'utf8');
  const { entries } = JSON.parse(text) as { entries: { item: { id: string } }[] };
  await writeFile(path.join(root, name), queueOf(entries.map(({ item }) => entryOf(item.id))));
}

beforeEach(async () => {
  root = await makeTempRoot();
  file = path.join(root, 'queue.json');
  warnings = [];
});
afterEach(() => removeTempRoot(root));

describe('jobs a newer version queued', () => {
  it('are kept beside the queue alone, told of once, and come back at its end, paused', async () => {
    await writeFile(file, queueOf([entryOf('later', LATER), entryOf('own')]));
    const old = await open();
    expect(idsOf(old)).toEqual(['own']);
    expect(old.read().newerQueueFile).toBe('queue.json.newer');
    expect(old.read()).not.toHaveProperty('newerQueueFile');
    expect(await idsIn('queue.json')).toEqual(['own']);
    expect(await idsIn('queue.json.newer')).toEqual(['later']);

    await old.setPaused(false);
    expect((await open()).read()).not.toHaveProperty('newerQueueFile');
    expect(await idsIn('queue.json.newer')).toEqual(['later']);

    await update();
    const newer = await open();
    expect(idsOf(newer)).toEqual(['own', 'later']);
    expect(newer.state().paused).toBe(true);
    expect(await idsIn('queue.json')).toEqual(['own', 'later']);
    expect(await readdir(root)).toEqual(['queue.json']);
  });

  it('are not those of two plays, which this version reads and writes back as they are', async () => {
    const both = entryOf('both');
    both.item.job = sampleTwoPlayJob() as typeof both.item.job;
    await writeFile(file, queueOf([both, entryOf('one')]));
    const queue = await open();
    expect(idsOf(queue)).toEqual(['both', 'one']);
    expect(queue.read()).not.toHaveProperty('newerQueueFile');
    await queue.setPaused(true);
    const kept = JSON.parse(await readFile(file, 'utf8')) as { entries: (typeof both)[] };
    expect(kept.entries.map(({ item }) => item.job)).toEqual([both.item.job, sampleExportJob()]);
    expect(kept.entries.map(({ item }) => item.job.version)).toEqual([3, 2]);
  });

  it('are not those of a song with an offset, kept as they are; one that cannot be one is none', async () => {
    const jobOf = (songOffsetMs: unknown) => ({ ...sampleExportJob(), version: 3, songOffsetMs });
    const withJob = (id: string, job: unknown) => ({
      ...entryOf(id),
      item: { ...entryOf(id).item, job },
    });
    await writeFile(file, queueOf([withJob('offset', jobOf(-10)), withJob('bad', jobOf(1e9))]));
    const queue = await open();
    expect(idsOf(queue)).toEqual(['offset', 'bad']);
    await queue.setPaused(true);
    const { entries } = JSON.parse(await readFile(file, 'utf8')) as { entries: unknown[] };
    expect(entries).toMatchObject([
      { item: { job: jobOf(-10) } },
      { item: { job: sampleExportJob() } },
    ]);
    expect(JSON.stringify(entries[1])).not.toContain('songOffsetMs');
    expect(idsOf(await open())).toEqual(['offset', 'bad']);
  });

  it('are known by a state this version does not have, too', async () => {
    await writeFile(
      file,
      queueOf([
        entryOf('later', EXPORT_JOB_VERSION, 'uploading'),
        { item: { ...entryOf('two').item, job: sampleTwoPlayJob(), state: 'uploading' } },
        entryOf('own'),
      ]),
    );
    expect(idsOf(await open())).toEqual(['own']);
    expect(await idsIn('queue.json.newer')).toEqual(['later', 'two']);
  });

  it('are kept with the whole file when its version is later', async () => {
    const text = queueOf([entryOf('own'), entryOf('later', LATER)], 2);
    await writeFile(file, text);
    expect(idsOf(await open())).toEqual([]);
    expect(await readFile(`${file}.newer`, 'utf8')).toBe(text);
    expect(await idsIn('queue.json')).toEqual([]);
    await update();
    expect(idsOf(await open())).toEqual(['own', 'later']);
  });

  it('come back from every copy, and what is still unreadable stays in its own', async () => {
    await writeFile(file, queueOf([entryOf('own')]));
    await writeFile(`${file}.newer`, queueOf([entryOf('a'), entryOf('b', LATER)]));
    await writeFile(`${file}.newer-2`, queueOf([entryOf('c'), entryOf('a')]));
    expect(idsOf(await open())).toEqual(['own', 'a', 'c']);
    expect(await idsIn('queue.json.newer')).toEqual(['b']);
    expect((await readdir(root)).sort()).toEqual(['queue.json', 'queue.json.newer']);
  });

  it('are neither lost nor doubled by a crash after the copy, or before it is removed', async () => {
    const before = queueOf([entryOf('later', LATER), entryOf('own')]);
    await writeFile(file, before);
    await open();
    await writeFile(file, before);
    await open();
    expect((await readdir(root)).sort()).toEqual(['queue.json', 'queue.json.newer']);

    await update();
    const copy = await readFile(`${file}.newer`, 'utf8');
    await open();
    await writeFile(`${file}.newer`, copy);
    expect(idsOf(await open())).toEqual(['own', 'later']);
    expect(await readdir(root)).toEqual(['queue.json']);
  });

  it('stay in the file, and the start goes on, when they cannot be kept beside it', async () => {
    const text = queueOf([entryOf('later', LATER), entryOf('own')]);
    await writeFile(file, text);
    await mkdir(`${file}.newer`);
    const queue = await open();
    expect(idsOf(queue)).toEqual(['own']);
    expect(queue.state().unsaved).toBe(true);
    await queue.enqueue(sampleExportJob());
    await queue.setPaused(false);
    expect(await readFile(file, 'utf8')).toBe(text);
    expect(warnings).toHaveLength(1);
  });
});

describe('exports of the queue that cannot be read', () => {
  const damaged = (id: string) => {
    const entry = entryOf(id);
    return { ...entry, item: { ...entry.item, queuedAt: 'yesterday' } };
  };
  const KEPT = 'queue.json.unreadable';
  const entriesIn = async (name: string): Promise<unknown> =>
    (JSON.parse(await readFile(path.join(root, name), 'utf8')) as { entries: unknown }).entries;

  it('are kept as they are, told of once, and hold up no other export', async () => {
    const odd = [damaged('odd'), 'no entry at all', null];
    await writeFile(file, queueOf([odd[0], entryOf('own'), odd[1], odd[2]]));
    const queue = await open();
    expect(idsOf(queue)).toEqual(['own']);
    expect(queue.read().unreadableJobs).toEqual({ count: 3, file: KEPT });
    expect(queue.read()).not.toHaveProperty('unreadableJobs');
    await queue.setPaused(false);
    expect((await queue.next())?.id).toBe('own');
    await queue.fail('own', 'Stopped.');
    await queue.close();

    expect(await entriesIn(KEPT)).toEqual(odd);
    const again = await open();
    expect(again.read()).not.toHaveProperty('unreadableJobs');
    await again.enqueue(sampleExportJob());
    expect(await entriesIn(KEPT)).toEqual(odd);
  });

  it('are kept apart from those of a newer version, each told of', async () => {
    await writeFile(file, queueOf([damaged('odd'), entryOf('later', LATER), entryOf('own')]));
    const state = (await open()).read();
    expect(state).toMatchObject({
      newerQueueFile: 'queue.json.newer',
      unreadableJobs: { count: 1, file: KEPT },
    });
    expect(await idsIn('queue.json.newer')).toEqual(['later']);
    expect(await idsIn(KEPT)).toEqual(['odd']);
    expect(await idsIn('queue.json')).toEqual(['own']);
  });

  it('keep the thumbnail and the text that wait for them', async () => {
    await writeFile(file, queueOf([damaged('odd'), entryOf('own')]));
    const waiting = path.join(root, 'export-youtube');
    await mkdir(waiting);
    await writeFile(path.join(waiting, 'odd.png'), 'png');
    await open();
    await open();
    expect(await readdir(waiting)).toEqual(['odd.png']);
  });

  it('come back, paused, to a version that reads them', async () => {
    await writeFile(file, queueOf([damaged('odd'), entryOf('own')]));
    await (await open()).setPaused(false);
    await update(KEPT);
    const queue = await open();
    expect(idsOf(queue)).toEqual(['own', 'odd']);
    expect(queue.state().paused).toBe(true);
    expect(await readdir(root)).toEqual(['queue.json']);
  });

  it('are kept once when the app ends before the queue is written without them', async () => {
    const before = queueOf([damaged('odd'), entryOf('own')]);
    await writeFile(file, before);
    await open();
    await writeFile(file, before);
    await open();
    expect((await readdir(root)).sort()).toEqual(['queue.json', KEPT]);
  });

  it('stay in the file when they cannot be kept beside it', async () => {
    const text = queueOf([damaged('odd'), entryOf('own')]);
    await writeFile(file, text);
    await mkdir(path.join(root, KEPT));
    const queue = await open();
    expect(idsOf(queue)).toEqual(['own']);
    expect(queue.state().unsaved).toBe(true);
    await queue.enqueue(sampleExportJob());
    expect(await readFile(file, 'utf8')).toBe(text);
  });
});

describe('a queue file that cannot be used', () => {
  it.skipIf(process.platform === 'win32')(
    'is not written over when it cannot be read now: the queue works in memory',
    async () => {
      const text = queueOf([entryOf('own')]);
      await writeFile(file, text);
      await chmod(file, 0);
      const queue = await open();
      const { id } = await queue.enqueue(sampleExportJob());
      expect(idsOf(queue)).toEqual([id]);
      expect(queue.state().unsaved).toBe(true);
      await queue.setPaused(true);
      await queue.close();
      await chmod(file, 0o600);
      expect(await readFile(file, 'utf8')).toBe(text);
      const after = await open();
      expect(idsOf(after)).toEqual(['own']);
      expect(after.state()).not.toHaveProperty('unsaved');
    },
  );

  it('is not written over while it is a link to a drive that is not there', async () => {
    await symlink(path.join(root, 'unplugged', 'queue.json'), file, 'junction');
    const queue = await open();
    expect(queue.state().unsaved).toBe(true);
    await queue.enqueue(sampleExportJob());
    expect((await lstat(file)).isSymbolicLink()).toBe(true);
  });

  it('is moved aside when it is damaged', async () => {
    await writeFile(file, '{ not json');
    const queue = await open();
    await queue.enqueue(sampleExportJob());
    expect(await readFile(`${file}.damaged`, 'utf8')).toBe('{ not json');
    expect(await idsIn('queue.json')).toHaveLength(1);
  });

  it('is not taken back from where it was moved, even when it can be read', async () => {
    const text = queueOf([entryOf('old')]);
    await writeFile(file, queueOf([entryOf('own')]));
    await writeFile(`${file}.damaged`, text);
    expect(idsOf(await open())).toEqual(['own']);
    expect(await readFile(`${file}.damaged`, 'utf8')).toBe(text);
  });

  it.each([
    ['cut short', '{"version":1,"entries":['],
    ['empty', ''],
    ['all zeros', '\0'.repeat(300)],
    ['without a version', '{"entries":[]}'],
    ['without a list', '{"version":1,"entries":{}}'],
  ])('is told of once when it is %s', async (_name, text) => {
    await writeFile(file, text);
    const queue = await open();
    expect(queue.read().damagedQueueFile).toBe('queue.json.damaged');
    expect(queue.read()).not.toHaveProperty('damagedQueueFile');
    expect(await readFile(`${file}.damaged`, 'utf8')).toBe(text);
    await queue.close();
    expect((await open()).read()).not.toHaveProperty('damagedQueueFile');
  });
});
