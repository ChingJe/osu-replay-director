import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ExportQueueItem } from '@ord/core';
import { readQueue, writeQueue } from '../src/export/queue-store.ts';
import { sampleExportJob } from '../../../test-support/export-job.ts';
import { makeTempRoot, removeTempRoot } from './helpers.ts';

let root: string;

beforeEach(async () => {
  root = await makeTempRoot();
});

afterEach(async () => {
  await removeTempRoot(root);
});

function item(id: string): ExportQueueItem {
  return {
    id,
    job: sampleExportJob(),
    title: 'A – T [D]',
    state: 'queued',
    progress: null,
    fileName: 'video.mp4',
    error: null,
    queuedAt: 1,
    startedAt: null,
    finishedAt: null,
    bytes: null,
    warnings: [],
    peakLimited: null,
  };
}

describe('the export queue file', () => {
  it('reads back the items whose jobs are of the current version, and drops the others', async () => {
    const file = path.join(root, 'export-queue.json');
    const entry = { item: item('a'), folder: null, partFile: null, audioFile: null };
    await writeQueue(file, { entries: [entry], paused: false });
    const saved = JSON.parse(await readFile(file, 'utf8')) as {
      entries: { item: { job: unknown } }[];
    };
    // Jobs of another format are dropped.
    for (const [id, version] of [
      ['b', 0],
      ['c', 3],
      ['d', 11],
    ] as const) {
      const other = { ...item(id), job: { ...sampleExportJob(), version } };
      saved.entries.push({ ...saved.entries[0]!, item: other });
    }
    await writeFile(file, JSON.stringify(saved));
    const read = await readQueue(file);
    expect(read.entries.map((stored) => stored.item.id)).toEqual(['a']);
    expect(read.entries[0]!.item.job).toEqual(sampleExportJob());
  });

  it('drops the jobs of format 1 and counts the ones that had not finished', async () => {
    const file = path.join(root, 'export-queue.json');
    const old = { ...sampleExportJob(), version: 1 };
    const states = ['queued', 'running', 'cancelling', 'done', 'failed', 'cancelled'] as const;
    const entries = states.map((state, index) => ({
      item: { ...item(`old${index}`), job: old, state: state as ExportQueueItem['state'] },
      folder: null,
      partFile: null,
      audioFile: null,
    }));
    const current = { item: item('now'), folder: null, partFile: null, audioFile: null };
    // Written to the file as 0.2.2 wrote it: jobs of format 1 among the item of this version.
    await writeFile(
      file,
      JSON.stringify({ version: 1, paused: false, entries: [...entries, current] }),
    );
    const read = await readQueue(file);
    // Finished ones go too (their videos stay where they are); only the unfinished are counted.
    expect(read.entries.map((stored) => stored.item.id)).toEqual(['now']);
    expect(read.droppedOldJobs).toBe(3);
  });

  it('keeps the peak-limited loudness of finished items, and reads none from a damaged one', async () => {
    const file = path.join(root, 'export-queue.json');
    const limited = { ...item('a'), peakLimited: { reachedLufs: -21.9, targetLufs: -14 } };
    const entry = { item: limited, folder: null, partFile: null, audioFile: null };
    await writeQueue(file, { entries: [entry], paused: false });
    expect((await readQueue(file)).entries[0]!.item.peakLimited).toEqual(limited.peakLimited);
    const saved = JSON.parse(await readFile(file, 'utf8')) as {
      entries: { item: Record<string, unknown> }[];
    };
    saved.entries[0]!.item.peakLimited = { reachedLufs: 'x', targetLufs: -14 };
    await writeFile(file, JSON.stringify(saved));
    expect((await readQueue(file)).entries[0]!.item.peakLimited).toBeNull();
  });

  it('keeps the software retry flag of an item’s progress, and reads a progress saved without it', async () => {
    const file = path.join(root, 'export-queue.json');
    const progress = {
      phase: 'video',
      frame: 5,
      frames: 10,
      renderFps: 20,
      etaSeconds: 1,
    } as const;
    const retried = { ...item('a'), progress: { ...progress, softwareRetry: true as const } };
    const entry = { item: retried, folder: null, partFile: null, audioFile: null };
    await writeQueue(file, { entries: [entry], paused: false });
    expect((await readQueue(file)).entries[0]!.item.progress).toEqual(retried.progress);
    // A queue file of an earlier version has no such field.
    const plain = {
      item: { ...item('b'), progress },
      folder: null,
      partFile: null,
      audioFile: null,
    };
    await writeQueue(file, { entries: [plain], paused: false });
    const read = (await readQueue(file)).entries[0]!.item.progress;
    expect(read).toEqual(progress);
    expect(read).not.toHaveProperty('softwareRetry');
  });

  it('keeps the warnings of finished items, and reads none for items saved without', async () => {
    const file = path.join(root, 'export-queue.json');
    const warned = { ...item('a'), warnings: ['The pp style builtin:pp.neon is not drawn.'] };
    const entry = { item: warned, folder: null, partFile: null, audioFile: null };
    await writeQueue(file, { entries: [entry], paused: false });
    expect((await readQueue(file)).entries[0]!.item.warnings).toEqual(warned.warnings);
    const saved = JSON.parse(await readFile(file, 'utf8')) as {
      entries: { item: Record<string, unknown> }[];
    };
    Reflect.deleteProperty(saved.entries[0]!.item, 'warnings');
    await writeFile(file, JSON.stringify(saved));
    expect((await readQueue(file)).entries[0]!.item.warnings).toEqual([]);
  });
});
