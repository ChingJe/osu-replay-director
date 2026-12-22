import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { Worker } from 'node:worker_threads';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { makeMp4 } from '../../../test-support/videos.ts';

/**
 * The desktop build bundles the preload script and each media worker into one file that runs on
 * its own, with none of the repository around it: this builds them and runs the workers.
 */
let folder: string;
beforeAll(async () => {
  folder = await mkdtemp(path.join(tmpdir(), 'ord-worker-bundle-'));
  await promisify(execFile)(
    process.execPath,
    [fileURLToPath(new URL('../build.mjs', import.meta.url))],
    { windowsHide: true },
  );
  // Three esbuild bundles, with other test files running beside: more than the default 10 s.
}, 120_000);
afterAll(() => rm(folder, { recursive: true, force: true }));

/**
 * What the worker answers to `request` (the message with its id): a worker first says it is
 * loaded, with a message of its own, which is not an answer.
 */
function answer(
  worker: Worker,
  request: { id: number; file: string; key?: string; out?: string },
): Promise<unknown> {
  return new Promise<unknown>((resolve, reject) => {
    worker.on('message', function onMessage(message: { id?: number }) {
      if (message.id !== request.id) return;
      worker.off('message', onMessage);
      resolve(message);
    });
    worker.once('error', reject);
    worker.postMessage(request);
  });
}

it.each([
  ['preload.cjs', 32],
  ['media-inspect-worker.mjs', 300],
  ['media-index-worker.mjs', 300],
])('%s stays under %i KB: it carries what it uses, not the whole of core', async (name, most) => {
  const { size } = await stat(fileURLToPath(new URL(`../dist/${name}`, import.meta.url)));
  expect(size / 1024).toBeLessThan(most);
});

it('runs as a bundle, inspects a file and answers', async () => {
  const bundle = fileURLToPath(new URL('../dist/media-inspect-worker.mjs', import.meta.url));
  const file = path.join(folder, 'a.mp4');
  await writeFile(file, makeMp4({ samples: [{ size: 12, duration: 40, key: true }] }));
  const worker = new Worker(bundle);
  try {
    const reply = await answer(worker, { id: 7, file });
    expect(reply).toMatchObject({ id: 7, ok: true, facts: { kind: 'video', container: 'mp4' } });
    const missing = await answer(worker, { id: 8, file: path.join(folder, 'none.mp4') });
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
    const reply = await answer(worker, { id: 3, file, key: 'a'.repeat(64), out });
    expect(reply).toEqual({ id: 3, ok: true });
    // The header's length comes first, then its JSON.
    const bytes = await readFile(out);
    expect(bytes.readUInt32LE(0)).toBeGreaterThan(10);
    expect(bytes.subarray(4, 80).toString()).toContain('osu-replay-director/media-index');
    const missing = await answer(worker, {
      id: 4,
      file: path.join(folder, 'none.mp4'),
      key: 'a'.repeat(64),
      out,
    });
    expect(missing).toMatchObject({ id: 4, ok: false, code: 'NOT_FOUND' });
  } finally {
    await worker.terminate();
  }
}, 60_000);
