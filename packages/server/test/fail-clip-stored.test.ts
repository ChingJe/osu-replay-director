/** The queue and the layout preset store with a failure effect stored with a style. */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { LayoutPresetStore } from '../src/layout-presets/store.ts';
import { readQueue } from '../src/export/queue-store.ts';
import { failedExportJob } from '../../../test-support/export-job.ts';
import {
  withStoredFailStyle,
  withoutStoredFailStyle,
} from '../../../test-support/stored-failure.ts';
import { useTempStore } from './format-sample-stores.ts';

const at = useTempStore();

const entryOf = (job: unknown) => ({
  item: {
    id: 'one',
    job,
    title: 'Song',
    state: 'queued',
    progress: null,
    fileName: 'one.mp4',
    error: null,
    queuedAt: 1,
    startedAt: null,
    finishedAt: null,
    bytes: null,
    warnings: [],
    peakLimited: null,
  },
  folder: null,
  partFile: null,
  audioFile: null,
});

describe('a queued export with a failure effect stored with a style', () => {
  it.each(['classic', 'freeze'])('stays in the queue, without the style "%s"', async (style) => {
    const file = path.join(at.root, 'queue.json');
    const job = withStoredFailStyle(failedExportJob(), style);
    await writeFile(file, JSON.stringify({ version: 1, paused: false, entries: [entryOf(job)] }));
    const read = await readQueue(file);
    expect(read).toMatchObject({ state: 'read', unknownEntries: [], droppedOldJobs: 0 });
    expect(read.entries.map((entry) => entry.item.job)).toEqual([
      withoutStoredFailStyle(failedExportJob()),
    ]);
  });
});

describe('a version 1 layout preset file with a failure effect style', () => {
  const fixture = (name: string): string =>
    fileURLToPath(new URL(`../../core/test/fixtures/${name}`, import.meta.url));

  it('is written again without the style, with the file as it was kept beside it', async () => {
    const old = JSON.parse(await readFile(fixture('v0.2.2/layout-preset.json'), 'utf-8')) as {
      parts: Record<string, unknown>;
    };
    const newer = JSON.parse(await readFile(fixture('format-2/layout-preset.json'), 'utf-8')) as {
      parts: Record<string, unknown>;
    };
    old.parts.timeline = withStoredFailStyle(newer.parts.timeline, 'freeze');
    const folder = path.join(at.root, 'layouts');
    await mkdir(folder);
    const file = path.join(folder, 'old.json');
    const text = JSON.stringify(old);
    await writeFile(file, text);
    const read = await new LayoutPresetStore(() => folder, at.warn).get('old');
    expect(read.layoutPreset.parts.timeline).not.toHaveProperty('failure.style');
    expect(await readFile(file, 'utf-8')).not.toContain('"freeze"');
    expect(await readFile(`${file}.v1-backup`, 'utf-8')).toBe(text);
    expect(at.warnings).toEqual([]);
  });
});
