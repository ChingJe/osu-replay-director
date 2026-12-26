/** The files that exports of a newer version need count as used, though this version cannot make them. */
import { mkdir, readFile, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { EXPORT_JOB_VERSION, NEWEST_EXPORT_JOB_VERSION } from '@ord/core';
import { sampleExportJob } from '../../../test-support/export-job.ts';
import type { AppServices } from '../src/app-services.ts';
import { keysInQueueFiles } from '../src/export/newer-queue.ts';
import { makeTempRoot, removeTempRoot } from './helpers.ts';
import { LibraryRig } from './library-rig.ts';

const A = 'a'.repeat(64);
const B = 'b'.repeat(64);
const FREE = 'f'.repeat(64);

let root: string;
let rig: LibraryRig;
let services: AppServices | undefined;

beforeEach(async () => {
  root = await makeTempRoot();
  rig = new LibraryRig(root);
  await mkdir(path.join(root, 'settings'));
});
afterEach(async () => {
  await services?.close();
  services = undefined;
  vi.unstubAllEnvs();
  await removeTempRoot(root);
});

const file = (): string => rig.settingsFile('export-queue.json');

function entryOf(id: string, version: number, sha256: string | null) {
  const job = sampleExportJob();
  const assets = sha256 === null ? [] : [{ sha256, type: 'mp4', name: 'clip.mp4' }];
  const item = {
    id,
    job: { ...job, version, look: { ...job.look, assets } },
    title: id,
    state: 'queued',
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

const queueOf = (entries: unknown[], version = 1): string =>
  JSON.stringify({ version, paused: true, entries });

/** How many kept exports use each file; none of them is told as a job of the queue on the screen. */
async function jobsUsing(...keys: string[]): Promise<number[]> {
  const uses = await services!.assetUsage(keys, true);
  expect(uses.map((usage) => usage.queuedJobs)).toEqual(keys.map(() => 0));
  return uses.map((usage) => usage.keptJobs ?? 0);
}

it('counts each job of a newer version, before and after a restart', async () => {
  const later = [
    entryOf('one', NEWEST_EXPORT_JOB_VERSION + 1, A),
    entryOf('two', NEWEST_EXPORT_JOB_VERSION + 1, A),
    entryOf('three', NEWEST_EXPORT_JOB_VERSION + 1, B),
  ];
  await writeFile(file(), queueOf([...later, entryOf('own', EXPORT_JOB_VERSION, null)]));
  let kept: string | undefined;
  for (let run = 0; run < 2; run++) {
    services = await rig.start();
    expect(services.exports.state().items.map((item) => item.id)).toEqual(['own']);
    expect(await jobsUsing(A, B, FREE)).toEqual([2, 1, 0]);
    await services.exports.setPaused(false);
    await services.exports.setPaused(true);
    await services.close();
    kept ??= await readFile(`${file()}.newer`, 'utf8');
    expect(await readFile(`${file()}.newer`, 'utf8')).toBe(kept);
  }
  expect(JSON.parse(kept!)).toMatchObject({ entries: later });
});

it.each([
  ['a queue of a newer version', queueOf([{ made: { of: [A] } }], 2)],
  ['no queue any more', `{"entries":[{"of":"${A}"`],
])('takes a file for used that a kept copy names, when that is %s', async (_name, text) => {
  await writeFile(`${file()}.newer`, text);
  services = await rig.start();
  expect(await jobsUsing(A, FREE)).toEqual([1, 0]);
  await services.close();
  expect(await readFile(`${file()}.newer`, 'utf8')).toBe(text);
});

it.each([
  ['alone', []],
  ['beside one that comes back', [entryOf('back', EXPORT_JOB_VERSION, null)]],
])('keeps an export of a copy that it cannot make out, %s', async (_name, others) => {
  const { item, ...rest } = entryOf('odd', EXPORT_JOB_VERSION, A);
  const odd = { ...rest, item: { ...item, queuedAt: 'yesterday' } };
  await writeFile(`${file()}.newer`, queueOf([odd, ...others]));
  for (let run = 0; run < 2; run++) {
    services = await rig.start();
    expect(await jobsUsing(A, FREE)).toEqual([1, 0]);
    await services.exports.setPaused(false);
    await services.exports.setPaused(true);
    await services.close();
    const kept = JSON.parse(await readFile(`${file()}.newer`, 'utf8')) as object;
    expect(kept).toMatchObject({ entries: [odd] });
  }
});

it('keeps the files of an export of the queue that it cannot make out', async () => {
  const { item, ...rest } = entryOf('odd', EXPORT_JOB_VERSION, A);
  const odd = { ...rest, item: { ...item, queuedAt: 'yesterday' } };
  await writeFile(file(), queueOf([odd, entryOf('own', EXPORT_JOB_VERSION, null)]));
  for (let run = 0; run < 2; run++) {
    services = await rig.start();
    expect(await jobsUsing(A, FREE)).toEqual([1, 0]);
    await services.exports.setPaused(false);
    await services.exports.setPaused(true);
    await services.close();
  }
});

it('lets a copy go that holds only exports of an earlier version', async () => {
  await writeFile(`${file()}.newer`, queueOf([entryOf('old', 1, A)]));
  services = await rig.start();
  expect(await jobsUsing(A)).toEqual([0]);
  await expect(readFile(`${file()}.newer`)).rejects.toMatchObject({ code: 'ENOENT' });
});

it('does not say who uses a file while a kept copy cannot be read, so that it is not removed', async () => {
  services = await rig.start();
  await mkdir(`${file()}.newer`);
  await expect(services.assetUsage([A], true)).rejects.toMatchObject({
    code: 'IN_USE',
    message: expect.stringMatching(
      /^The file export-queue\.json\.newer in the app’s settings folder could not be read; .*try again\.$/,
    ),
  });
});

it('takes a file for used that a damaged queue names anywhere in its text', async () => {
  const text = queueOf([entryOf('one', EXPORT_JOB_VERSION, A)]).slice(0, -5);
  await writeFile(file(), `${text}\0\0`);
  await writeFile(`${file()}.damaged`, `cut "${B}" off`);
  for (let run = 0; run < 2; run++) {
    services = await rig.start();
    expect(await jobsUsing(A, B, FREE)).toEqual([1, 1, 0]);
    expect(await keysInQueueFiles(file())).toEqual(new Set([A, B]));
    await services.close();
  }
});

it('names the copies that need a file, each once', async () => {
  await writeFile(`${file()}.damaged`, `cut "${A}" and "${B}" off`);
  await writeFile(`${file()}.damaged-2`, `cut "${A}" off`);
  const later = (id: string) => entryOf(id, NEWEST_EXPORT_JOB_VERSION + 1, A);
  await writeFile(`${file()}.newer`, queueOf([later('one'), later('two')]));
  services = await rig.start();
  const uses = await services.assetUsage([A, B, FREE], true);
  expect(uses.map((usage) => usage.keptIn?.exports)).toEqual([
    ['export-queue.json.newer', 'export-queue.json.damaged', 'export-queue.json.damaged-2'],
    ['export-queue.json.damaged'],
    undefined,
  ]);
});

it('names no copy while the queue’s own file needs the file too', async () => {
  services = await rig.start();
  await writeFile(file(), queueOf([entryOf('later', NEWEST_EXPORT_JOB_VERSION + 1, A)]));
  await writeFile(`${file()}.damaged`, `cut "${A}" off`);
  const [usage] = await services.assetUsage([A], true);
  expect(usage).toMatchObject({ keptJobs: 2 });
  expect(usage).not.toHaveProperty('keptIn');
});

it.each(['export-queue.json', 'export-queue.json.newer', 'export-queue.json.damaged'])(
  'does not take what the queue needs for unused while %s is a link to a drive that is not there',
  async (name) => {
    await symlink(path.join(root, 'unplugged', 'queue.json'), rig.settingsFile(name), 'junction');
    await expect(keysInQueueFiles(file())).rejects.toMatchObject({ code: 'FOLDER_UNREACHABLE' });
  },
);
