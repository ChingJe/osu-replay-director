import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { Worker } from 'node:worker_threads';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { makeMp4 } from '../../../test-support/videos.ts';

/**
 * The worker that inspects media files is bundled by the desktop build into one file that Node
 * runs on its own, with none of the repository around it: this builds it and asks it about a file.
 */
let folder: string;
beforeAll(async () => {
  folder = await mkdtemp(path.join(tmpdir(), 'ord-worker-bundle-'));
  await promisify(execFile)(process.execPath, [
    fileURLToPath(new URL('../build.mjs', import.meta.url)),
  ]);
  // Three esbuild bundles, with other test files running beside: more than the default 10 s.
}, 120_000);
afterAll(() => rm(folder, { recursive: true, force: true }));

it('runs as a bundle, inspects a file and answers', async () => {
  const bundle = fileURLToPath(new URL('../dist/media-inspect-worker.mjs', import.meta.url));
  const file = path.join(folder, 'a.mp4');
  await writeFile(file, makeMp4({ samples: [{ size: 12, duration: 40, key: true }] }));
  const worker = new Worker(bundle);
  try {
    const reply = await new Promise<unknown>((resolve, reject) => {
      worker.once('message', resolve);
      worker.once('error', reject);
      worker.postMessage({ id: 7, file });
    });
    expect(reply).toMatchObject({ id: 7, ok: true, facts: { kind: 'video', container: 'mp4' } });
    const missing = await new Promise<unknown>((resolve) => {
      worker.once('message', resolve);
      worker.postMessage({ id: 8, file: path.join(folder, 'none.mp4') });
    });
    expect(missing).toMatchObject({ id: 8, ok: false, code: 'NOT_FOUND' });
  } finally {
    await worker.terminate();
  }
}, 60_000);

it('runs the bundle of the worker that makes media indexes', async () => {
  const bundle = fileURLToPath(new URL('../dist/media-index-worker.mjs', import.meta.url));
  const file = path.join(folder, 'b.mp4');
  const out = path.join(folder, 'b.ordidx');
  await writeFile(file, makeMp4({ samples: [{ size: 12, duration: 40, key: true }] }));
  const worker = new Worker(bundle);
  try {
    const reply = await new Promise<unknown>((resolve, reject) => {
      worker.once('message', resolve);
      worker.once('error', reject);
      worker.postMessage({ id: 3, file, key: 'a'.repeat(64), out });
    });
    expect(reply).toEqual({ id: 3, ok: true });
    // The header's length comes first, then its JSON.
    const bytes = await readFile(out);
    expect(bytes.readUInt32LE(0)).toBeGreaterThan(10);
    expect(bytes.subarray(4, 80).toString()).toContain('osu-replay-director/media-index');
    const missing = await new Promise<unknown>((resolve) => {
      worker.once('message', resolve);
      worker.postMessage({ id: 4, file: path.join(folder, 'none.mp4'), key: 'a'.repeat(64), out });
    });
    expect(missing).toMatchObject({ id: 4, ok: false, code: 'NOT_FOUND' });
  } finally {
    await worker.terminate();
  }
}, 60_000);
