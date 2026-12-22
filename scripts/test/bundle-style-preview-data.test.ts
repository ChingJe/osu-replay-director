/**
 * The made-up plays, names and states that the style commands draw with belong to the command's
 * own window and process: the main window, the export window, the workers and the main process
 * of the application must not carry them (they would be parsed at every start for nothing).
 */
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import { afterEach, describe, expect, it } from 'vitest';
import { build } from 'vite';
import type { Rollup } from 'vite';

const repo = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const webRoot = path.join(repo, 'packages', 'web');

/** Text only the made-up data has: invented player names and the states built from them. */
const MARKERS = ['zz_[Fake]', '夜明けの空に架かる虹の橋'];

let out = '';
afterEach(async () => {
  await rm(out, { recursive: true, force: true });
});

async function desktopBundle(...entry: string[]): Promise<string> {
  const result = await esbuild.build({
    entryPoints: [path.join(repo, 'packages', 'desktop', 'src', ...entry)],
    bundle: true,
    write: false,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    external: ['electron'],
    // The default writes the Japanese marker as escapes.
    charset: 'utf8',
    logLevel: 'silent',
    define: { __ORD_TEST_HOOKS__: 'false' },
  });
  return result.outputFiles.map((file) => file.text).join('\n');
}

describe('the application keeps the preview data to the preview', () => {
  it('has it in the bundle of the style commands', async () => {
    const text = await desktopBundle('cli', 'style-commands.ts');
    for (const marker of MARKERS) expect(text, marker).toContain(marker);
  }, 120_000);

  it('has none of it in the main process bundle', async () => {
    const text = await desktopBundle('main.ts');
    for (const marker of MARKERS) expect(text, marker).not.toContain(marker);
  }, 120_000);

  it('has none of it in the chunks of the studio, the export window and the workers', async () => {
    out = await mkdtemp(path.join(os.tmpdir(), 'ord-bundle-'));
    const built = (await build({
      root: webRoot,
      logLevel: 'silent',
      build: { outDir: out, emptyOutDir: true, write: false },
    })) as Rollup.RollupOutput | Rollup.RollupOutput[];
    const chunks = (Array.isArray(built) ? built : [built])
      .flatMap((output) => output.output)
      .filter((item): item is Rollup.OutputChunk => item.type === 'chunk');
    const byName = new Map(chunks.map((chunk) => [chunk.fileName, chunk]));
    const carries = (chunk: Rollup.OutputChunk): boolean =>
      MARKERS.some((marker) => chunk.code.includes(marker));
    /** Every chunk a chunk loads, itself included. */
    const closure = (start: Rollup.OutputChunk): Rollup.OutputChunk[] => {
      const seen = new Set<string>();
      const walk = (chunk: Rollup.OutputChunk): void => {
        if (seen.has(chunk.fileName)) return;
        seen.add(chunk.fileName);
        for (const next of [...chunk.imports, ...chunk.dynamicImports]) {
          const found = byName.get(next);
          if (found !== undefined) walk(found);
        }
      };
      walk(start);
      return [...seen].map((name) => byName.get(name)!);
    };
    const preview = chunks.filter((chunk) => chunk.facadeModuleId?.endsWith('style-preview.html'));
    expect(preview.length, 'the preview page is built').toBe(1);
    const others = chunks.filter(
      (chunk) => (chunk.isEntry || chunk.fileName.includes('worker')) && chunk !== preview[0],
    );
    expect(others.length).toBeGreaterThan(1);
    for (const chunk of others) {
      const loaded = closure(chunk).filter(carries);
      expect(
        loaded.map((item) => item.fileName),
        chunk.fileName,
      ).toEqual([]);
    }
  }, 180_000);
});

// The packaged build ships the preview page next to the others.
it('lists the preview page among the pages the build checks', async () => {
  const text = await readFile(path.join(repo, 'scripts', 'test-e2e.mjs'), 'utf8');
  expect(text).toContain('style-preview.html');
});
