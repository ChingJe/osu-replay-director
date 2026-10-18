/**
 * Writes the built-in skins to `skins/<style>/` and their hashes to
 * `manifest.json`.
 *
 * Usage: node src/generate.ts [style ...]   (default: every style)
 *
 * An image whose pixels have not changed is left untouched, so regenerating
 * never rewrites a PNG only because the local zlib compresses differently.
 */

import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { buildStyle, encodedSounds, fileBytes } from './build.ts';
import { SKINS_DIR } from './location.ts';
import { fileHash, diskHash, MANIFEST_PATH, readManifest, sortedManifest } from './manifest.ts';
import { STYLE_NAMES, type StyleName } from './styles.ts';

function main(): void {
  const requested = process.argv.slice(2);
  for (const name of requested) {
    if (!(STYLE_NAMES as readonly string[]).includes(name))
      throw new Error(`Unknown style: ${name}`);
  }
  const styles = (requested.length > 0 ? requested : STYLE_NAMES) as StyleName[];
  const manifest = new Map<string, string>(
    existsSync(MANIFEST_PATH) ? Object.entries(readManifest()) : [],
  );
  const sounds = encodedSounds();

  for (const style of styles) {
    const started = performance.now();
    const dir = path.join(SKINS_DIR, style);
    mkdirSync(dir, { recursive: true });
    const files = buildStyle(style, sounds);
    let written = 0;
    for (const key of [...manifest.keys()]) if (key.startsWith(`${style}/`)) manifest.delete(key);
    for (const [name, file] of files) {
      const target = path.join(dir, name);
      const hash = fileHash(file);
      manifest.set(`${style}/${name}`, hash);
      if (existsSync(target)) {
        const same =
          file.kind === 'image'
            ? diskHash(target) === hash
            : Buffer.from(readFileSync(target)).equals(file.bytes);
        if (same) continue;
      }
      writeFileSync(target, fileBytes(file));
      written++;
    }
    let removed = 0;
    for (const name of readdirSync(dir)) {
      if (!files.has(name)) {
        rmSync(path.join(dir, name));
        removed++;
      }
    }
    const seconds = ((performance.now() - started) / 1000).toFixed(1);
    console.log(
      `${style}: ${files.size} files, ${written} written, ${removed} removed (${seconds} s)`,
    );
  }

  writeFileSync(MANIFEST_PATH, `${JSON.stringify(sortedManifest(manifest), null, 2)}\n`);
}

main();
