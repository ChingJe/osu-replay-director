/**
 * Writes the built-in skins to `skins/<style>/`, the practice data to `samples/` and their hashes
 * to `manifest.json`.
 *
 * Usage: node src/generate.ts [style | samples ...]   (default: every style and the samples)
 *
 * An image whose pixels have not changed is left untouched, so regenerating
 * never rewrites a PNG only because the local zlib compresses differently.
 */

import { existsSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { buildStyle, encodedSounds } from './build.ts';
import type { SkinFile } from './build.ts';
import { SAMPLES_DIR, SKINS_DIR } from './location.ts';
import { fileHash, MANIFEST_PATH, readManifest, sortedManifest } from './manifest.ts';
import { writeSamples } from './samples/output.ts';
import { STYLE_NAMES, type StyleName } from './styles.ts';
import { writeFiles } from './write-files.ts';
import type { Written } from './write-files.ts';

const SAMPLES = 'samples';

function record(
  prefix: string,
  files: ReadonlyMap<string, SkinFile>,
  manifest: Map<string, string>,
): void {
  for (const key of [...manifest.keys()]) if (key.startsWith(`${prefix}/`)) manifest.delete(key);
  for (const [name, file] of files) manifest.set(`${prefix}/${name}`, fileHash(file));
}

function report(prefix: string, size: number, counts: Written, started: number): void {
  const seconds = ((performance.now() - started) / 1000).toFixed(1);
  console.log(
    `${prefix}: ${size} files, ${counts.written} written, ${counts.removed} removed (${seconds} s)`,
  );
}

function main(): void {
  const requested = process.argv.slice(2);
  for (const name of requested) {
    if (name !== SAMPLES && !(STYLE_NAMES as readonly string[]).includes(name))
      throw new Error(`Unknown style: ${name}`);
  }
  const all = requested.length === 0;
  const styles = (all ? STYLE_NAMES : requested.filter((name) => name !== SAMPLES)) as StyleName[];
  const manifest = new Map<string, string>(
    existsSync(MANIFEST_PATH) ? Object.entries(readManifest()) : [],
  );
  const sounds = encodedSounds();

  for (const style of styles) {
    const started = performance.now();
    const files = buildStyle(style, sounds);
    record(style, files, manifest);
    report(style, files.size, writeFiles(path.join(SKINS_DIR, style), files), started);
  }
  if (all || requested.includes(SAMPLES)) {
    const started = performance.now();
    const { files, ...counts } = writeSamples(SAMPLES_DIR);
    record(SAMPLES, files, manifest);
    report(SAMPLES, files.size, counts, started);
  }

  writeFileSync(MANIFEST_PATH, `${JSON.stringify(sortedManifest(manifest), null, 2)}\n`);
}

main();
