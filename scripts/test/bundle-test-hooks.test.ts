/**
 * The audio capture is a tool of test builds: a build made without `ORD_TEST_HOOKS=1` must not
 * contain its worklet or its code, and one made with it must (so that this check can fail).
 */
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { build } from 'vite';
import { TEST_HOOKS_MARKER } from '../test-hooks-marker.mjs';

/** The web package, whose pages the test builds. */
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'packages', 'web');

/**
 * Text that only the capture's code and worklet have: the worklet's name, the stream names, the
 * toasts, and the strings of the capture class itself (its files and their texts), so that the
 * class leaking into a normal build shows even when nothing else of the capture does.
 */
const MARKERS = [
  'output-tap',
  'player-master',
  'preview-listening',
  'Audio capture saved',
  'The audio capture could not be saved',
  'events.json',
  'summary.txt',
  'above the median RMS',
  'capture written',
  '__ordTestEndDoublePress',
];

let out = '';
afterEach(async () => {
  await rm(out, { recursive: true, force: true });
  delete process.env.ORD_TEST_HOOKS;
});

/** Builds the pages with `ORD_TEST_HOOKS` as given and returns all the text of the output. */
async function built(testHooks: boolean): Promise<{ text: string; files: string[] }> {
  out = await mkdtemp(path.join(os.tmpdir(), 'ord-bundle-'));
  if (testHooks) process.env.ORD_TEST_HOOKS = '1';
  else delete process.env.ORD_TEST_HOOKS;
  await build({ root, logLevel: 'silent', build: { outDir: out, emptyOutDir: true } });
  const files = (await readdir(out, { recursive: true })).map(String);
  const texts = await Promise.all(
    files
      .filter((file) => /\.(js|html|css)$/.test(file))
      .map((file) => readFile(path.join(out, file), 'utf8')),
  );
  return { text: texts.join('\n'), files };
}

describe('the built pages', () => {
  it('have no audio capture without the test hooks', async () => {
    const { text, files } = await built(false);
    for (const marker of MARKERS) expect(text, marker).not.toContain(marker);
    expect(files.filter((file) => file.includes('tap-worklet'))).toEqual([]);
    expect(files).not.toContain(TEST_HOOKS_MARKER);
  }, 120_000);

  it('have it with the test hooks', async () => {
    const { text, files } = await built(true);
    expect(files).toContain(TEST_HOOKS_MARKER);
    for (const marker of MARKERS) expect(text, marker).toContain(marker);
  }, 120_000);
});
