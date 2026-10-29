import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ExportQueueItem } from '@ord/core';
import { readQueue, writeQueue } from '../src/export/queue-store.ts';
import { sampleExportJob, sampleExportJobV1 } from '../../../test-support/export-job.ts';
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
  };
}

describe('the export queue file', () => {
  it('reads back a queue saved by an earlier version with its jobs migrated', async () => {
    const file = path.join(root, 'export-queue.json');
    const entry = { item: item('a'), folder: null, partFile: null, audioFile: null };
    await writeQueue(file, { entries: [entry], paused: false });
    const saved = JSON.parse(await readFile(file, 'utf8')) as {
      entries: { item: { job: unknown } }[];
    };
    saved.entries[0]!.item.job = sampleExportJobV1();
    saved.entries.push({ ...saved.entries[0]!, item: { ...item('b'), job: { version: 7 } } });
    await writeFile(file, JSON.stringify(saved));
    const read = await readQueue(file);
    expect(read.entries.map((stored) => stored.item.id)).toEqual(['a']);
    expect(read.entries[0]!.item.job).toEqual(sampleExportJob());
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
